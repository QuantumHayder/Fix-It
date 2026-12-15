"""Link observation: open the page each link points to and record what is there.

The model can't know what is on the page behind a link (its title, its URL
after redirects), so it used to guess. This job looks instead, and the tester
confirms the facts as requirements.

Each target is opened directly with goto(url), not by clicking the link: the
backend has no safe way to turn a stored locator into a click here, and the
link's href is exactly where a click goes for plain links. Links that run
JavaScript instead of following their href are not covered.
"""
from urllib.parse import urlparse

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
from playwright.sync_api import sync_playwright

from runner_app.blocked_hosts import is_blocked

# first visible h1: the page's main heading. Only h1: an h2 is often a
# sidebar or footer title (e.g. "Category"), which would be a misleading fact.
# textContent, not innerText: innerText applies CSS such as text-transform: uppercase.
MAIN_HEADING_JS = r"""
() => {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 150);
  for (const el of document.querySelectorAll('h1')) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && clean(el.textContent)) return clean(el.textContent);
  }
  return null;
}
"""


def _one_line(text: str | None) -> str | None:
    """Page text goes into requirements later: one short line, nothing more."""
    if not text:
        return None
    return " ".join(text.split())[:150] or None


def observe_links(url: str, targets: list[dict], headless: bool = False, timeout_ms: int = 15000) -> dict:
    """targets = [{"url": "https://site/cart"}, ...] (same host as url, checked by validate_job).
    Returns {"destinations": [{"url", "final_url", "page_title", "heading", "error"}]}."""
    allowed_host = urlparse(url).netloc.lower()
    destinations = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=headless)
        try:
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            page.set_default_timeout(5000)

            # Safety: same rule as the inspection (only the website under test),
            # plus no ads, so an ad can't replace the page we want to see.
            def route_filter(route):
                request = route.request
                try:
                    is_page_navigation = (
                        request.is_navigation_request() and request.frame == page.main_frame
                    )
                except Exception:
                    is_page_navigation = False
                if is_blocked(request.url):
                    route.abort()
                elif is_page_navigation and urlparse(request.url).netloc.lower() != allowed_host:
                    route.abort()
                else:
                    route.continue_()

            page.route("**/*", route_filter)

            for target in targets:
                item = {"url": target["url"], "final_url": None, "page_title": None,
                        "heading": None, "error": None}
                try:
                    page.goto(target["url"], wait_until="load", timeout=timeout_ms)
                    try:
                        page.wait_for_load_state("networkidle", timeout=3000)
                    except PlaywrightTimeoutError:
                        pass  # some pages never go idle, that's ok
                    item["final_url"] = page.url
                    item["page_title"] = _one_line(page.title())
                    item["heading"] = _one_line(page.evaluate(MAIN_HEADING_JS))
                except Exception as e:
                    # one broken link must not stop the others
                    item["error"] = f"{type(e).__name__}: {str(e).splitlines()[0][:200]}"
                destinations.append(item)

            return {"destinations": destinations}
        finally:
            browser.close()
