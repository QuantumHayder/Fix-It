from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.user import User
from app.routers.dependencies import get_current_user
from app.schemas.test_case import (
    GenerateCasesRequest,
    GenerateCasesResponse,
    GenerateCodeRequest,
    GenerateCodeResponse,
    EditCaseRequest,
    TestCaseResponse,
    TestCaseVersion,
    UpdateCodeRequest,
    VersionDiffResponse,
)
from app.services import code_service, test_case_service

router = APIRouter(tags=["test cases"])


@router.get("/snapshots/{snapshot_id}/test-cases", response_model=list[TestCaseResponse])
def list_test_cases(
    snapshot_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return test_case_service.list_cases(db, current_user, snapshot_id)


@router.post(
    "/snapshots/{snapshot_id}/test-cases/generate",
    response_model=GenerateCasesResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_test_cases(
    snapshot_id: int,
    data: GenerateCasesRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Runs the local model, so this request can take a while
    return test_case_service.generate_cases(db, current_user, snapshot_id, data.model)


@router.post("/test-cases/{case_id}/approve", response_model=TestCaseResponse)
def approve_test_case(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return test_case_service.approve_case(db, current_user, case_id)


@router.post("/test-cases/{case_id}/decline", response_model=TestCaseResponse)
def decline_test_case(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return test_case_service.decline_case(db, current_user, case_id)


@router.post("/test-cases/{case_id}/generate-code", response_model=GenerateCodeResponse)
def generate_code(
    case_id: int,
    data: GenerateCodeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Runs the local model (up to two calls), so this request can take a while
    return code_service.generate_code(db, current_user, case_id, data.model)


@router.put("/test-cases/{case_id}/code", response_model=TestCaseResponse)
def update_code(
    case_id: int,
    data: UpdateCodeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return code_service.update_code(db, current_user, case_id, data)


# ---------- versions ----------

@router.get("/test-cases/{case_id}/versions", response_model=list[TestCaseVersion])
def list_versions(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Every revision of this case, newest first. Any revision id works."""
    return test_case_service.list_versions(db, current_user, case_id)


@router.get("/test-cases/{case_id}/diff", response_model=VersionDiffResponse)
def diff_versions(
    case_id: int,
    against: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Text diff from revision `against` (older side) to revision `case_id`."""
    return test_case_service.diff_versions(db, current_user, against, case_id)


@router.post("/test-cases/{case_id}/restore", response_model=TestCaseResponse)
def restore_version(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Copy this older revision into a new latest revision."""
    return test_case_service.restore_version(db, current_user, case_id)



@router.put("/test-cases/{case_id}", response_model=TestCaseResponse)
def edit_test_case(
    case_id: int,
    data: EditCaseRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Save the tester's changes as a new revision; it needs approval again."""
    return test_case_service.edit_case(db, current_user, case_id, data)
