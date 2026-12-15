from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.user import User
from app.routers.dependencies import get_current_user
from app.schemas.maintenance import MaintenanceResponse, RepairPreview, RepairRequest, RepairResult
from app.services import maintenance_service

router = APIRouter(tags=["maintenance"])


@router.get("/snapshots/{snapshot_id}/maintenance", response_model=MaintenanceResponse)
def get_maintenance(
    snapshot_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Compare this rescan with the inspection before it and propose locator repairs."""
    return maintenance_service.get_maintenance(db, current_user, snapshot_id)


@router.post("/snapshots/{snapshot_id}/repairs/preview", response_model=RepairPreview)
def preview_repair(
    snapshot_id: int,
    data: RepairRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """The exact page object diff a repair would make, with the tester's choices. Changes nothing."""
    return maintenance_service.preview_repair(db, current_user, snapshot_id, data.case_id, data.choices)


@router.post("/snapshots/{snapshot_id}/repairs/apply", response_model=RepairResult)
def apply_repair(
    snapshot_id: int,
    data: RepairRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Gate 3: apply the approved locator repair as a new revision on this inspection."""
    return maintenance_service.apply_repair(db, current_user, snapshot_id, data.case_id, data.choices)
