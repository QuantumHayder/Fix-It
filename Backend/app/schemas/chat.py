from typing import Literal

from pydantic import BaseModel, Field, field_validator

# open = waiting for the tester, answered = the answer became a requirement,
# skipped = the tester said it does not matter for these tests
QuestionStatus = Literal["open", "answered", "skipped"]


class AnswerRequest(BaseModel):
    # empty or missing = skip the question
    answer: str | None = Field(default=None, max_length=2000)

    @field_validator("answer")
    @classmethod
    def strip_answer(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None  # skip
        return v.strip()


class AddRequirementRequest(BaseModel):
    text: str = Field(min_length=3, max_length=2000)

    @field_validator("text")
    @classmethod
    def strip_text(cls, v: str) -> str:
        return v.strip()


class Requirement(BaseModel):
    id: str  # "R1", "R2", ...
    text: str


class ClarificationQuestion(BaseModel):
    id: int  # the ChatMessage id of the question
    question: str
    asked_at: str
    llm_call_id: int | None  # the model call that asked it
    status: QuestionStatus
    answer: str | None
    answered_at: str | None


class AnswerResponse(BaseModel):
    question: ClarificationQuestion
    requirement: Requirement | None  # the new requirement; None when skipped
