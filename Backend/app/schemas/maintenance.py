from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.test_case import CodeValidation, TestCaseResponse

ElementStatus = Literal["unchanged", "changed", "ambiguous", "missing"]
# unchanged = nothing to repair, repairable = a repair is ready to approve,
# needs_choice = the tester must pick an element, blocked = an element the steps use is gone
CaseRepairStatus = Literal["unchanged", "repairable", "needs_choice", "blocked"]


class Candidate(BaseModel):
    element_id: int  # an element of the NEW inspection
    description: str
    locator: str | None
    usable: bool  # has a locator that finds exactly this element
    score: int
    supporting: list[str]  # evidence that it is the same element
    conflicting: list[str]  # evidence against it


class ElementChange(BaseModel):
    old_element_id: int
    old_description: str
    old_locator: str | None
    status: ElementStatus
    match_element_id: int | None
    new_locator: str | None
    candidates: list[Candidate]
    note: str | None  # why a match can't be used, e.g. no unique locator


class AddedElement(BaseModel):
    element_id: int
    description: str


class MemberRepair(BaseModel):
    """One page object member of a case and what happens to it."""
    member: str  # e.g. "cart_link" (context.po.cart_link)
    used_by_steps: bool
    old_element_id: int | None
    old_description: str
    old_locator: str
    status: ElementStatus
    chosen_element_id: int | None
    new_locator: str | None
    candidates: list[Candidate]
    problem: str | None


class CaseRepair(BaseModel):
    case_id: int  # the revision a repair would be based on
    logical_case_id: str
    purpose: str
    version_no: int
    status: CaseRepairStatus
    repairs: list[MemberRepair]


class MaintenanceResponse(BaseModel):
    snapshot_id: int  # the rescan
    previous_snapshot_id: int
    page_url: str
    summary: dict[str, int]  # unchanged, changed, ambiguous, missing, added
    element_changes: list[ElementChange]  # every old element that is not unchanged
    added_elements: list[AddedElement]  # new elements that match no old one
    cases: list[CaseRepair]


class RepairRequest(BaseModel):
    case_id: int
    # {old element id: new element id} picked by the tester (needed for ambiguous matches)
    choices: dict[int, int] = Field(default_factory=dict)


class RepairPreview(BaseModel):
    case_id: int
    status: CaseRepairStatus
    repairs: list[MemberRepair]
    can_apply: bool
    validation: CodeValidation  # the unchanged step code checked against the new page
    diff: str  # page object, old -> repaired (locators only)
    page_object_code: str


class RepairResult(BaseModel):
    case: TestCaseResponse  # the new revision, on the rescanned inspection
    diff: str
