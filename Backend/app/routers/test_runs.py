from fastapi import APIRouter, BackgroundTasks, Depends, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.user import User
from app.routers.dependencies import get_current_user
from app.schemas.test_run import (
    CreateRunRequest,
    RunPreviewRequest,
    RunPreviewResponse,
    TestRunDetail,
    TestRunSummary,
)
from app.services import run_service

router = APIRouter(tags=["test runs"])


@router.post("/snapshots/{snapshot_id}/runs/preview", response_model=RunPreviewResponse)
def preview_run(
    snapshot_id: int,
    data: RunPreviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # what would run, and the hash the tester approves
    return run_service.preview_run(db, current_user, snapshot_id, data.case_ids)


@router.post(
    "/snapshots/{snapshot_id}/runs",
    response_model=TestRunDetail,
    status_code=status.HTTP_201_CREATED,
)
def create_run(
    snapshot_id: int,
    data: CreateRunRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Gate 2: approve + freeze now, run in the background; the page polls GET /runs/{id}
    run = run_service.create_run(db, current_user, snapshot_id, data)
    background_tasks.add_task(run_service.execute_run, run.id)
    return run_service.to_detail(run)


@router.get("/runs/{run_id}", response_model=TestRunDetail)
def get_run(
    run_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return run_service.get_run(db, current_user, run_id)


@router.get("/websites/{website_id}/runs", response_model=list[TestRunSummary])
def list_runs(
    website_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return run_service.list_runs(db, current_user, website_id)


@router.get("/results/{result_id}/screenshot")
def get_result_screenshot(
    result_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    path = run_service.get_result_file(db, current_user, result_id, "screenshot")
    return FileResponse(path, media_type="image/png")


@router.get("/results/{result_id}/trace")
def get_result_trace(
    result_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # open with: playwright show-trace trace.zip (or drop it on trace.playwright.dev)
    path = run_service.get_result_file(db, current_user, result_id, "trace")
    return FileResponse(path, media_type="application/zip", filename=f"trace-result-{result_id}.zip")
