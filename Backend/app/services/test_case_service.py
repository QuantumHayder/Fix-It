import json
import uuid

from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.clock import utc_now_iso
from app.core.config import settings
from app.codegen.validation import validate_code
from app.core.exceptions import AppError, ConflictError, LLMError, NotFoundError
from app.llm import client as llm_client
from app.llm.guidelines import load_guidelines
from app.llm.prompt_builder import build_case_messages
from app.llm.schemas import GeneratedCase, GeneratedCases
from app.models.test_case import TestCase
from app.models.user import User
from app.services import inspection_service
from app.services.llm_service import record_call

# smoke tests stay few and short (see guidelines/smoke.md)
MAX_CASES = {"smoke": 3, "regression": 6}


def case_status(case: TestCase) -> str:
    if case.approved_at:
        return "approved"
    if case.declined_at:
        return "declined"
    return "proposed"


def latest_revisions(cases: list[TestCase]) -> list[TestCase]:
    """Each logical case can have several revisions; keep only the newest one."""
    latest = {}
    for case in cases:
        current = latest.get(case.logical_case_id)
        if current is None or case.version_no > current.version_no:
            latest[case.logical_case_id] = case
    return sorted(latest.values(), key=lambda c: c.id)


def to_response(case: TestCase) -> dict:
    # cheap static checks, so they are always up to date with the stored code
    validation = None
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
        "page_object_code": case.page_object_code,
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
    """Ground one proposal in the selection. Returns False if it must be dropped."""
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


def list_cases(db: Session, user: User, snapshot_id: int) -> list[dict]:
    snapshot = inspection_service.get_snapshot(db, user, snapshot_id)
    return [to_response(c) for c in latest_revisions(snapshot.test_cases)]


def generate_cases(db: Session, user: User, snapshot_id: int, model_name: str | None) -> dict:
    """Ask the model for new test case proposals and save them for review."""
    snapshot = inspection_service.get_snapshot(db, user, snapshot_id)
    if snapshot.selected_element_ids is None:
        raise AppError("Choose the elements, test type and goal first (PUT /snapshots/{id}/scope)")

    existing = latest_revisions(snapshot.test_cases)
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
    newest = latest_revisions(case.snapshot.test_cases)
    if case not in newest:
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
