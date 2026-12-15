"""Builds the Page Object class from the observed elements.

The page object is NOT written by the model. Every locator is copied from the
inspection, where the runner checked that it finds exactly that one element.
The model only writes the step definitions, and they must use this class.
"""
import json
import re
from urllib.parse import urljoin

from app.models.element import Element

CLASS_NAME = "TargetPage"
# names the class already uses for itself
RESERVED_NAMES = {"open", "page", "url"}
MAX_NAME_LENGTH = 40


def recommended_locator(el: Element) -> str | None:
    """The runner's chosen locator, e.g. 'page.get_by_role("button", name="Log in", exact=True)'."""
    for candidate in json.loads(el.locator_candidates):
        if candidate["recommended"]:
            return candidate["code"]
    return None


def link_target(el: Element) -> str | None:
    """Full URL a link points to, from its observed href, e.g.
    "/view_cart" on https://site.com/ -> "https://site.com/view_cart".
    None for elements without a real href."""
    href = (json.loads(el.attributes).get("href") or "").strip()
    if not href or href.startswith(("#", "javascript:", "mailto:", "tel:")):
        return None
    page_url = json.loads(el.page_context).get("page_url") or ""
    return urljoin(page_url, href)


def describe(el: Element) -> str:
    """Short text like: button "Log in" (element #12)."""
    context = json.loads(el.page_context)
    name = el.name or context.get("label") or context.get("text") or el.html_id or ""
    return f'{el.role or el.tag_name} {json.dumps(name)} (element #{el.id})'


def _member_name(el: Element, used: set[str]) -> str:
    """A readable Python name, e.g. "Log in" + button -> log_in_button."""
    context = json.loads(el.page_context)
    attributes = json.loads(el.attributes)
    text = (
        el.name or context.get("label") or context.get("text")
        or attributes.get("placeholder") or el.html_id or ""
    )
    # keep whole words only, up to the length limit
    name = ""
    for word in re.findall(r"[a-z0-9]+", text.lower()):
        longer = f"{name}_{word}" if name else word
        if len(longer) > MAX_NAME_LENGTH:
            break
        name = longer

    kind = "_".join(re.findall(r"[a-z0-9]+", (el.role or el.tag_name).lower()))
    if kind and not name.endswith(kind):
        name = f"{name}_{kind}" if name else kind
    if not name or name[0].isdigit():
        name = "element_" + name
    if name in RESERVED_NAMES:
        name += "_element"

    # two elements with the same name -> log_in_button, log_in_button_2
    unique, n = name, 2
    while unique in used:
        unique = f"{name}_{n}"
        n += 1
    used.add(unique)
    return unique


def build_page_object(page_url: str, elements: list[Element],
                      names: dict[int, str] | None = None) -> tuple[str, list[dict], list[Element]]:
    """Returns (python code, members, skipped elements).

    members = [{"name": "log_in_button", "element_id": 12, "description": ..., "locator": ...}]
    Elements without a unique locator are skipped: a test can't target them reliably.
    names = {element id: member name} keeps existing names; maintenance uses it so
    a repaired page object still has the names the step code calls.
    """
    members = []
    skipped = []
    used = set()
    for el in elements:
        locator = recommended_locator(el)
        if locator is None:
            skipped.append(el)
            continue
        if names and el.id in names:
            name = names[el.id]
            used.add(name)
        else:
            name = _member_name(el, used)
        members.append({
            "name": name,
            "element_id": el.id,
            "description": describe(el),
            "link_target": link_target(el),  # for links: where they go (for URL checks)
            "locator": locator,
        })

    lines = [
        '"""Page object built from the inspection. Every locator was checked on the real page."""',
        "from playwright.sync_api import Page",
        "",
        "",
        f"class {CLASS_NAME}:",
        f"    URL = {json.dumps(page_url)}",
        "",
        "    def __init__(self, page: Page):",
        "        self.page = page",
        "",
        "    def open(self):",
        "        self.page.goto(self.URL)",
    ]
    for m in members:
        lines += [
            "",
            "    @property",
            f"    def {m['name']}(self):",
            # json.dumps escapes newlines, so page text can't break out of the comment
            f"        # {m['description']}",
            f"        return self.{m['locator']}",
        ]

    return "\n".join(lines) + "\n", members, skipped
