from typing import Literal

from pydantic import BaseModel, Field

RunStatus = Literal["queued", "running", "completed", "error", "cancelled"]
ResultStatus = Literal["pending", "running", "passed", "failed", "skipped", "error", "cancelled"]


# ---------- requests ----------

class RunPreviewRequest(BaseModel):
    # exact revision ids, from the test case list
    case_ids: list[int] = Field(min_length=1, max_length=50)


class CreateRunRequest(RunPreviewRequest):
    """Gate 2: the tester approves the exact bundle they reviewed, by its hash."""
    bundle_hash: str = Field(min_length=64, max_length=64)


# ---------- responses ----------

class PreviewCase(BaseModel):
    id: int
    logical_case_id: str
    purpose: str
    version_no: int
    ok: bool
    problems: list[str]  # why this case can't run (empty if ok)


class RunPreviewResponse(BaseModel):
    can_run: bool
    bundle_hash: str | None  # None when a case can't run
    cases: list[PreviewCase]


class StepResult(BaseModel):
    keyword: str
    name: str
    status: str  # behave's step status: passed, failed, error, skipped, untested...
    duration_ms: int
    error: str | None


class TestResultResponse(BaseModel):
    __test__ = False  # stop pytest from collecting this class

    id: int
    test_case_id: int  # exact revision that ran
    logical_case_id: str
    purpose: str
    version_no: int
    status: ResultStatus
    failed_step: str | None
    error_message: str | None
    actual_result: str | None
    duration_ms: int | None
    has_screenshot: bool
    has_trace: bool
    steps: list[StepResult]
    log_tail: str  # end of the behave log, only kept when the test did not pass


class RunCounts(BaseModel):
    passed: int
    failed: int
    error: int
    skipped: int
    waiting: int  # pending + running
    cancelled: int


class TestRunSummary(BaseModel):
    __test__ = False

    id: int
    snapshot_id: int
    website_id: int
    page_url: str
    status: RunStatus
    approved_by: str  # username
    approved_at: str
    created_at: str
    started_at: str | None
    finished_at: str | None
    code_bundle_hash: str
    error_message: str | None  # why the whole run stopped, if it did
    counts: RunCounts
    # passed / (passed + failed) * 100; None when no case passed or failed
    pass_rate: float | None


class TestRunDetail(TestRunSummary):
    results: list[TestResultResponse]
