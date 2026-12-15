"""Clarification: questions the assistant asks the tester, and the answers.

Questions and answers are ChatMessage rows of the snapshot:
  - question = role "assistant", llm_call_id = the model call that asked it
  - answer   = role "user", reply_to_id = the question

An answer becomes a confirmed requirement, so the next model calls (cases,
code) and the evidence check can use it. While a question is open, test
cases of the snapshot can't be approved: the brief asks the assistant to get
the expected behaviour confirmed instead of guessing it.
"""
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import utc_now_iso
from app.core.exceptions import ConflictError, NotFoundError
from app.models.chat_message import ChatMessage
from app.models.llm_call import LLMCall
from app.models.snapshot import Snapshot
from app.models.user import User
from app.services import inspection_service

# stored as the answer when the tester skips a question
SKIPPED = "(skipped by the tester)"


def _next_sequence_no(db: Session, snapshot_id: int) -> int:
    last = db.scalar(select(func.max(ChatMessage.sequence_no)).where(ChatMessage.snapshot_id == snapshot_id))
    return (last or 0) + 1


def _messages(db: Session, snapshot_id: int) -> list[ChatMessage]:
    return list(db.scalars(
        select(ChatMessage).where(ChatMessage.snapshot_id == snapshot_id).order_by(ChatMessage.sequence_no)
    ))


def save_questions(db: Session, snapshot: Snapshot, questions: list[str], call: LLMCall) -> None:
    """Store the model's questions. A question that is still open is not asked twice.
    Does not commit; the caller does."""
    messages = _messages(db, snapshot.id)
    answered_ids = {m.reply_to_id for m in messages if m.reply_to_id}
    open_texts = {m.content for m in messages
                  if m.role == "assistant" and m.id not in answered_ids}

    seq = _next_sequence_no(db, snapshot.id)
    for question in questions:
        text = " ".join(question.split())[:1000]
        if not text or text in open_texts:
            continue
        db.add(ChatMessage(
            snapshot_id=snapshot.id,
            sequence_no=seq,
            role="assistant",
            content=text,
            llm_call_id=call.id,
            created_at=utc_now_iso(),
        ))
        open_texts.add(text)
        seq += 1
    # write the rows now, so the next sequence number and the open-question
    # count see them even before the caller commits
    db.flush()


def _to_question(question: ChatMessage, answer: ChatMessage | None) -> dict:
    if answer is None:
        status = "open"
    elif answer.content == SKIPPED:
        status = "skipped"
    else:
        status = "answered"
    return {
        "id": question.id,
        "question": question.content,
        "asked_at": question.created_at,
        "llm_call_id": question.llm_call_id,
        "status": status,
        "answer": answer.content if answer is not None and status == "answered" else None,
        "answered_at": answer.created_at if answer is not None else None,
    }


def questions_of(db: Session, snapshot_id: int) -> list[dict]:
    messages = _messages(db, snapshot_id)
    answers = {m.reply_to_id: m for m in messages if m.role == "user" and m.reply_to_id}
    return [_to_question(m, answers.get(m.id)) for m in messages if m.role == "assistant"]


def open_question_count(db: Session, snapshot_id: int) -> int:
    return sum(1 for q in questions_of(db, snapshot_id) if q["status"] == "open")


def list_questions(db: Session, user: User, snapshot_id: int) -> list[dict]:
    inspection_service.get_snapshot(db, user, snapshot_id)  # ownership check
    return questions_of(db, snapshot_id)


def answer_question(db: Session, user: User, question_id: int, answer: str | None) -> dict:
    """answer=None skips the question. A real answer is added to the requirements."""
    question = db.get(ChatMessage, question_id)
    if (question is None or question.role != "assistant"
            or question.snapshot.website.user_id != user.id):
        raise NotFoundError("Question not found")
    already = db.scalar(select(ChatMessage).where(ChatMessage.reply_to_id == question.id))
    if already is not None:
        raise ConflictError("This question was already answered")

    snapshot = question.snapshot
    requirement = None
    if answer is not None:
        # the question gives the answer its meaning, e.g. "What should the status say?" -> "Message sent"
        requirement = inspection_service.add_requirement(
            db, snapshot, f"{question.content} Answer: {answer}"
        )

    reply = ChatMessage(
        snapshot_id=snapshot.id,
        sequence_no=_next_sequence_no(db, snapshot.id),
        role="user",
        content=answer if answer is not None else SKIPPED,
        reply_to_id=question.id,
        created_at=utc_now_iso(),
    )
    db.add(reply)
    db.commit()
    return {"question": _to_question(question, reply), "requirement": requirement}
