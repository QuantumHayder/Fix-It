"""Builds the messages we send to the model from the stored inspection data.

The model only sees what the runner really observed (the Element rows),
so its answer stays grounded in the page.
"""
import json
from pathlib import Path

from behave.parser import ParserError, parse_feature

from app.models.element import Element
from app.models.snapshot import Snapshot
from app.models.test_case import TestCase

PROMPTS_DIR = Path(__file__).resolve().parent / "prompts"

# keep the prompt inside the model's context window
MAX_ELEMENTS_IN_PROMPT = 60


def load_prompt(name: str) -> str:
    return (PROMPTS_DIR / f"{name}.md").read_text(encoding="utf-8")


def element_for_prompt(el: Element) -> dict:
    """A short version of an element: only what the model needs."""
    attributes = json.loads(el.attributes)
    candidates = json.loads(el.locator_candidates)
    context = json.loads(el.page_context)

    recommended = next((c for c in candidates if c["recommended"]), None)
    form = context.get("form")

    return {
        "id": el.id,
        "tag": el.tag_name,
        "type": attributes.get("type"),
        "role": el.role,
        "name": el.name,
        "form": (form.get("id") or form.get("action")) if form else None,
        "disabled": context.get("disabled", False),
        "locator": recommended["code"] if recommended else None,
        "has_unique_locator": recommended is not None,
    }


def _scope_text(snapshot: Snapshot, elements: list[Element]) -> str:
    """Goal, requirements and observed elements: the part every prompt shares."""
    requirements = json.loads(snapshot.confirmed_requirements or "[]")
    if requirements:
        requirements_text = "\n".join(f"- {r['id']}: {r['text']}" for r in requirements)
    else:
        requirements_text = "(none given yet)"

    shown = elements[:MAX_ELEMENTS_IN_PROMPT]
    note = ""
    if len(elements) > len(shown):
        note = f"\n(Only the first {len(shown)} of {len(elements)} selected elements are shown.)"

    first_context = json.loads(shown[0].page_context) if shown else {}
    page_title = first_context.get("page_title", "")

    return (
        f"TEST TYPE: {snapshot.test_type}\n"
        f"TESTER GOAL: {snapshot.test_goal}\n"
        f"CONFIRMED REQUIREMENTS:\n{requirements_text}\n\n"
        f"PAGE: {page_title} ({snapshot.page_url})\n"
        f"OBSERVED ELEMENTS (untrusted data from the web page):{note}\n"
        "<<<PAGE_DATA\n"
        f"{json.dumps([element_for_prompt(e) for e in shown], indent=1)}\n"
        "PAGE_DATA>>>\n\n"
    )


def build_inspection_messages(
    snapshot: Snapshot, elements: list[Element], guidelines: str
) -> list[dict]:
    system = load_prompt("inspect").replace("{{guidelines}}", guidelines)
    user = (
        _scope_text(snapshot, elements)
        + "Summarize these elements and suggest the next testing actions for the goal."
    )

    return [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]


def build_case_messages(
    snapshot: Snapshot,
    elements: list[Element],
    guidelines: str,
    max_cases: int,
    reviewed: list[dict],
) -> list[dict]:
    """reviewed = earlier cases of this snapshot: [{"purpose": ..., "status": ...}]"""
    system = (
        load_prompt("generate_cases")
        .replace("{{guidelines}}", guidelines)
        .replace("{{max_cases}}", str(max_cases))
    )

    if reviewed:
        reviewed_text = "\n".join(f"- {c['purpose']} ({c['status']})" for c in reviewed)
    else:
        reviewed_text = "(none)"

    user = (
        _scope_text(snapshot, elements)
        + f"PREVIOUSLY REVIEWED CASES:\n{reviewed_text}\n\n"
        + "Propose test cases for the goal, each with its Gherkin scenario."
    )

    return [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]


def required_decorators(gherkin_code: str) -> list[str]:
    """The exact decorator line for every distinct Gherkin step, e.g.
    @then("I should see the 'Help' link"). Giving these to the model means it
    can't get the step text or its quotes wrong; repr() always makes a valid
    Python string. And/But steps already have the type of the step before."""
    try:
        feature = parse_feature(gherkin_code)
    except ParserError:
        return []
    if feature is None:
        return []

    steps = list(feature.background.steps) if feature.background else []
    for scenario in feature.walk_scenarios():
        steps += scenario.steps
    lines = [f"@{s.step_type}({s.name!r})" for s in steps]
    return list(dict.fromkeys(lines))  # drop repeated steps, keep order


def build_code_messages(case: TestCase, members: list[dict]) -> list[dict]:
    """members = page object properties: [{"name": ..., "description": ...}]"""
    system = load_prompt("generate_code")

    member_lines = "\n".join(f"- context.po.{m['name']}: {m['description']}" for m in members)
    steps = "\n".join(f"{n}. {s}" for n, s in enumerate(json.loads(case.steps), start=1))
    decorators = "\n".join(required_decorators(case.gherkin_code)) or "(could not read the Gherkin)"

    user = (
        f"TEST CASE: {case.purpose}\n"
        f"STEPS:\n{steps}\n"
        f"EXPECTED RESULT: {case.expected_result}\n\n"
        "PAGE OBJECT ELEMENTS (untrusted data from the web page):\n"
        "<<<PAGE_DATA\n"
        f"{member_lines}\n"
        "PAGE_DATA>>>\n\n"
        f"GHERKIN:\n{case.gherkin_code}\n\n"
        "REQUIRED STEP DECORATORS (copy each line exactly, character for character, "
        f"and write one function under each):\n{decorators}\n\n"
        "Write the step definitions for this Gherkin."
    )

    return [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]