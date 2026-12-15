import json
from pathlib import Path
from urllib.parse import urlparse

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import storage
from app.core.clock import utc_now_iso
from app.codegen.page_object import link_target
from app.core.exceptions import AppError, ConflictError, NotFoundError
from app.integrations import runner_client
from app.models.element import Element
from app.models.snapshot import Snapshot
from app.models.user import User
from app.schemas.snapshot import InspectRequest, ScopeRequest
from app.services import website_service


def _same_site(url_a: str, url_b: str) -> bool:
    #  scheme = (http / https), netloc = host plus port 
    a, b = urlparse(url_a), urlparse(url_b)
    return a.scheme == b.scheme and a.netloc == b.netloc


def inspect_website(db: Session, user: User, website_id: int, data: InspectRequest) -> Snapshot:
    """Run the browser on the page and save everything it found as a new Snapshot."""
    website = website_service.get_website(db, user, website_id)

    page_url = data.page_url or website.url
    # only the approved testing target may be opened
    if not _same_site(page_url, website.url):
        raise AppError("The page must be on the same website (same scheme and host)")

    # If this page was inspected before, link to it. Maintenance compares the two later.
    previous = db.scalar(
        select(Snapshot)
        .where(Snapshot.website_id == website.id, Snapshot.page_url == page_url)
        .order_by(Snapshot.id.desc())
    )

    # result: dict {final_url, page_title, list of elements}
    # job_dir: a  temporary folder that holds files such as screenshot.png
    result, job_dir = runner_client.run_inspection(page_url)
    try:
        snapshot = Snapshot(
            website_id=website.id,
            previous_snapshot_id=previous.id if previous else None,
            page_url=page_url,
            captured_at=utc_now_iso(),
            # a rescan keeps the tester's confirmed requirements: they describe the
            # expected behaviour, which a page change does not change by itself
            confirmed_requirements=previous.confirmed_requirements if previous else None,
        )
        db.add(snapshot)
        db.flush()  # gives snapshot.id without committing yet

        snapshot.screenshot_path = storage.save_snapshot_screenshot(
            Path(job_dir) / "screenshot.png", snapshot.id
        )

        for item in result["elements"]:
            page_context = {
                "page_url": result["final_url"],
                "page_title": result["page_title"],
                "frame": "main",
                "index": item["index"],
                "text": item["text"],
                "label": item["label"],
                "form": item["form"],
                "disabled": item["disabled"],
                "has_click_handler": item["has_click_handler"],
                "bounding_box": item["bounding_box"],
            }
            db.add(Element(
                snapshot_id=snapshot.id,
                html_id=item["html_id"],
                name=item["name"],
                role=item["role"],
                tag_name=item["tag_name"],
                attributes=json.dumps(item["attributes"]),
                locator_candidates=json.dumps(item["locator_candidates"]),
                page_context=json.dumps(page_context),
            ))

        db.commit()
    finally:
        runner_client.cleanup_job(job_dir)

    db.refresh(snapshot)
    return snapshot


def list_snapshots(db: Session, user: User, website_id: int) -> list[Snapshot]:
    website = website_service.get_website(db, user, website_id)  # ownership check
    query = (
        select(Snapshot)
        .where(Snapshot.website_id == website.id)
        .order_by(Snapshot.id.desc())
    )
    return list(db.scalars(query))


def get_snapshot(db: Session, user: User, snapshot_id: int) -> Snapshot:
    snapshot = db.get(Snapshot, snapshot_id)
    # 404 for other users' snapshots too, same as websites
    if snapshot is None or snapshot.website.user_id != user.id:
        raise NotFoundError("Snapshot not found")
    return snapshot


def set_scope(db: Session, user: User, snapshot_id: int, data: ScopeRequest) -> Snapshot:
    """Save the tester's choice: test type, goal, picked elements, known requirements."""
    snapshot = get_snapshot(db, user, snapshot_id)

    # Test cases are grounded in this scope, so it can't change underneath them
    if snapshot.test_cases:
        raise ConflictError("Test cases already exist for this snapshot; start a new inspection instead")

    all_ids = [el.id for el in snapshot.elements]
    if data.select_all:
        selected_ids = all_ids
    else:
        unknown = [i for i in data.element_ids if i not in all_ids]
        if unknown:
            raise AppError(f"These elements are not part of this inspection: {unknown}")
        selected_ids = sorted(set(data.element_ids))

    requirements = [
        {"id": f"R{n}", "text": text} for n, text in enumerate(data.requirements, start=1)
    ]

    snapshot.test_type = data.test_type
    snapshot.test_goal = data.test_goal
    snapshot.selected_element_ids = json.dumps(selected_ids)
    snapshot.confirmed_requirements = json.dumps(requirements)
    db.commit()
    db.refresh(snapshot)
    return snapshot


def get_screenshot_file(db: Session, user: User, snapshot_id: int) -> Path:
    snapshot = get_snapshot(db, user, snapshot_id)
    path = storage.get_artifact_file(snapshot.screenshot_path) if snapshot.screenshot_path else None
    if path is None:
        raise NotFoundError("This snapshot has no screenshot")
    return path


# ---------- link destinations ----------

# one runner job opens at most this many pages (runner_app/job_schema.py has the same limit)
MAX_LINKS_PER_JOB = 20


def _link_name(el: Element) -> str:
    """Visible name of a link, without icon-font characters (e.g. "\ue8f8 Products" -> "Products")."""
    context = json.loads(el.page_context)
    name = el.name or context.get("text") or context.get("label") or el.html_id or f"element #{el.id}"
    # icon fonts use the Unicode private use area; those characters are not readable text
    name = "".join(ch for ch in name if not "\ue000" <= ch <= "\uf8ff")
    return " ".join(name.split()) or f"element #{el.id}"


def suggested_requirement(name: str, final_url: str, title: str | None, heading: str | None) -> str:
    """e.g. The "Cart" link leads to https://site/view_cart; that page has the
    title "Checkout" and the main heading "Shopping Cart"."""
    text = f'The "{name}" link leads to {final_url}'
    facts = []
    if title:
        facts.append(f'the title "{title}"')
    if heading:
        facts.append(f'the main heading "{heading}"')
    if facts:
        text += "; that page has " + " and ".join(facts)
    return text


def observe_links(db: Session, user: User, snapshot_id: int, element_ids: list[int]) -> dict:
    """Open the pages the selected links point to and save what the browser saw.

    Only links on the website under test are opened (same rule as inspection).
    The results are observations, not requirements: the tester decides which
    ones describe correct behaviour and adds those to the scope.
    """
    snapshot = get_snapshot(db, user, snapshot_id)
    by_id = {el.id: el for el in snapshot.elements}

    skipped = []
    targets = {}  # element id -> full URL
    for element_id in dict.fromkeys(element_ids):  # drop repeated ids, keep order
        el = by_id.get(element_id)
        if el is None:
            skipped.append({"element_id": element_id, "reason": "not part of this inspection"})
            continue
        target = link_target(el)
        if target is None:
            skipped.append({"element_id": element_id, "reason": "not a link to a page"})
        elif not _same_site(target, snapshot.website.url):
            skipped.append({"element_id": element_id, "reason": "goes to another website, so it is not opened"})
        else:
            targets[element_id] = target

    if not targets:
        raise AppError("None of the selected elements is a link to a page on this website")
    unique_urls = list(dict.fromkeys(targets.values()))  # several links can share one page
    if len(unique_urls) > MAX_LINKS_PER_JOB:
        raise AppError(f"Select links to at most {MAX_LINKS_PER_JOB} different pages at a time "
                       f"(the selection has {len(unique_urls)})")

    result = runner_client.run_link_observation(snapshot.page_url, unique_urls)
    by_url = {d["url"]: d for d in result["destinations"]}

    observed_at = utc_now_iso()
    new = []
    for element_id, target in targets.items():
        seen = by_url.get(target, {"error": "The runner did not report this page"})
        name = _link_name(by_id[element_id])
        final_url = seen.get("final_url")
        new.append({
            "element_id": element_id,
            "element_name": name,
            "link_target": target,
            "final_url": final_url,
            "page_title": seen.get("page_title"),
            "heading": seen.get("heading"),
            "error": seen.get("error"),
            "observed_at": observed_at,
            "suggested_requirement": (
                suggested_requirement(name, final_url, seen.get("page_title"), seen.get("heading"))
                if final_url and not seen.get("error") else None
            ),
        })

    # keep earlier observations of other links; a new observation replaces the old one
    stored = {d["element_id"]: d for d in json.loads(snapshot.link_destinations or "[]")}
    stored.update({d["element_id"]: d for d in new})
    snapshot.link_destinations = json.dumps([stored[k] for k in sorted(stored)])
    db.commit()

    return {"destinations": new, "skipped": skipped}


def add_requirement(db: Session, snapshot: Snapshot, text: str) -> dict:
    """Append one confirmed requirement (e.g. a clarification answer).

    Unlike set_scope this is allowed after test cases exist: it only adds
    information, the selected elements and test type stay the same.
    Does not commit; the caller does. Returns the existing requirement if the
    same text is already there.
    """
    if snapshot.selected_element_ids is None:
        raise AppError("Save the scope (elements, test type and goal) first")
    requirements = json.loads(snapshot.confirmed_requirements or "[]")
    for req in requirements:
        if req["text"] == text:
            return req
    numbers = [int(r["id"][1:]) for r in requirements if r["id"][1:].isdigit()]
    requirement = {"id": f"R{max(numbers, default=0) + 1}", "text": text}
    requirements.append(requirement)
    snapshot.confirmed_requirements = json.dumps(requirements)
    return requirement


def add_requirement_for_user(db: Session, user: User, snapshot_id: int, text: str) -> Snapshot:
    snapshot = get_snapshot(db, user, snapshot_id)
    add_requirement(db, snapshot, text)
    db.commit()
    db.refresh(snapshot)
    return snapshot
