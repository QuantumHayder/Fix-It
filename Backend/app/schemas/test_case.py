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


class GenerateCodeRequest(BaseModel):
    model: str | None = Field(default=None, max_length=200)


class UpdateCodeRequest(BaseModel):
    """Manual edits from the code review screen. The page object is not editable:
    its locators come from the inspection."""
    gherkin_code: str = Field(min_length=1, max_length=20000)
    python_code: str = Field(min_length=1, max_length=50000)


class EditCaseRequest(BaseModel):
    """The tester's own changes to what a case tests. Saved as a new revision
    that needs approval again (Gate 1)."""
    purpose: str = Field(min_length=3, max_length=300)
    steps: list[str] = Field(min_length=1, max_length=30)
    expected_result: str = Field(min_length=3, max_length=2000)
    gherkin_code: str = Field(min_length=1, max_length=20000)

    @field_validator("purpose", "expected_result", "gherkin_code")
    @classmethod
    def strip_text(cls, v: str) -> str:
        return v.strip()

    @field_validator("steps")
    @classmethod
    def clean_steps(cls, v: list[str]) -> list[str]:
        steps = [s.strip() for s in v if s.strip()]
        if not steps:
            raise ValueError("Add at least one step")
        if any(len(s) > 500 for s in steps):
            raise ValueError("A step can be at most 500 characters")
        return steps


# ---------- responses ----------

class CodeValidation(BaseModel):
    ok: bool
    errors: list[str]  # must be fixed before the code can run
    warnings: list[str]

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
    python_code: str  # behave step definitions, "" before code generation
    page_object_code: str | None
    validation: CodeValidation | None  # None until code exists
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


class GenerateCodeResponse(BaseModel):
    case: TestCaseResponse  # the revision that holds the new code
    # page elements left out of the page object (no unique locator)
    skipped_elements: list[str]
    # first try, plus a fix-up call if the first answer failed validation
    calls: list[LLMCallResponse]


# ---------- versions ----------

class TestCaseVersion(BaseModel):
    """One revision in a case's history (short form, without the code)."""
    __test__ = False
    id: int
    version_no: int
    previous_version_id: int | None
    purpose: str
    status: CaseStatus
    has_code: bool
    is_latest: bool
    created_at: str


class FieldDiff(BaseModel):
    field: str  # e.g. "Gherkin" or "Step definitions"
    diff: str  # unified diff text, lines start with " ", "+" or "-"


class VersionDiffResponse(BaseModel):
    from_id: int
    from_version: int
    to_id: int
    to_version: int
    changes: list[FieldDiff]  # only the fields that differ
