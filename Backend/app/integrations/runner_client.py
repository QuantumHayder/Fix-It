"""Talks to the runner. The runner is a separate Python process, so a crash or
a bad page never takes down the backend.

Flow: write job.json -> start `python -m runner_app.main job.json` -> wait ->
read result.json. Each job gets its own folder in runner/jobs/.
"""
import json
import os
import shutil
import subprocess
import sys
import threading
import uuid
from pathlib import Path

from app.core.config import settings
from app.core.exceptions import ConflictError, RunnerError

# Project/runner (Backend/app/integrations/runner_client.py -> up 3 folders)
RUNNER_DIR = Path(__file__).resolve().parents[3] / "runner"
JOBS_DIR = RUNNER_DIR / "jobs" # runner/jobs

# The design allows only one browser job at a time
_browser_lock = threading.Lock()


def reserve_browser() -> None:
    """Take the browser for a whole test run. Call release_browser() when done."""
    if not _browser_lock.acquire(blocking=False): # tries to take the lock without waiting 
        raise ConflictError("Another browser job is already running, try again when it finishes")


def release_browser() -> None: # release the lock
    _browser_lock.release()


def _runner_env() -> dict:
    """Environment for the runner process, without the backend's secrets."""
    env = dict(os.environ)
    for secret in ("JWT_SECRET", "SQLALCHEMY_DATABASE_URL"):
        env.pop(secret, None)
    return env


def _new_job_dir() -> Path:
    job_dir = JOBS_DIR / uuid.uuid4().hex
    job_dir.mkdir(parents=True)
    return job_dir


def _run_job(job_dir: Path, job: dict, timeout_seconds: int, what: str) -> dict:
    """Start the runner on job_dir/job.json and return its result.json.
    Cleans the job folder and raises RunnerError if the runner itself failed."""
    job_file = job_dir / "job.json"
    job_file.write_text(json.dumps(job), encoding="utf-8")

    # settings.RUNNER_PYTHON = for ex, the runner's own virtual environment with Playwright installed.
    # else return Python of venv
    python = settings.RUNNER_PYTHON or sys.executable
    try:
        process = subprocess.run(
            [python, "-m", "runner_app.main", str(job_file)],
            cwd=RUNNER_DIR, # so runner_app can be imported
            env=_runner_env(), #  so no secrets are passed
            capture_output=True, # so stdout and stderr are kept as strings for error messages
            text=True,
            timeout=timeout_seconds, # so a hung runner is killed
        )
    except subprocess.TimeoutExpired:
        cleanup_job(job_dir)
        raise RunnerError(f"{what} took too long and was stopped")

    result_file = job_dir / "result.json"
    if not result_file.exists():
        # the runner crashed before writing a result (e.g. playwright not installed)
        cleanup_job(job_dir)
        details = (process.stderr or "").strip().splitlines()[-1:] or ["no output"]
        raise RunnerError(f"Runner failed: {details[0]}")

    result = json.loads(result_file.read_text(encoding="utf-8"))
    if not result.get("ok"):
        cleanup_job(job_dir)
        raise RunnerError(f"{what} failed: {result.get('error')}")
    return result


def run_inspection(url: str) -> tuple[dict, Path]:
    """Inspect a page. Returns (result dict, job folder).

    The caller must call cleanup_job(job_dir) after copying what it needs
    (the screenshot) out of the job folder.
    """
    reserve_browser()
    try:
        job_dir = _new_job_dir()
        job = {
            "type": "inspect",
            "url": url,
            "headless": settings.RUNNER_HEADLESS, # Headless means the browser runs without opening a window.
            "timeout_ms": 30000,
        }
        result = _run_job(job_dir, job, settings.INSPECTION_TIMEOUT_SECONDS, "Inspection")
        return result, job_dir
    finally:
        release_browser()


def run_link_observation(page_url: str, target_urls: list[str]) -> dict:
    """Open each target URL (same website) and return what the browser found:
    {"destinations": [{"url", "final_url", "page_title", "heading", "error"}]}."""
    reserve_browser()
    try:
        job_dir = _new_job_dir()
        job = {
            "type": "observe_links",
            "url": page_url,
            "targets": [{"url": u} for u in target_urls],
            "headless": settings.RUNNER_HEADLESS,
            "timeout_ms": 15000,  # per page
        }
        # browser start-up, plus up to ~20 s for each page
        timeout = settings.INSPECTION_TIMEOUT_SECONDS + 20 * len(target_urls)
        try:
            return _run_job(job_dir, job, timeout, "Link observation")
        finally:
            cleanup_job(job_dir)  # nothing to copy out of this job
    finally:
        release_browser()


def run_test(url: str, case_bundle_dir: Path) -> tuple[dict, Path]:
    """Run one frozen test case bundle. The caller must hold the browser
    (reserve_browser) and call cleanup_job(job_dir) after copying the evidence.

    The bundle is copied into the job folder, so the frozen original is never
    touched by the test (screenshots and traces are written to the copy).
    
    frozen test case bundle: A test case bundle is a folder of files that holds everything the runner needs to run one test case: the generated test code, including the page objects (the POM files). It's built in bundle.py.
    Frozen means the bundle is locked when the tester approves it, at "Gate 2" in run_service.py
    """
    job_dir = _new_job_dir()
    shutil.copytree(case_bundle_dir, job_dir / "bundle") # It copies the whole frozen bundle folder, with all its files and subfolders, into a new folder named bundle inside the job folder
    job = {
        "type": "run_test",
        "url": url,
        "headless": settings.RUNNER_HEADLESS,
        "timeout_ms": settings.TEST_TIMEOUT_SECONDS * 1000,
    }
    # a little extra time so the runner can report its own timeout first
    result = _run_job(job_dir, job, settings.TEST_TIMEOUT_SECONDS + 30, "The test run")
    return result, job_dir


def cleanup_job(job_dir: Path) -> None:
    shutil.rmtree(job_dir, ignore_errors=True) # This deletes the job folder. ignore_errors=True means it never fails, even if the folder is already gone, so it's safe to call more than once.
