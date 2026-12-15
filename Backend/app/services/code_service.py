import json

from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.codegen.page_object import build_page_object, describe
from app.codegen.validation import align_step_patterns, then_steps, validate_code
from app.core.config import settings
from app.core.exceptions import AppError, ConflictError, LLMError
from app.llm import client as llm_client
from app.llm.prompt_builder import build_code_messages
from app.llm.schemas import GeneratedSteps
from app.models.user import User
from app.schemas.test_case import UpdateCodeRequest
from app.services import test_case_service
from app.services.llm_service import record_call

# if the first answer fails validation, the model gets one more try with the errors
MAX_FIX_ATTEMPTS = 1


def _clean_code(text: str) -> str:
    """Remove ``` fences some models add, and make sure the file ends with a newline."""
    lines = text.strip().splitlines()
    if lines and lines[0].startswith("```"):
        lines = lines[1:]
    if lines and lines[-1].startswith("```"):
        lines = lines[:-1]
    return "\n".join(lines).strip() + "\n"


def generate_code(db: Session, user: User, case_id: int, model_name: str | None) -> dict:
    """Write the behave step definitions + page object for one approved case."""
    case = test_case_service.get_latest_case(db, user, case_id)
    if test_case_service.case_status(case) != "approved":
        raise ConflictError("Approve the test case before generating its code")

    snapshot = case.snapshot
    selected_ids = set(json.loads(snapshot.selected_element_ids or "[]"))
    elements = [el for el in snapshot.elements if el.id in selected_ids]

    # The page object comes from the inspection, never from the model
    page_object_code, members, skipped = build_page_object(snapshot.page_url, elements)
    in_page_object = {m["element_id"] for m in members}
    missing = [el.id for el in case.elements if el.id not in in_page_object]
    if missing:
        raise AppError(
            f"Elements {missing} have no unique locator, so a test cannot target them. "
            "Decline this case or inspect the page again."
        )

    model = llm_client.get_model(model_name or settings.OLLAMA_MODEL)
    messages = build_code_messages(case, members)

    calls = []
    code = None
    for attempt in range(1 + MAX_FIX_ATTEMPTS):
        response = llm_client.chat(
            messages, model["name"], output_schema=GeneratedSteps.model_json_schema()
        )
        answer = None
        if response.status == "success":
            try:
                answer = GeneratedSteps.model_validate_json(response.content)
            except ValidationError:
                response.status = "error"
                response.error_message = "The model's answer did not match the expected JSON format"
        calls.append(record_call(db, snapshot.id, model, "code", messages, response))

        if answer is None:
            break  # keep the code from the earlier try, if there is one

        code = _clean_code(answer.step_definitions)
        # put back step text the model changed slightly (quotes, a word)
        code = align_step_patterns(case.gherkin_code, code)
        validation = validate_code(case.gherkin_code, code, page_object_code, snapshot.elements)
        if validation["ok"]:
            break

        # show the model exactly what failed and ask for the whole file again
        problems = "\n".join(f"- {e}" for e in validation["errors"])
        messages = messages + [
            {"role": "assistant", "content": response.content},
            {"role": "user", "content": f"The step definitions failed these checks:\n{problems}\n\n"
                                        "Return the corrected complete file."},
        ]

    if code is None:
        raise LLMError(f"Model call failed: {calls[-1].error_message}")

    if case.python_code:
        # code existed already: keep it as the previous version
        case = test_case_service.new_revision(
            db, case, python_code=code, page_object_code=page_object_code
        )
    else:
        # first code for this revision (the columns were empty)
        case.python_code = code
        case.page_object_code = page_object_code
    db.commit()
    db.refresh(case)

    return {
        "case": test_case_service.to_response(case),
        "skipped_elements": [describe(el) for el in skipped],
        "calls": calls,
    }


def update_code(db: Session, user: User, case_id: int, data: UpdateCodeRequest) -> dict:
    """Save the tester's manual edits as a new revision.

    Changing a Then step changes what the case expects, so the new revision
    goes back to case review (Gate 1). Other edits keep the approval.
    """
    case = test_case_service.get_latest_case(db, user, case_id)
    if test_case_service.case_status(case) != "approved" or not case.python_code:
        raise ConflictError("Only approved cases with generated code can be edited here")

    if data.gherkin_code == case.gherkin_code and data.python_code == case.python_code:
        return test_case_service.to_response(case)  # nothing changed, no new version

    revision = test_case_service.new_revision(
        db, case, gherkin_code=data.gherkin_code, python_code=data.python_code
    )
    old_then = then_steps(case.gherkin_code)
    new_then = then_steps(data.gherkin_code)
    # unreadable Gherkin counts as changed: we can't tell it expects the same
    if new_then is None or new_then != old_then:
        revision.approved_at = None
        revision.declined_at = None
    db.commit()
    db.refresh(revision)
    return test_case_service.to_response(revision)
