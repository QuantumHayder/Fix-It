import json
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.llm import LLMCallResponse

# proposed = waiting for the tester, approved = Gate 1 passed, declined = rejected
CaseStatus = Literal["proposed", "approved", "declined"]


# ---------- requests ----------

class GenerateCasesRequest(BaseModel):
    # empty = use the default model from the settings
    model: str | None = Field(default=None, max_length=200)


# ---------- responses ----------

class TestCaseResponse(BaseModel):
    """Latest revision of one test case."""
    __test__ = False  # stop pytest from collecting this class
    model_config = ConfigDict(from_attributes=True)

    id: int
    snapshot_id: int
    logical_case_id: str
    version_no: int
    purpose: str
    steps: list[str]
    expected_result: str
    gherkin_code: str
    element_ids: list[int]
    status: CaseStatus
    approved_at: str | None
    declined_at: str | None
    created_at: str

    @field_validator("steps", mode="before")
    @classmethod
    def parse_steps(cls, v):
        # stored as JSON TEXT
        return json.loads(v) if isinstance(v, str) else v


class GenerateCasesResponse(BaseModel):
    cases: list[TestCaseResponse]  # only the new proposals
    questions: list[str]  # things the model needs the tester to confirm
    # problems we found in the answer, e.g. an unknown element or broken Gherkin
    warnings: list[str]
    call: LLMCallResponse
