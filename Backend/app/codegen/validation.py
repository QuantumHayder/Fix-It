"""Checks generated code WITHOUT running it.

The step code comes from the model, so the backend only reads it (ast) and
never imports it. Step matching uses behave's own Gherkin parser and the
same "parse" matcher behave uses by default, so a step that matches here
also matches when behave runs it.
"""
import ast
import json

import parse
from behave.parser import ParserError, parse_feature

from app.models.element import Element

STEP_DECORATORS = {"given", "when", "then", "step"}
ALLOWED_IMPORTS = {"behave", "playwright.sync_api", "re"}
# things step code must never call
FORBIDDEN_CALLS = {
    "eval", "exec", "open", "compile", "__import__", "input", "breakpoint",
    "getattr", "setattr", "delattr", "globals", "locals", "vars", "use_step_matcher",
}
# elements must come from the page object, and only the page object opens the page
RAW_PAGE_METHODS = {
    "locator", "get_by_role", "get_by_text", "get_by_label", "get_by_placeholder",
    "get_by_test_id", "get_by_alt_text", "get_by_title", "frame_locator",
    "query_selector", "query_selector_all", "goto", "evaluate", "route", "set_content",
}


def _is_context_po(node: ast.AST) -> bool:
    """True for the expression `context.po`."""
    return (
        isinstance(node, ast.Attribute) and node.attr == "po"
        and isinstance(node.value, ast.Name) and node.value.id == "context"
    )


def page_object_members(page_object_code: str) -> dict[str, str]:
    """{property name: locator code} read from the page object class."""
    members = {}
    for node in ast.walk(ast.parse(page_object_code)):
        if isinstance(node, ast.FunctionDef) and node.body and isinstance(node.body[-1], ast.Return):
            returned = ast.get_source_segment(page_object_code, node.body[-1].value) or ""
            if returned.startswith("self.page."):
                members[node.name] = returned.removeprefix("self.")
    return members


def check_page_object(page_object_code: str, elements: list[Element]) -> list[str]:
    """Every locator in the page object must be a unique locator observed on the page."""
    try:
        members = page_object_members(page_object_code)
    except SyntaxError as e:
        return [f"Page object: syntax error on line {e.lineno}: {e.msg}"]

    observed = set()
    for el in elements:
        for c in json.loads(el.locator_candidates):
            if c["unique"] and c["matches_element"]:
                observed.add(c["code"])

    return [
        f"Page object: '{name}' uses a locator that was not observed as unique: {locator}"
        for name, locator in members.items() if locator not in observed
    ]


def _step_definitions(tree: ast.Module, errors: list[str]) -> list[dict]:
    """[{"type": "given", "pattern": "I am on the page", "function": node}]"""
    definitions = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.FunctionDef):
            continue
        for deco in node.decorator_list:
            if not (isinstance(deco, ast.Call) and isinstance(deco.func, ast.Name)
                    and deco.func.id in STEP_DECORATORS):
                continue
            if not (deco.args and isinstance(deco.args[0], ast.Constant)
                    and isinstance(deco.args[0].value, str)):
                errors.append(f"Line {deco.lineno}: the step pattern must be a plain string")
                continue
            definitions.append({"type": deco.func.id, "pattern": deco.args[0].value, "function": node})
    return definitions


def _check_safety(tree: ast.Module, member_names: set[str], errors: list[str]) -> None:
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name not in ALLOWED_IMPORTS:
                    errors.append(f"Line {node.lineno}: import of '{alias.name}' is not allowed")
        elif isinstance(node, ast.ImportFrom):
            if node.module not in ALLOWED_IMPORTS:
                errors.append(f"Line {node.lineno}: import from '{node.module}' is not allowed")
        elif isinstance(node, ast.Call):
            func = node.func
            if isinstance(func, ast.Name) and func.id in FORBIDDEN_CALLS:
                errors.append(f"Line {node.lineno}: '{func.id}()' is not allowed in step code")
            if isinstance(func, ast.Attribute) and func.attr in RAW_PAGE_METHODS:
                errors.append(
                    f"Line {node.lineno}: '.{func.attr}()' is not allowed; "
                    "use the page object (context.po.<element>) instead"
                )
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("__"):
                errors.append(f"Line {node.lineno}: access to '{node.attr}' is not allowed")
            elif _is_context_po(node.value) and node.attr not in member_names | {"open"}:
                errors.append(
                    f"Line {node.lineno}: 'context.po.{node.attr}' is not an element of the page object"
                )


def _checks_something(function: ast.FunctionDef) -> bool:
    """A Then step must assert: an assert statement or a Playwright expect(...)."""
    for node in ast.walk(function):
        if isinstance(node, ast.Assert):
            return True
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "expect":
            return True
    return False


def validate_code(gherkin_code: str, python_code: str, page_object_code: str,
                  elements: list[Element]) -> dict:
    """Returns {"ok": bool, "errors": [...], "warnings": [...]}."""
    errors = []
    warnings = []

    # 1. Gherkin syntax, with behave's own parser
    feature = None
    try:
        feature = parse_feature(gherkin_code)
        if feature is None:
            errors.append("Gherkin: the feature is empty")
    except ParserError as e:
        errors.append(f"Gherkin: {e}")

    # 2. Page object: syntax + locators observed on the page
    errors += check_page_object(page_object_code, elements)
    try:
        member_names = set(page_object_members(page_object_code))
    except SyntaxError:
        member_names = set()

    # 3. Step code: syntax, safety, page object use
    try:
        tree = ast.parse(python_code)
    except SyntaxError as e:
        errors.append(f"Step code: syntax error on line {e.lineno}: {e.msg}")
        return {"ok": False, "errors": errors, "warnings": warnings}

    _check_safety(tree, member_names, errors)
    definitions = _step_definitions(tree, errors)
    if not definitions:
        errors.append("Step code: no @given/@when/@then step definitions found")

    seen = set()
    for d in definitions:
        key = (d["type"], d["pattern"])
        if key in seen:
            errors.append(f"Step code: '@{d['type']}(\"{d['pattern']}\")' is defined twice")
        seen.add(key)
        try:
            d["matcher"] = parse.compile(d["pattern"])
        except ValueError as e:
            d["matcher"] = None
            errors.append(f"Step code: invalid step pattern \"{d['pattern']}\": {e}")
        if d["type"] == "then" and not _checks_something(d["function"]):
            errors.append(f"Step code: then-step \"{d['pattern']}\" checks nothing (needs assert or expect)")

    # 4. Bindings: every Gherkin step matches exactly one definition
    used = set()
    if feature is not None:
        steps = list(feature.background.steps) if feature.background else []
        for scenario in feature.walk_scenarios():
            steps += scenario.steps
        for step in steps:
            matches = [
                d for d in definitions
                if d["type"] in (step.step_type, "step") and d["matcher"] and d["matcher"].parse(step.name)
            ]
            text = f"{step.keyword} {step.name}"
            if not matches:
                errors.append(f"Binding: no step definition matches '{text}'")
            elif len(matches) > 1:
                errors.append(f"Binding: '{text}' matches {len(matches)} step definitions")
            for d in matches:
                used.add((d["type"], d["pattern"]))

        for d in definitions:
            if (d["type"], d["pattern"]) not in used:
                warnings.append(f"Step definition \"{d['pattern']}\" is not used by the Gherkin")

    return {"ok": not errors, "errors": errors, "warnings": warnings}
