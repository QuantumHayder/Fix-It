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
JOBS_DIR = RUNNER_DIR / "jobs"

# The design allows only one browser job at a time
_browser_lock = threading.Lock()


def reserve_browser() -> None:
    """Take the browser for a whole test run. Call release_browser() when done."""
    if not _browser_lock.acquire(blocking=False):
        raise ConflictError("Another browser job is already running, try again when it finishes")


def release_browser() -> None:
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

    python = settings.RUNNER_PYTHON or sys.executable
    try:
        process = subprocess.run(
            [python, "-m", "runner_app.main", str(job_file)],
            cwd=RUNNER_DIR,
            env=_runner_env(),
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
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
            "headless": settings.RUNNER_HEADLESS,
            "timeout_ms": 30000,
        }
        result = _run_job(job_dir, job, settings.INSPECTION_TIMEOUT_SECONDS, "Inspection")
        return result, job_dir
    finally:
        release_browser()


def run_test(url: str, case_bundle_dir: Path) -> tuple[dict, Path]:
    """Run one frozen test case bundle. The caller must hold the browser
    (reserve_browser) and call cleanup_job(job_dir) after copying the evidence.

    The bundle is copied into the job folder, so the frozen original is never
    touched by the test (screenshots and traces are written to the copy).
    """
    job_dir = _new_job_dir()
    shutil.copytree(case_bundle_dir, job_dir / "bundle")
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
    shutil.rmtree(job_dir, ignore_errors=True)
