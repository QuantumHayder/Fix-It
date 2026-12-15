"""Ad and tracker hosts the runner never loads.

A full-screen ad (e.g. Google's "#google_vignette") can take over a page and
change what the browser observes, so link observation blocks these hosts.
The test-run environment (Backend/app/codegen/bundle.py, ENVIRONMENT_CODE)
has its own copy of this list, because each test bundle must be self-contained:
keep the two lists the same.
"""
from urllib.parse import urlparse

BLOCKED_HOSTS = (
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "googletagservices.com",
    "googletagmanager.com",
    "google-analytics.com",
    "adservice.google.com",
    "fundingchoicesmessages.google.com",
    "adnxs.com",
    "amazon-adsystem.com",
)


def is_blocked(url: str) -> bool:
    host = urlparse(url).netloc.lower().split(":")[0]
    return any(host == h or host.endswith("." + h) for h in BLOCKED_HOSTS)
