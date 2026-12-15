"""Maintenance: compare a rescan with the inspection before it and repair locators.

Flow (the tester starts every step):
  1. Rescan: a new inspection of the same page (Snapshot.previous_snapshot_id).
  2. Compare: every old element is matched against the new page by evidence
     (test id, id, accessible name, href, attributes, label, form).
       unchanged  the old locator still finds exactly one element of the same kind
       changed    one clear best match: a locator repair can be proposed
       ambiguous  several similar matches: the tester must choose
       missing    no match: nothing to repair, the test should fail
  3. Repair (Gate 3): only page object LOCATORS change. Steps, Gherkin and
     assertions stay exactly the same, and the member names stay the same,
     so the step code still works. The tester sees the evidence and the diff
     and applies it; the result is a new revision on the new inspection,
     which needs a new run approval (Gate 2) like any code change.

Uniqueness alone does not prove identity, so a match needs supporting
signals, and conflicting signals are shown next to them.
"""
import difflib
import json

from sqlalchemy.orm import Session

from app.codegen.page_object import build_page_object, describe, recommended_locator
from app.codegen.validation import page_object_members, used_members, validate_code
from app.core.exceptions import AppError, ConflictError
from app.models.element import Element
from app.models.snapshot import Snapshot
from app.models.test_case import TestCase
from app.models.user import User
from app.services import inspection_service, test_case_service

# a candidate needs at least this score to count as a match
MIN_SCORE = 4
# a second candidate this close to the best one makes the match ambiguous
AMBIGUOUS_GAP = 1
# attributes that are meant to identify an element for tests
TEST_ID_ATTRIBUTES = ("data-testid", "data-test-id", "data-test", "data-qa", "data-cy")


# ---------- matching one element ----------

def _kind(el: Element) -> str:
    return el.role or el.tag_name


def _norm(text) -> str:
    """Compare text without case, extra spaces or icon-font characters."""
    text = "".join(ch for ch in str(text or "") if not "" <= ch <= "")
    return " ".join(text.lower().split())


def _signals(old: Element, new: Element) -> tuple[int, list[str], list[str]]:
    """(score, supporting signals, conflicting signals) for "new is the old element"."""
    old_attrs, new_attrs = json.loads(old.attributes), json.loads(new.attributes)
    old_ctx, new_ctx = json.loads(old.page_context), json.loads(new.page_context)
    score, supporting, conflicting = 0, [], []

    def compare(label: str, a, b, points: int, similar_points: int = 0) -> None:
        nonlocal score
        a, b = _norm(a), _norm(b)
        if not a and not b:
            return
        if a == b:
            score += points
            supporting.append(f"same {label} ({a!r})")
        elif a and b and similar_points and difflib.SequenceMatcher(None, a, b).ratio() >= 0.6:
            score += similar_points
            supporting.append(f"similar {label} ({a!r} → {b!r})")
        elif a and b:
            conflicting.append(f"{label} changed ({a!r} → {b!r})")
        elif a:
            conflicting.append(f"{label} {a!r} is gone")

    for attr in TEST_ID_ATTRIBUTES:
        if old_attrs.get(attr) or new_attrs.get(attr):
            compare("test id", old_attrs.get(attr), new_attrs.get(attr), 4)
    compare("id", old.html_id, new.html_id, 3)
    compare("accessible name", old.name, new.name, 3, similar_points=1)
    compare("link target", old_attrs.get("href"), new_attrs.get("href"), 3)
    compare("name attribute", old_attrs.get("name"), new_attrs.get("name"), 2)
    compare("placeholder", old_attrs.get("placeholder"), new_attrs.get("placeholder"), 2)
    compare("label", old_ctx.get("label"), new_ctx.get("label"), 2)
    compare("type", old_attrs.get("type"), new_attrs.get("type"), 1)
    old_form, new_form = old_ctx.get("form") or {}, new_ctx.get("form") or {}
    if old_form or new_form:
        compare("form", old_form.get("id") or old_form.get("action"),
                new_form.get("id") or new_form.get("action"), 1)
    return score, supporting, conflicting


def _candidate(old: Element, new: Element) -> dict:
    score, supporting, conflicting = _signals(old, new)
    locator = recommended_locator(new)
    return {
        "element_id": new.id,
        "description": describe(new),
        "locator": locator,
        "usable": locator is not None,  # a repair needs a locator that finds exactly this element
        "score": score,
        "supporting": supporting,
        "conflicting": conflicting,
    }


def match_element(old: Element, new_elements: list[Element]) -> dict:
    """Where did this old element go on the new page?"""
    old_locator = recommended_locator(old)
    candidates = sorted(
        (_candidate(old, new) for new in new_elements if _kind(new) == _kind(old)),
        key=lambda c: c["score"], reverse=True,
    )
    candidates = [c for c in candidates if c["score"] > 0][:5]

    # the old locator still finds exactly one element of the same kind on the new page
    same = next((c for c in candidates if old_locator and c["locator"] == old_locator), None)
    if same is None and old_locator:
        for new in new_elements:
            if recommended_locator(new) == old_locator and _kind(new) == _kind(old):
                same = _candidate(old, new)
                candidates.insert(0, same)
                break

    # strong = enough evidence to be the same element, usable or not
    strong = [c for c in candidates if c["score"] >= MIN_SCORE]
    note = None
    if same is not None and (not strong or same["score"] >= strong[0]["score"] - AMBIGUOUS_GAP):
        status, match = "unchanged", same
    elif not strong:
        status, match = "missing", None
    elif len(strong) > 1 and strong[1]["score"] >= strong[0]["score"] - AMBIGUOUS_GAP:
        status, match = "ambiguous", None
        if not any(c["usable"] for c in strong):
            note = ("Several similar elements, and none of them has a locator that finds it uniquely. "
                    "The page needs a stable id or test id for them.")
    elif strong[0]["usable"]:
        status, match = "changed", strong[0]
    else:
        status, match = "missing", None
        note = "A similar element exists, but no locator finds it uniquely, so a test can't target it."

    return {
        "old_element_id": old.id,
        "old_description": describe(old),
        "old_locator": old_locator,
        "status": status,
        "match_element_id": match["element_id"] if match else None,
        "new_locator": match["locator"] if match else None,
        "candidates": candidates,
        "note": note,
    }


# ---------- comparing two inspections ----------

def _snapshots(db: Session, user: User, snapshot_id: int) -> tuple[Snapshot, Snapshot]:
    new = inspection_service.get_snapshot(db, user, snapshot_id)
    if new.previous_snapshot_id is None:
        raise AppError("This inspection has no earlier inspection of the same page to compare with")
    return new.previous_snapshot, new


def _compare(old: Snapshot, new: Snapshot) -> dict[int, dict]:
    """{old element id: match result} for every element of the old inspection."""
    return {el.id: match_element(el, new.elements) for el in old.elements}


def _repair_plan(case: TestCase, new: Snapshot, matches: dict[int, dict],
                 choices: dict[int, int] | None = None) -> dict:
    """What a locator repair of this case would change.

    Each page object member is traced back to its old element (by its locator),
    then to the element on the new page. choices = {old element id: new element id}
    from the tester, for ambiguous matches (or to pick another candidate).
    """
    choices = choices or {}
    old_elements = case.snapshot.elements
    by_locator = {recommended_locator(el): el for el in old_elements if recommended_locator(el)}
    new_by_id = {el.id: el for el in new.elements}
    used = used_members(case.python_code)

    repairs = []
    names = {}  # new element id -> member name to keep
    new_member_elements = []
    blocked = needs_choice = changed = False
    for member, locator in page_object_members(case.page_object_code or "").items():
        old_el = by_locator.get(locator)
        match = matches.get(old_el.id) if old_el is not None else None
        repair = {
            "member": member,
            "used_by_steps": member in used,
            "old_element_id": old_el.id if old_el else None,
            "old_description": describe(old_el) if old_el else member,
            "old_locator": locator,
            "status": match["status"] if match else "missing",
            "chosen_element_id": None,
            "new_locator": None,
            "candidates": match["candidates"] if match else [],
            "problem": None,
        }

        chosen = match["match_element_id"] if match else None
        if old_el is not None and old_el.id in choices:
            # the tester picked a candidate (needed for ambiguous matches)
            usable_ids = {c["element_id"] for c in repair["candidates"] if c["usable"]}
            if choices[old_el.id] not in usable_ids:
                raise AppError(f"Element #{choices[old_el.id]} is not a usable candidate for '{member}'")
            chosen = choices[old_el.id]

        if chosen is not None:
            new_el = new_by_id[chosen]
            repair["chosen_element_id"] = chosen
            repair["new_locator"] = recommended_locator(new_el)
            names[new_el.id] = member
            new_member_elements.append(new_el)
            if repair["new_locator"] != locator:
                changed = True
        elif repair["used_by_steps"]:
            if repair["status"] == "ambiguous" and any(c["usable"] for c in repair["candidates"]):
                needs_choice = True
                repair["problem"] = "Several elements on the new page could be this one: choose the right one."
            elif match and match.get("note"):
                blocked = True
                repair["problem"] = match["note"]
            else:
                blocked = True
                repair["problem"] = ("Not found on the new page. A locator repair can't fix this: run the test "
                                     "to see the failure, or review the test case.")
        # members the steps don't use and that can't be matched are left out of the new page object
        repairs.append(repair)

    if blocked:
        status = "blocked"
    elif needs_choice:
        status = "needs_choice"
    elif changed:
        status = "repairable"
    else:
        status = "unchanged"
    return {"status": status, "repairs": repairs, "names": names, "elements": new_member_elements}


def _current_old_cases(db: Session, old: Snapshot) -> list[TestCase]:
    """Cases with approved code that still live in the old inspection."""
    return [
        c for c in test_case_service.current_cases(db, old)
        if test_case_service.case_status(c) == "approved" and c.python_code and c.page_object_code
    ]


def get_maintenance(db: Session, user: User, snapshot_id: int) -> dict:
    """Changes between the previous inspection and this rescan, and what they mean for the tests."""
    old, new = _snapshots(db, user, snapshot_id)
    matches = _compare(old, new)

    matched_new_ids = {m["match_element_id"] for m in matches.values() if m["match_element_id"]}
    added = [el for el in new.elements if el.id not in matched_new_ids]
    summary = {s: 0 for s in ("unchanged", "changed", "ambiguous", "missing")}
    for m in matches.values():
        summary[m["status"]] += 1
    summary["added"] = len(added)

    cases = []
    for case in _current_old_cases(db, old):
        plan = _repair_plan(case, new, matches)
        cases.append({
            "case_id": case.id,
            "logical_case_id": case.logical_case_id,
            "purpose": case.purpose,
            "version_no": case.version_no,
            "status": plan["status"],
            "repairs": plan["repairs"],
        })

    return {
        "snapshot_id": new.id,
        "previous_snapshot_id": old.id,
        "page_url": new.page_url,
        "summary": summary,
        # unchanged elements are left out to keep the list short
        "element_changes": [m for m in matches.values() if m["status"] != "unchanged"],
        "added_elements": [{"element_id": el.id, "description": describe(el)} for el in added],
        "cases": cases,
    }


# ---------- preview and apply (Gate 3) ----------

def _build_repair(db: Session, user: User, snapshot_id: int, case_id: int, choices: dict[int, int]):
    old, new = _snapshots(db, user, snapshot_id)
    case = test_case_service.get_latest_case(db, user, case_id)  # the expected parent version
    if case.snapshot_id != old.id:
        raise ConflictError("This case does not belong to the inspection before this rescan")
    if test_case_service.case_status(case) != "approved" or not case.python_code:
        raise ConflictError("Only approved cases with code can be repaired")

    plan = _repair_plan(case, new, _compare(old, new), choices)
    page_object_code, _, _ = build_page_object(new.page_url, plan["elements"], names=plan["names"])
    # the same step code and Gherkin, checked against the NEW page
    validation = validate_code(case.gherkin_code, case.python_code, page_object_code, new.elements)
    diff = "\n".join(difflib.unified_diff(
        (case.page_object_code or "").splitlines(), page_object_code.splitlines(),
        fromfile=f"page object, version {case.version_no}",
        tofile="page object, repaired", lineterm="",
    ))
    return case, new, plan, page_object_code, validation, diff


def preview_repair(db: Session, user: User, snapshot_id: int, case_id: int, choices: dict[int, int]) -> dict:
    case, _, plan, page_object_code, validation, diff = _build_repair(db, user, snapshot_id, case_id, choices)
    return {
        "case_id": case.id,
        "status": plan["status"],
        "repairs": plan["repairs"],
        "can_apply": plan["status"] in ("repairable", "unchanged") and validation["ok"],
        "validation": validation,
        "diff": diff,
        "page_object_code": page_object_code,
    }


def apply_repair(db: Session, user: User, snapshot_id: int, case_id: int, choices: dict[int, int]) -> dict:
    """Gate 3: the tester approved this exact locator repair.

    The new revision lives on the rescanned inspection. Only the page object
    changes; the approval of what the case tests (Gate 1) stays, and running
    it needs a new run approval (Gate 2) because the code changed.
    """
    case, new, plan, page_object_code, validation, diff = _build_repair(db, user, snapshot_id, case_id, choices)
    if plan["status"] == "blocked":
        raise ConflictError("Some elements the steps use are missing on the new page; a locator repair can't fix that")
    if plan["status"] == "needs_choice":
        raise ConflictError("Choose the right element for every ambiguous match first")
    if not validation["ok"]:
        raise ConflictError("The repaired code would fail its checks: " + "; ".join(validation["errors"]))

    old = case.snapshot
    # the rescan takes over the scope of the inspection it replaces
    if new.test_type is None:
        new.test_type = old.test_type
        new.test_goal = old.test_goal
        new.guideline_version = old.guideline_version
    if new.confirmed_requirements is None:
        new.confirmed_requirements = old.confirmed_requirements
    selected = set(json.loads(new.selected_element_ids or "[]"))
    selected |= {el.id for el in plan["elements"]}
    new.selected_element_ids = json.dumps(sorted(selected))

    # the case's elements, traced to the new page (the ones that could not be traced are dropped)
    traced = {r["old_element_id"]: r["chosen_element_id"] for r in plan["repairs"] if r["chosen_element_id"]}
    new_by_id = {el.id: el for el in new.elements}
    revision = test_case_service.new_revision(
        db, case, snapshot_id=new.id, page_object_code=page_object_code,
    )
    revision.elements = [new_by_id[traced[el.id]] for el in case.elements if el.id in traced]
    db.commit()
    db.refresh(revision)
    return {"case": test_case_service.to_response(revision), "diff": diff}
