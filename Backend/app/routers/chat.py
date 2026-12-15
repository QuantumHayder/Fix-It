from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.user import User
from app.routers.dependencies import get_current_user
from app.schemas.chat import AnswerRequest, AnswerResponse, ClarificationQuestion
from app.services import chat_service

router = APIRouter(tags=["clarification"])


@router.get("/snapshots/{snapshot_id}/questions", response_model=list[ClarificationQuestion])
def list_questions(
    snapshot_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """The assistant's questions for this inspection, oldest first, with the answers."""
    return chat_service.list_questions(db, current_user, snapshot_id)


@router.post("/questions/{question_id}/answer", response_model=AnswerResponse)
def answer_question(
    question_id: int,
    data: AnswerRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """An answer becomes a confirmed requirement; an empty answer skips the question."""
    return chat_service.answer_question(db, current_user, question_id, data.answer)
