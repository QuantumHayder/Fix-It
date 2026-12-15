import difflib
import json
import uuid

from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import utc_now_iso
from app.core.config import settings
from app.codegen.validation import then_steps, validate_code
from behave.parser import ParserError, parse_feature
from app.core.exceptions import AppError, ConflictError, LLMError, NotFoundError
from app.llm import client as llm_client
from app.llm.guidelines import load_guidelines
from app.llm.prompt_builder import build_case_messages
from app.llm.schemas import GeneratedCase, GeneratedCases
from app.models.test_case import TestCase
from app.models.user import User
from app.services import chat_service, inspection_service
from app.services.llm_service import record_call

# smoke tests stay few and short (see guidelines/smoke.md)
MAX_CASES = {"smoke": 3, "regression": 6}


def case_status(case: TestCase) -> str:
    if case.approved_at:
        return "approved"
    if case.declined_at:
        return "declined"
    return "proposed"

# In short: show me each case once, in its newest version.
def latest_revisions(cases: list[TestCase]) -> list[TestCase]:
    """Each logical case can have several revisions; keep only the newest one."""
    latest = {}
    for case in cases:
        current = latest.get(case.logical_case_id)
        if current is None or case.version_no > current.version_no:
            latest[case.logical_case_id] = case
    return sorted(latest.values(), key=lambda c: c.id)


def to_response(case: TestCase) -> dict:
    """_summary_
        This turns a TestCase row into the dict the API returns.
        If the case already has generated Python code, it runs validate_code on it
    Args:
        case (TestCase): _description_

    Returns:
        dict: _description_
    """
    # cheap static checks, so they are always up to date with the stored code
    validation = None
    # If the case already has generated Python code, it runs validate_code on it
    if case.python_code:
        validation = validate_code(
            case.gherkin_code, case.python_code, case.page_object_code or "", case.snapshot.elements
        )

    return {
        "id": case.id,
        "snapshot_id": case.snapshot_id,
        "logical_case_id": case.logical_case_id,
        "version_no": case.version_no,
        "purpose": case.purpose,
        "steps": case.steps,
        "expected_result": case.expected_result,
        "gherkin_code": case.gherkin_code,
        "python_code": case.python_code,
        "page_object_code": case.page_object_code, # page_object_code is the case's Page Object Model (POM) file. The bundle stores it as pages/target_page.py, It's a Python class that represents the page being tested
        "validation": validation,
        "element_ids": sorted(el.id for el in case.elements),
        "status": case_status(case),
        "approved_at": case.approved_at,
        "declined_at": case.declined_at,
        "created_at": case.created_at,
    }


def check_gherkin(text: str) -> list[str]:
    """A light syntax check. The full Behave check comes with code generation."""
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    problems = []
    if not lines or not lines[0].startswith("Feature:"):
        problems.append("does not start with 'Feature:'")
    if not any(line.startswith(("Scenario:", "Scenario Outline:")) for line in lines):
        problems.append("has no 'Scenario:'")
    if not any(line.startswith(("Given ", "When ")) for line in lines):
        problems.append("has no 'Given' or 'When' step")
    # without a Then step the scenario checks nothing
    if not any(line.startswith("Then ") for line in lines):
        problems.append("has no 'Then' step")
    return problems


def _check_case(case: GeneratedCase, allowed_ids: set[int], warnings: list[str]) -> bool:
    """
        This checks one case the model proposed against what actually exists, so the model can't invent things ("grounding").
        It returns False when the case must be dropped and adds a line to warnings either way.
    """
    unknown = [i for i in case.element_ids if i not in allowed_ids]
    if unknown:
        warnings.append(f"'{case.purpose}' used unknown elements {unknown}; removed them.")
        case.element_ids = [i for i in case.element_ids if i in allowed_ids]

    if not case.element_ids:
        warnings.append(f"'{case.purpose}' uses no observed element; dropped.")
        return False
    if not case.steps or not case.expected_result.strip():
        warnings.append(f"'{case.purpose}' has no steps or no expected result; dropped.")
        return False

    # the model sometimes returns "\\n" instead of real newlines
    case.gherkin = case.gherkin.replace("\\n", "\n").strip()
    problems = check_gherkin(case.gherkin)
    if problems:
        warnings.append(f"Gherkin of '{case.purpose}' " + ", ".join(problems) + ". Review it before approving.")
    return True


def is_latest(db: Session, case: TestCase) -> bool:
    """True if no newer revision exists, in this inspection or another one
    (a maintenance repair moves the case to the rescanned inspection)."""
    newest = db.scalar(
        select(func.max(TestCase.version_no)).where(TestCase.logical_case_id == case.logical_case_id)
    )
    return newest == case.version_no


def current_cases(db: Session, snapshot) -> list[TestCase]:
    """The latest revision of every case that currently lives in this inspection."""
    return [c for c in latest_revisions(snapshot.test_cases) if is_latest(db, c)]


def list_cases(db: Session, user: User, snapshot_id: int) -> list[dict]:
    snapshot = inspection_service.get_snapshot(db, user, snapshot_id)
    return [to_response(c) for c in current_cases(db, snapshot)]


def generate_cases(db: Session, user: User, snapshot_id: int, model_name: str | None) -> dict:
    """Ask the model for new test case proposals and save them for review."""
    snapshot = inspection_service.get_snapshot(db, user, snapshot_id)
    if snapshot.selected_element_ids is None:
        raise AppError("Choose the elements, test type and goal first (PUT /snapshots/{id}/scope)")

    existing = current_cases(db, snapshot)
    # one batch at a time, so the tester reviews every proposal
    if any(case_status(c) == "proposed" for c in existing):
        raise ConflictError("Approve or decline the current proposals before generating new ones")

    model = llm_client.get_model(model_name or settings.OLLAMA_MODEL)

    selected_ids = set(json.loads(snapshot.selected_element_ids))
    elements = [el for el in snapshot.elements if el.id in selected_ids]

    guidelines, guideline_version = load_guidelines(snapshot.test_type)
    snapshot.guideline_version = guideline_version

    max_cases = MAX_CASES.get(snapshot.test_type, 5)
    reviewed = [{"purpose": c.purpose, "status": case_status(c)} for c in existing]
    messages = build_case_messages(snapshot, elements, guidelines, max_cases, reviewed)
    response = llm_client.chat(
        messages, model["name"], output_schema=GeneratedCases.model_json_schema()
    )

    # Validate the answer before trusting it
    answer = None
    if response.status == "success":
        try:
            answer = GeneratedCases.model_validate_json(response.content)
        except ValidationError:
            response.status = "error"
            response.error_message = "The model's answer did not match the expected JSON format"

    call = record_call(db, snapshot.id, model, "cases", messages, response)

    if answer is None:
        raise LLMError(f"Model call failed: {call.error_message}")

    # keep the questions, so the tester can answer them (they block approval while open)
    chat_service.save_questions(db, snapshot, answer.questions_for_tester, call)

    warnings = []
    if len(answer.cases) > max_cases:
        warnings.append(f"The model proposed {len(answer.cases)} cases; kept the first {max_cases}.")

    elements_by_id = {el.id: el for el in elements}
    new_cases = []
    for proposal in answer.cases[:max_cases]:
        if not _check_case(proposal, selected_ids, warnings):
            continue
        case = TestCase(
            snapshot_id=snapshot.id,
            logical_case_id=str(uuid.uuid4()),
            version_no=1,
            purpose=proposal.purpose.strip(),
            steps=json.dumps([s.strip() for s in proposal.steps if s.strip()]),
            expected_result=proposal.expected_result.strip(),
            gherkin_code=proposal.gherkin,
            created_at=utc_now_iso(),
        )
        case.elements = [elements_by_id[i] for i in sorted(set(proposal.element_ids))]
        db.add(case)
        new_cases.append(case)

    if not new_cases:
        db.commit()  # keeps the guideline version
        raise LLMError("The model did not propose any usable test case. Try again or adjust the goal.")

    db.commit()
    for case in new_cases:
        db.refresh(case)

    return {
        "cases": [to_response(c) for c in new_cases],
        "questions": answer.questions_for_tester,
        "warnings": warnings,
        "call": call,
    }


def get_case(db: Session, user: User, case_id: int) -> TestCase:
    case = db.get(TestCase, case_id)
    # 404 for other users' cases too, same as snapshots
    if case is None or case.snapshot.website.user_id != user.id:
        raise NotFoundError("Test case not found")
    return case


def get_latest_case(db: Session, user: User, case_id: int) -> TestCase:
    case = get_case(db, user, case_id)
    if not is_latest(db, case):
        raise ConflictError("Only the latest revision of a test case can be changed")
    return case


def new_revision(db: Session, case: TestCase, **changes) -> TestCase:
    """Revisions are never edited: a change makes a copy with version_no + 1.

    The approval is copied too, because code changes don't change what the
    approved case tests.
    """
    revision = TestCase(
        snapshot_id=case.snapshot_id,
        logical_case_id=case.logical_case_id,
        version_no=case.version_no + 1,
        previous_version_id=case.id,
        purpose=case.purpose,
        steps=case.steps,
        expected_result=case.expected_result,
        gherkin_code=case.gherkin_code,
        python_code=case.python_code,
        page_object_code=case.page_object_code,
        approved_at=case.approved_at,
        declined_at=case.declined_at,
        created_at=utc_now_iso(),
    )
    for field, value in changes.items():
        setattr(revision, field, value)
    revision.elements = list(case.elements)
    db.add(revision)
    return revision


def approve_case(db: Session, user: User, case_id: int) -> dict:
    """Gate 1: the tester accepts this exact revision for code generation."""
    case = get_latest_case(db, user, case_id)
    open_count = chat_service.open_question_count(db, case.snapshot_id)
    if open_count:
        raise ConflictError(
            f"Answer or skip the {open_count} open question{'s' if open_count > 1 else ''} "
            "from the assistant before approving: the expected behaviour must be confirmed, not guessed"
        )
    case.approved_at = utc_now_iso()
    case.declined_at = None
    db.commit()
    db.refresh(case)
    return to_response(case)


def decline_case(db: Session, user: User, case_id: int) -> dict:
    case = get_latest_case(db, user, case_id)
    case.declined_at = utc_now_iso()
    case.approved_at = None
    db.commit()
    db.refresh(case)
    return to_response(case)


# ---------- versions: history, diff, restore ----------

def _all_revisions(db: Session, case: TestCase) -> list[TestCase]:
    """Every revision of the same logical case, newest first."""
    return (
        db.query(TestCase)
        .filter(TestCase.logical_case_id == case.logical_case_id)
        .order_by(TestCase.version_no.desc())
        .all()
    )


def list_versions(db: Session, user: User, case_id: int) -> list[dict]:
    case = get_case(db, user, case_id)
    revisions = _all_revisions(db, case)
    return [
        {
            "id": r.id,
            "version_no": r.version_no,
            "previous_version_id": r.previous_version_id,
            "purpose": r.purpose,
            "status": case_status(r),
            "has_code": bool(r.python_code),
            "is_latest": i == 0,
            "created_at": r.created_at,
        }
        for i, r in enumerate(revisions)
    ]


def _diff_fields(case: TestCase) -> dict[str, str]:
    """The parts of a revision the tester can compare, as plain text."""
    return {
        "Purpose": case.purpose,
        "Steps": "\n".join(json.loads(case.steps)),
        "Expected result": case.expected_result,
        "Elements": "\n".join(f"#{el.id}" for el in sorted(case.elements, key=lambda e: e.id)),
        "Gherkin": case.gherkin_code,
        "Step definitions": case.python_code,
        "Page object": case.page_object_code or "",
    }


def diff_versions(db: Session, user: User, from_id: int, to_id: int) -> dict:
    """Text diff between two revisions of the same case (from = older side)."""
    old = get_case(db, user, from_id)
    new = get_case(db, user, to_id)
    if old.logical_case_id != new.logical_case_id:
        raise AppError("Both versions must belong to the same test case")

    old_fields = _diff_fields(old)
    new_fields = _diff_fields(new)
    changes = []
    for field in old_fields:
        if old_fields[field] == new_fields[field]:
            continue
        lines = difflib.unified_diff(
            old_fields[field].splitlines(),
            new_fields[field].splitlines(),
            fromfile=f"version {old.version_no}",
            tofile=f"version {new.version_no}",
            lineterm="",
        )
        changes.append({"field": field, "diff": "\n".join(lines)})

    return {
        "from_id": old.id,
        "from_version": old.version_no,
        "to_id": new.id,
        "to_version": new.version_no,
        "changes": changes,
    }


def restore_version(db: Session, user: User, case_id: int) -> dict:
    """Bring back an older revision as a NEW revision on top of the latest one.

    History is never deleted. If the restored version tests something else
    (purpose, steps, expected result or elements differ from the latest), the
    case goes back to review: Gate 1 must be passed again. Different Then
    steps in the Gherkin count as a different expectation too. If only the code
    differs, the latest approval stays.
    """
    old = get_case(db, user, case_id)
    latest = _all_revisions(db, old)[0]
    if old.id == latest.id:
        raise ConflictError("This is already the latest version")
    if old.snapshot_id != latest.snapshot_id:
        # its locators were observed on the page before the change
        raise ConflictError(
            f"Version {old.version_no} belongs to an earlier inspection (#{old.snapshot_id}) of the page; "
            "it can't be restored onto the current page. Restore a version from this inspection."
        )

    same_intent = (
        old.purpose == latest.purpose
        and old.steps == latest.steps
        and old.expected_result == latest.expected_result
        and {el.id for el in old.elements} == {el.id for el in latest.elements}
        and then_steps(old.gherkin_code) == then_steps(latest.gherkin_code)
    )

    revision = new_revision(
        db, latest,
        purpose=old.purpose,
        steps=old.steps,
        expected_result=old.expected_result,
        gherkin_code=old.gherkin_code,
        python_code=old.python_code,
        page_object_code=old.page_object_code,
    )
    revision.elements = list(old.elements)
    if not same_intent:
        revision.approved_at = None
        revision.declined_at = None
    db.commit()
    db.refresh(revision)
    return to_response(revision)


# ---------- editing what a case tests ----------

def edit_case(db: Session, user: User, case_id: int, data) -> dict:
    """The tester's own changes to purpose, steps, expected result and Gherkin.

    This changes what the case tests, so the new revision needs approval
    again (Gate 1). Existing code is kept: its checks show if it no longer
    fits the new Gherkin, and "Regenerate code" writes new steps.
    """
    case = get_latest_case(db, user, case_id)
    steps_json = json.dumps(data.steps)
    if (data.purpose == case.purpose and steps_json == case.steps
            and data.expected_result == case.expected_result and data.gherkin_code == case.gherkin_code):
        return to_response(case)  # nothing changed, no new version

    problems = check_gherkin(data.gherkin_code)
    try:
        parse_feature(data.gherkin_code)
    except ParserError as e:
        problems.append(str(e).splitlines()[0])
    if problems:
        raise AppError("The Gherkin " + ", ".join(problems))

    revision = new_revision(
        db, case,
        purpose=data.purpose,
        steps=steps_json,
        expected_result=data.expected_result,
        gherkin_code=data.gherkin_code,
    )
    revision.approved_at = None
    revision.declined_at = None
    db.commit()
    db.refresh(revision)
    return to_response(revision)
