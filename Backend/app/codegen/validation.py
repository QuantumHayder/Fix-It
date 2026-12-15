"""Checks generated code WITHOUT running it.

The step code comes from the model, so the backend only reads it (ast) and
never imports it. Step matching uses behave's own Gherkin parser and the
same "parse" matcher behave uses by default, so a step that matches here
also matches when behave runs it.
"""
import ast
import difflib
import json
import re

import parse
from behave.parser import ParserError, parse_feature

from app.codegen.page_object import link_target
from app.models.element import Element

STEP_DECORATORS = {"given", "when", "then", "step"}
ALLOWED_IMPORTS = {"behave", "playwright.sync_api", "re"}
# builtins step code must never use, called or not (f = eval; f(...) is caught too)
FORBIDDEN_CALLS = {
    "eval", "exec", "open", "compile", "__import__", "input", "breakpoint",
    "getattr", "setattr", "delattr", "globals", "locals", "vars", "use_step_matcher",
}
# Playwright methods that read or write files on this computer, run scripts in
# the page, or open other pages/browsers. Also str.format: "{0.__class__}".format(x)
# hides a "__" lookup inside a string, where the attribute check can't see it.
FORBIDDEN_METHODS = {
    "set_input_files", "screenshot", "pdf", "save_as",
    "new_page", "new_context", "new_cdp_session", "launch", "connect", "connect_over_cdp",
    "expose_function", "expose_binding", "add_init_script", "add_script_tag", "add_style_tag",
    "evaluate_handle", "eval_on_selector", "eval_on_selector_all", "wait_for_function",
    "format", "format_map",
}
# what step code may use from behave's context. The rest (browser, playwright,
# the result record fixit, ...) belongs to the fixed environment.py.
ALLOWED_CONTEXT_ATTRIBUTES = {"page", "po", "table", "text"}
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


def used_members(python_code: str) -> set[str]:
    """Names of page object members the step code uses (context.po.<name>)."""
    try:
        tree = ast.parse(python_code)
    except SyntaxError:
        return set()
    return {node.attr for node in ast.walk(tree)
            if isinstance(node, ast.Attribute) and _is_context_po(node.value)}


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
        elif isinstance(node, ast.Name):
            # any use of a forbidden builtin or a "__" name, not only a direct call
            if node.id in FORBIDDEN_CALLS:
                errors.append(f"Line {node.lineno}: '{node.id}' is not allowed in step code")
            elif node.id.startswith("__"):
                errors.append(f"Line {node.lineno}: access to '{node.id}' is not allowed")
        elif isinstance(node, ast.Call):
            func = node.func
            if isinstance(func, ast.Attribute) and func.attr in RAW_PAGE_METHODS:
                errors.append(
                    f"Line {node.lineno}: '.{func.attr}()' is not allowed; "
                    "use the page object (context.po.<element>) instead"
                )
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("__"):
                errors.append(f"Line {node.lineno}: access to '{node.attr}' is not allowed")
            elif node.attr in FORBIDDEN_METHODS:
                errors.append(
                    f"Line {node.lineno}: '.{node.attr}' is not allowed in step code; "
                    "use only the page object, its actions and expect(...)"
                )
            elif (isinstance(node.value, ast.Name) and node.value.id == "context"
                  and node.attr not in ALLOWED_CONTEXT_ATTRIBUTES):
                errors.append(
                    f"Line {node.lineno}: 'context.{node.attr}' is not allowed; "
                    "step code may only use context.page and context.po"
                )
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


def _gherkin_steps(feature) -> list:
    """All steps of the feature (background first). And/But already have the
    type of the step before them."""
    steps = list(feature.background.steps) if feature.background else []
    for scenario in feature.walk_scenarios():
        steps += scenario.steps
    return steps


def _binds(definition: dict, step) -> bool:
    """Same rule behave uses: same step type and the "parse" pattern matches."""
    if definition["type"] not in (step.step_type, "step"):
        return False
    try:
        return bool(parse.compile(definition["pattern"]).parse(step.name))
    except ValueError:
        return False


def then_steps(gherkin_code: str) -> list[str] | None:
    """The Then steps (with their And/But steps): what the case expects.
    None if the Gherkin can't be read."""
    try:
        feature = parse_feature(gherkin_code)
    except ParserError:
        return None
    if feature is None:
        return None
    return [s.name for s in _gherkin_steps(feature) if s.step_type == "then"]


# ---------- evidence: checked values must come from somewhere ----------

def _evidence(gherkin_code: str, elements: list[Element]) -> dict:
    """What a checked value may be copied from.

    any:          Gherkin + requirements + everything observed (lower-case text)
    requirements: the confirmed requirements only (lower-case text)
    titles/urls:  page titles and URLs the inspection really saw
                  (the inspected page, and where each observed link goes)
    """
    gherkin_and_observed = [gherkin_code]
    requirements = []
    titles = set()
    urls = set()
    if elements:
        # not snapshot.page_url: it is stored without the "/" the browser adds,
        # and only the browser's form passes to_have_url
        snapshot = elements[0].snapshot
        for req in json.loads(snapshot.confirmed_requirements or "[]"):
            requirements.append(req.get("text", ""))
    for el in elements:
        context = json.loads(el.page_context)
        if context.get("page_title"):
            titles.add(context["page_title"])
        if context.get("page_url"):
            urls.add(context["page_url"])
        if link_target(el):
            urls.add(link_target(el))
        gherkin_and_observed += [el.name or "", el.html_id or "", str(context.get("text") or ""),
                                 str(context.get("label") or "")]
        gherkin_and_observed += [str(v) for v in json.loads(el.attributes).values()]
    requirements_text = "\n".join(requirements).lower()
    observed = "\n".join(gherkin_and_observed + sorted(titles) + sorted(urls)).lower()
    return {
        "any": observed + "\n" + requirements_text,
        "requirements": requirements_text,
        "titles": titles,
        "urls": urls,
    }


def _is_re_compile(node: ast.AST) -> bool:
    return (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
            and node.func.attr == "compile" and isinstance(node.func.value, ast.Name)
            and node.func.value.id == "re")


def _checked_values(tree: ast.Module) -> list[dict]:
    """Every string inside an assert or an expect(...).to_xxx(...) call:
    {"line", "value", "kind" ("to_have_title", "to_have_url", other method or "assert"), "regex"}"""
    values = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Assert):
            kind, sources = "assert", [node.test]
        elif (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
              and isinstance(node.func.value, ast.Call)
              and isinstance(node.func.value.func, ast.Name) and node.func.value.func.id == "expect"):
            # not_to_have_title is checked like to_have_title
            kind = node.func.attr.removeprefix("not_")
            sources = node.args + [k.value for k in node.keywords]  # the expected values
        else:
            continue
        for source in sources:
            regex = _is_re_compile(source)
            for sub in ast.walk(source):
                if isinstance(sub, ast.Constant) and isinstance(sub.value, str):
                    values.append({"line": sub.lineno, "value": sub.value, "kind": kind, "regex": regex})
    return values


def _literal_pieces(value: str) -> list[str]:
    """Regex characters split a value into the literal text it must contain."""
    return [p.strip() for p in re.split(r"[\\^$.*+?()\[\]{}|]+", value.lower()) if len(p.strip()) >= 2]


def _check_evidence(tree: ast.Module, gherkin_code: str, elements: list[Element], errors: list[str]) -> None:
    """A checked value nobody observed or confirmed is a guess, so the test
    would check the wrong thing.

    - Page titles and URLs must come from the inspection or a confirmed
      requirement. The Gherkin does not count here: the model writes the
      Gherkin too, and it tends to guess the title of the page a link opens.
    - A plain (non-regex) URL or title must match exactly, because
      to_have_url / to_have_title compare the whole text ("/" included).
    - Other values (text, input values, ...) may also come from the Gherkin.
    """
    ev = _evidence(gherkin_code, elements)
    for item in _checked_values(tree):
        line, value = item["line"], item["value"]
        if not value.strip():
            continue

        if item["kind"] in ("to_have_title", "to_have_url"):
            is_title = item["kind"] == "to_have_title"
            observed = ev["titles"] if is_title else ev["urls"]
            if item["regex"]:
                source = "\n".join(observed).lower() + "\n" + ev["requirements"]
                ok = all(p in source for p in _literal_pieces(value))
            else:
                ok = value in observed or value.lower() in ev["requirements"]
            if ok:
                continue
            if is_title:
                seen = ", ".join(repr(t) for t in sorted(ev["titles"])) or "none"
                errors.append(
                    f"Evidence: line {line} checks the page title {value!r}, but the inspection only saw "
                    f"the title {seen} and no confirmed requirement states it. The titles of other pages "
                    "are unknown: check the URL instead, or add the title to the requirements."
                )
            else:
                hint = ""
                for url in sorted(ev["urls"]):
                    if url.rstrip("/") == value.rstrip("/"):
                        hint = f" The browser reports it as {url!r}; the URL check compares the whole text."
                errors.append(
                    f"Evidence: line {line} checks the URL {value!r}, which is not the inspected page, "
                    f"not where an observed link goes, and not in a confirmed requirement.{hint}"
                )
            continue

        missing = [p for p in _literal_pieces(value) if p not in ev["any"]]
        if missing:
            errors.append(
                f"Evidence: line {line} checks {value!r}, which is not in the Gherkin, "
                "the confirmed requirements or the inspected page"
            )


# how similar a model pattern must be to a Gherkin step to be corrected (0..1)
ALIGN_MIN_SIMILARITY = 0.6


def align_step_patterns(gherkin_code: str, python_code: str) -> str:
    """Fix step patterns the model copied almost, but not exactly, from the Gherkin.

    Small models often change quotes ('Cart' -> "Cart") or a word
    ("redirected to" -> "see") in the decorator text, so the step no longer
    binds. For each definition that binds no step, this puts back the text of
    the most similar unbound Gherkin step of the same type. Only the decorator
    string changes; the function body stays as the model wrote it, and
    validate_code still checks the result.
    """
    try:
        feature = parse_feature(gherkin_code)
        tree = ast.parse(python_code)
    except (ParserError, SyntaxError):
        return python_code  # validate_code will report these
    if feature is None:
        return python_code

    definitions = _step_definitions(tree, [])
    steps = _gherkin_steps(feature)
    unused = [d for d in definitions if not any(_binds(d, s) for s in steps)]
    unbound = [s for s in steps if not any(_binds(d, s) for d in definitions)]

    # every (similarity, definition, step) pair of the same type, best first
    pairs = []
    for i, d in enumerate(unused):
        for j, s in enumerate(unbound):
            if d["type"] == s.step_type:
                ratio = difflib.SequenceMatcher(None, d["pattern"], s.name).ratio()
                pairs.append((ratio, i, j))
    pairs.sort(reverse=True)

    # each definition and each step is used at most once
    replacements = []  # (line number, start column, end column, new text)
    taken_defs, taken_steps = set(), set()
    for ratio, i, j in pairs:
        if ratio < ALIGN_MIN_SIMILARITY or i in taken_defs or j in taken_steps:
            continue
        taken_defs.add(i)
        taken_steps.add(j)
        for deco in unused[i]["function"].decorator_list:
            arg = deco.args[0] if isinstance(deco, ast.Call) and deco.args else None
            if (isinstance(arg, ast.Constant) and arg.value == unused[i]["pattern"]
                    and arg.lineno == arg.end_lineno):
                replacements.append((arg.lineno, arg.col_offset, arg.end_col_offset, repr(unbound[j].name)))

    # ast columns are UTF-8 byte offsets; replace from the end so offsets stay valid
    lines = python_code.splitlines(keepends=True)
    for lineno, start, end, text in sorted(replacements, reverse=True):
        raw = lines[lineno - 1].encode("utf-8")
        lines[lineno - 1] = (raw[:start] + text.encode("utf-8") + raw[end:]).decode("utf-8")
    return "".join(lines)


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
    _check_evidence(tree, gherkin_code, elements, errors)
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
        for step in _gherkin_steps(feature):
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
