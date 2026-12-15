"""The runner only accepts a few fixed job types. Anything else is rejected.

A job is a small JSON file written by the backend, for example:
{
    "type": "inspect",
    "url": "http://localhost:5000/login",
    "headless": false,
    "timeout_ms": 30000
}
"""
from urllib.parse import urlparse

ALLOWED_JOB_TYPES = ("inspect", "run_test", "observe_links")

# a test run can take longer than an inspection.
# For observe_links, timeout_ms is the limit for each page.
MAX_TIMEOUT_MS = {"inspect": 120000, "run_test": 600000, "observe_links": 30000}

# observe_links: at most this many pages per job
MAX_LINK_TARGETS = 20


def validate_job(job: dict) -> None:
    """Raise ValueError if the job is not something the runner is allowed to do."""
    if job.get("type") not in ALLOWED_JOB_TYPES:
        raise ValueError(f"Unknown job type: {job.get('type')}")

    url = job.get("url")
    if not isinstance(url, str):
        raise ValueError("Job is missing the url")

    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Job url must be an http(s) URL")

    if job["type"] == "observe_links":
        _validate_targets(job.get("targets"), parsed.netloc.lower())

    timeout_ms = job.get("timeout_ms", 30000)
    max_ms = MAX_TIMEOUT_MS[job["type"]]
    if not isinstance(timeout_ms, int) or timeout_ms <= 0 or timeout_ms > max_ms:
        raise ValueError(f"timeout_ms must be between 1 and {max_ms}")


def _validate_targets(targets, allowed_host: str) -> None:
    """Every page to observe must be an http(s) URL on the website under test."""
    if not isinstance(targets, list) or not targets:
        raise ValueError("observe_links job needs a non-empty targets list")
    if len(targets) > MAX_LINK_TARGETS:
        raise ValueError(f"observe_links job may have at most {MAX_LINK_TARGETS} targets")
    for target in targets:
        url = target.get("url") if isinstance(target, dict) else None
        parsed = urlparse(url) if isinstance(url, str) else None
        if parsed is None or parsed.scheme not in ("http", "https"):
            raise ValueError("Every target needs an http(s) url")
        if parsed.netloc.lower() != allowed_host:
            raise ValueError(f"Target {url} is not on the website under test")
