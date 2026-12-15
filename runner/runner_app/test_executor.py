"""Runs one test case bundle with behave and turns the outcome into a result.

The bundle's fixed environment.py writes fixit_result.json with every step's
status and error, so we don't have to parse behave's console output.
"""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

LOG_TAIL_LINES = 40

# The only variables the test process gets: what Python, Playwright and the
# browser need to start (Windows system folders, temp and user folders, the
# display on Linux). Everything else, secrets included, is left out.
KEPT_ENV_VARS = (
    "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR", "USERPROFILE", "HOME",
    "LOCALAPPDATA", "APPDATA", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS",
    "PLAYWRIGHT_BROWSERS_PATH", "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR",
)


def _minimal_env(headless: bool) -> dict:
    """Environment for the generated test code: no secrets, and a PATH that only
    holds Python's own folder, so other programs can't be started by name."""
    env = {name: os.environ[name] for name in KEPT_ENV_VARS if name in os.environ}
    env["PATH"] = str(Path(sys.executable).parent)
    env["FIXIT_HEADLESS"] = "1" if headless else "0"
    env["PYTHONUTF8"] = "1"
    return env


def _tail(text: str) -> str:
    return "\n".join(text.strip().splitlines()[-LOG_TAIL_LINES:])


def _error(message: str, duration_ms: int, log: str = "") -> dict:
    return {
        "status": "error",
        "duration_ms": duration_ms,
        "steps": [],
        "failed_step": None,
        "error_message": message,
        "log_tail": _tail(log),
    }


def run_test(bundle_dir: Path, headless: bool, timeout_seconds: int) -> dict:
    env = _minimal_env(headless)
    start = time.perf_counter()
    try:
        process = subprocess.run(
            [sys.executable, "-m", "behave", "--no-capture", "--no-color", "--format", "plain", "features"],
            cwd=bundle_dir,
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout_seconds,
        )
    except subprocess.TimeoutExpired:
        return _error(f"The test took longer than {timeout_seconds} s and was stopped",
                      timeout_seconds * 1000)
    duration_ms = int((time.perf_counter() - start) * 1000)
    log = (process.stdout or "") + "\n" + (process.stderr or "")

    result_file = bundle_dir / "fixit_result.json"
    if not result_file.exists():
        # behave crashed before the scenario ended (e.g. the browser didn't start)
        return _error("The test did not finish. See the log for details.", duration_ms, log)

    data = json.loads(result_file.read_text(encoding="utf-8"))
    steps = data["steps"]
    statuses = [s["status"] for s in steps]
    broken = next((s for s in steps if s["status"] in ("failed", "error")), None)

    # failed = a check (assert/expect) did not hold; error = something else
    # went wrong (e.g. an element to click was not found). Same as behave.
    if "error" in statuses or "undefined" in statuses:
        status = "error"
    elif "failed" in statuses:
        status = "failed"
    elif steps and data["scenario_status"] == "passed":
        status = "passed"
    elif data["scenario_status"] in ("skipped", "untested"):
        status = "skipped"
    else:
        # e.g. a hook error: the scenario failed but no step did
        return _error(f"The scenario ended as '{data['scenario_status']}'. See the log for details.",
                      duration_ms, log)

    return {
        "status": status,
        "duration_ms": duration_ms,
        "steps": steps,
        "failed_step": f"{broken['keyword']} {broken['name']}" if broken else None,
        "error_message": broken["error"] if broken else None,
        "log_tail": _tail(log) if status != "passed" else "",
    }
