import json
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import storage
from app.codegen.bundle import bundle_hash, hash_written_bundle, write_bundle
from app.codegen.validation import validate_code
from app.core.clock import utc_now_iso
from app.core.exceptions import AppError, ConflictError, NotFoundError
from app.db.session import SessionLocal
from app.integrations import runner_client
from app.models.snapshot import Snapshot
from app.models.test_case import TestCase
from app.models.test_result import TestResult
from app.models.test_run import TestRun
from app.models.user import User
from app.schemas.test_run import CreateRunRequest
from app.services import inspection_service, test_case_service, website_service

ACTIVE_STATUSES = ("queued", "running")
MAX_ERROR_LENGTH = 4000


# ---------- Gate 2: review and approve the exact bundle ----------

def _check_cases(db: Session, snapshot: Snapshot, case_ids: list[int]) -> tuple[list[TestCase], list[dict]]:
    """Returns (cases, report). A case can run only if it is the latest revision,
    approved, and its code passes every validation check."""
    by_id = {c.id: c for c in snapshot.test_cases}
    latest_ids = {c.id for c in test_case_service.current_cases(db, snapshot)}

    cases = []
    report = []
    for case_id in dict.fromkeys(case_ids):  # drop duplicates, keep order
        case = by_id.get(case_id)
        if case is None:
            raise NotFoundError(f"Test case {case_id} is not part of this inspection")

        problems = []
        if case_id not in latest_ids:
            problems.append("A newer version of this case exists")
        if test_case_service.case_status(case) != "approved":
            problems.append("The case is not approved")
        if not case.python_code:
            problems.append("The case has no code yet")
        else:
            validation = validate_code(
                case.gherkin_code, case.python_code, case.page_object_code or "", snapshot.elements
            )
            problems += validation["errors"]

        cases.append(case)
        report.append({
            "id": case.id,
            "logical_case_id": case.logical_case_id,
            "purpose": case.purpose,
            "version_no": case.version_no,
            "ok": not problems,
            "problems": problems,
        })
    return cases, report


def preview_run(db: Session, user: User, snapshot_id: int, case_ids: list[int]) -> dict:
    snapshot = inspection_service.get_snapshot(db, user, snapshot_id)
    cases, report = _check_cases(db, snapshot, case_ids)
    can_run = all(c["ok"] for c in report)
    return {
        "can_run": can_run,
        "bundle_hash": bundle_hash(cases) if can_run else None,
        "cases": report,
    }


def create_run(db: Session, user: User, snapshot_id: int, data: CreateRunRequest) -> TestRun:
    """Approve and freeze the bundle. The caller starts execute_run(run.id)
    in the background; the browser stays reserved until it finishes."""
    snapshot = inspection_service.get_snapshot(db, user, snapshot_id)
    cases, report = _check_cases(db, snapshot, data.case_ids)

    broken = [c["purpose"] for c in report if not c["ok"]]
    if broken:
        raise ConflictError(f"These cases can't run: {', '.join(broken)}")
    # the approval is for exactly the code the tester reviewed
    if bundle_hash(cases) != data.bundle_hash:
        raise ConflictError("The code changed after you reviewed it. Review the run again and approve the new version.")

    # block duplicate run requests (e.g. a double click)
    if db.scalar(select(TestRun.id).where(TestRun.status.in_(ACTIVE_STATUSES))):
        raise ConflictError("A test run is still in progress, wait until it finishes")
    runner_client.reserve_browser()  # 409 if an inspection is running

    try:
        now = utc_now_iso()
        run = TestRun(
            snapshot_id=snapshot.id,
            status="queued",
            approved_by=user.id,
            approved_at=now,
            created_at=now,
            code_bundle_path="",
            code_bundle_hash=data.bundle_hash,
            report=json.dumps({"error": None, "results": {}}),
        )
        db.add(run)
        db.flush()  # gives run.id

        run.code_bundle_path = f"runs/{run.id}/bundle"
        write_bundle(storage.ARTIFACTS_DIR / run.code_bundle_path, cases)
        for case in cases:
            db.add(TestResult(run_id=run.id, test_case_id=case.id, status="pending"))
        db.commit()
    except Exception:
        db.rollback()
        runner_client.release_browser()
        raise

    db.refresh(run)
    return run


# ---------- execution (background) ----------

def _summary_text(outcome: dict) -> str:
    if outcome["status"] == "passed":
        return f"All {len(outcome['steps'])} steps passed"
    if outcome["status"] == "skipped":
        return "The scenario was skipped"
    if outcome["failed_step"]:
        return f"Stopped at: {outcome['failed_step']}"
    return "The test did not finish"


def _run_one(db: Session, run: TestRun, result: TestResult, bundle_dir: Path, report: dict) -> None:
    case_id = result.test_case_id
    try:
        outcome, job_dir = runner_client.run_test(run.snapshot.page_url, bundle_dir / f"case_{case_id}")
    except AppError as e:
        # the runner itself failed (crash, timeout); still go on with the next case
        result.status = "error"
        result.error_message = e.message
        db.commit()
        return

    try:
        folder = f"runs/{run.id}/case_{case_id}"
        result.screenshot_path = storage.save_artifact(job_dir / "bundle" / "screenshot.png", f"{folder}/screenshot.png")
        result.trace_path = storage.save_artifact(job_dir / "bundle" / "trace.zip", f"{folder}/trace.zip")
    finally:
        runner_client.cleanup_job(job_dir)

    result.status = outcome["status"]
    result.duration_ms = outcome["duration_ms"]
    result.error_message = (outcome["error_message"] or "")[:MAX_ERROR_LENGTH] or None
    result.actual_result = _summary_text(outcome)

    # step details don't have their own columns, they go in the run report
    report["results"][str(result.id)] = {
        "steps": outcome["steps"],
        "failed_step": outcome["failed_step"],
        "log_tail": outcome["log_tail"],
    }
    run.report = json.dumps(report)
    db.commit()


def execute_run(run_id: int) -> None:
    """Runs after POST /runs has returned. One runner job per case, one at a
    time. Always releases the browser that create_run reserved."""
    db = SessionLocal()
    try:
        run = db.get(TestRun, run_id)
        run.status = "running"
        run.started_at = utc_now_iso()
        db.commit()

        report = json.loads(run.report)
        results = sorted(run.results, key=lambda r: r.id)
        bundle_dir = storage.ARTIFACTS_DIR / run.code_bundle_path

        # only ever run exactly the approved files
        if hash_written_bundle(bundle_dir, [r.test_case_id for r in results]) != run.code_bundle_hash:
            for r in results:
                r.status = "cancelled"
            report["error"] = "The frozen code on disk does not match the approved bundle; nothing was run."
            run.report = json.dumps(report)
            run.status = "error"
            return

        for result in results:
            result.status = "running"
            db.commit()  # the results page shows which case is running
            _run_one(db, run, result, bundle_dir, report)

        run.status = "completed"
    except Exception as e:
        db.rollback()
        run = db.get(TestRun, run_id)
        report = json.loads(run.report or "{}")
        report["error"] = f"The run stopped unexpectedly: {type(e).__name__}: {e}"
        run.report = json.dumps(report)
        run.status = "error"
        for r in run.results:
            if r.status in ("pending", "running"):
                r.status = "cancelled"
    finally:
        run.finished_at = utc_now_iso()
        db.commit()
        db.close()
        runner_client.release_browser()


def cleanup_interrupted_runs() -> None:
    """At server start: a run that was queued/running when the server stopped
    can never finish, so mark it as an error."""
    db = SessionLocal()
    try:
        for run in db.scalars(select(TestRun).where(TestRun.status.in_(ACTIVE_STATUSES))):
            report = json.loads(run.report or "{}")
            report["error"] = "The server stopped during this run."
            run.report = json.dumps(report)
            run.status = "error"
            run.finished_at = run.finished_at or utc_now_iso()
            for r in run.results:
                if r.status in ("pending", "running"):
                    r.status = "cancelled"
        db.commit()
    finally:
        db.close()


# ---------- reading runs ----------

def _counts(results: list[TestResult]) -> dict:
    statuses = [r.status for r in results]
    return {
        "passed": statuses.count("passed"),
        "failed": statuses.count("failed"),
        "error": statuses.count("error"),
        "skipped": statuses.count("skipped"),
        "waiting": statuses.count("pending") + statuses.count("running"),
        "cancelled": statuses.count("cancelled"),
    }


def pass_rate(passed: int, failed: int) -> float | None:
    """passed / (passed + failed) * 100. Errors and skips are shown separately."""
    if passed + failed == 0:
        return None
    return round(passed / (passed + failed) * 100, 1)


def _summary(run: TestRun) -> dict:
    counts = _counts(run.results)
    report = json.loads(run.report or "{}")
    return {
        "id": run.id,
        "snapshot_id": run.snapshot_id,
        "website_id": run.snapshot.website_id,
        "page_url": run.snapshot.page_url,
        "status": run.status,
        "approved_by": run.approver.username,
        "approved_at": run.approved_at,
        "created_at": run.created_at,
        "started_at": run.started_at,
        "finished_at": run.finished_at,
        "code_bundle_hash": run.code_bundle_hash,
        "error_message": report.get("error"),
        "counts": counts,
        "pass_rate": pass_rate(counts["passed"], counts["failed"]),
    }


def to_detail(run: TestRun) -> dict:
    report = json.loads(run.report or "{}").get("results", {})
    results = []
    for r in sorted(run.results, key=lambda r: r.id):
        details = report.get(str(r.id), {})
        results.append({
            "id": r.id,
            "test_case_id": r.test_case_id,
            "logical_case_id": r.test_case.logical_case_id,
            "purpose": r.test_case.purpose,
            "version_no": r.test_case.version_no,
            "status": r.status,
            "failed_step": details.get("failed_step"),
            "error_message": r.error_message,
            "actual_result": r.actual_result,
            "duration_ms": r.duration_ms,
            "has_screenshot": r.screenshot_path is not None,
            "has_trace": r.trace_path is not None,
            "steps": details.get("steps", []),
            "log_tail": details.get("log_tail", ""),
        })
    return {**_summary(run), "results": results}


def get_run(db: Session, user: User, run_id: int) -> dict:
    run = db.get(TestRun, run_id)
    if run is None or run.snapshot.website.user_id != user.id:
        raise NotFoundError("Test run not found")
    return to_detail(run)


def list_runs(db: Session, user: User, website_id: int) -> list[dict]:
    website = website_service.get_website(db, user, website_id)  # ownership check
    runs = db.scalars(
        select(TestRun)
        .join(Snapshot, TestRun.snapshot_id == Snapshot.id)
        .where(Snapshot.website_id == website.id)
        .order_by(TestRun.id.desc())
    )
    return [_summary(run) for run in runs]


def get_result_file(db: Session, user: User, result_id: int, kind: str) -> Path:
    """kind = "screenshot" or "trace"."""
    result = db.get(TestResult, result_id)
    if result is None or result.run.snapshot.website.user_id != user.id:
        raise NotFoundError("Test result not found")
    relative = result.screenshot_path if kind == "screenshot" else result.trace_path
    path = storage.get_artifact_file(relative) if relative else None
    if path is None:
        raise NotFoundError(f"This result has no {kind}")
    return path
