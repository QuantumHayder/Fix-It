import { z } from "zod";

// Must match Backend/app/schemas/maintenance.py
export const ELEMENT_STATUSES = ["unchanged", "changed", "ambiguous", "missing"] as const;
export const CASE_REPAIR_STATUSES = ["unchanged", "repairable", "needs_choice", "blocked"] as const;

// An element of the NEW inspection that might be the old element
const CandidateSchema = z
  .object({
    element_id: z.number(),
    description: z.string(),
    locator: z.string().nullable(),
    usable: z.boolean(), // has a locator that finds exactly this element
    score: z.number(),
    supporting: z.array(z.string()),
    conflicting: z.array(z.string()),
  })
  .transform((c) => ({
    elementId: c.element_id,
    description: c.description,
    locator: c.locator,
    usable: c.usable,
    score: c.score,
    supporting: c.supporting,
    conflicting: c.conflicting,
  }));

const ElementChangeSchema = z
  .object({
    old_element_id: z.number(),
    old_description: z.string(),
    old_locator: z.string().nullable(),
    status: z.enum(ELEMENT_STATUSES),
    match_element_id: z.number().nullable(),
    new_locator: z.string().nullable(),
    candidates: z.array(CandidateSchema),
    note: z.string().nullable(),
  })
  .transform((e) => ({
    oldElementId: e.old_element_id,
    oldDescription: e.old_description,
    oldLocator: e.old_locator,
    status: e.status,
    matchElementId: e.match_element_id,
    newLocator: e.new_locator,
    candidates: e.candidates,
    note: e.note,
  }));

// One page object member of a case and what a repair does to it
const MemberRepairSchema = z
  .object({
    member: z.string(),
    used_by_steps: z.boolean(),
    old_element_id: z.number().nullable(),
    old_description: z.string(),
    old_locator: z.string(),
    status: z.enum(ELEMENT_STATUSES),
    chosen_element_id: z.number().nullable(),
    new_locator: z.string().nullable(),
    candidates: z.array(CandidateSchema),
    problem: z.string().nullable(),
  })
  .transform((r) => ({
    member: r.member,
    usedBySteps: r.used_by_steps,
    oldElementId: r.old_element_id,
    oldDescription: r.old_description,
    oldLocator: r.old_locator,
    status: r.status,
    chosenElementId: r.chosen_element_id,
    newLocator: r.new_locator,
    candidates: r.candidates,
    problem: r.problem,
  }));

const CaseRepairSchema = z
  .object({
    case_id: z.number(),
    logical_case_id: z.string(),
    purpose: z.string(),
    version_no: z.number(),
    status: z.enum(CASE_REPAIR_STATUSES),
    repairs: z.array(MemberRepairSchema),
  })
  .transform((c) => ({
    caseId: c.case_id,
    logicalCaseId: c.logical_case_id,
    purpose: c.purpose,
    versionNo: c.version_no,
    status: c.status,
    repairs: c.repairs,
  }));

export const MaintenanceSchema = z
  .object({
    snapshot_id: z.number(),
    previous_snapshot_id: z.number(),
    page_url: z.string(),
    summary: z.record(z.string(), z.number()),
    element_changes: z.array(ElementChangeSchema),
    added_elements: z.array(z.object({ element_id: z.number(), description: z.string() })),
    cases: z.array(CaseRepairSchema),
  })
  .transform((m) => ({
    snapshotId: m.snapshot_id,
    previousSnapshotId: m.previous_snapshot_id,
    pageUrl: m.page_url,
    summary: m.summary,
    elementChanges: m.element_changes,
    addedElements: m.added_elements.map((a) => ({ elementId: a.element_id, description: a.description })),
    cases: m.cases,
  }));

const CodeValidationSchema = z.object({ ok: z.boolean(), errors: z.array(z.string()), warnings: z.array(z.string()) });

export const RepairPreviewSchema = z
  .object({
    case_id: z.number(),
    status: z.enum(CASE_REPAIR_STATUSES),
    repairs: z.array(MemberRepairSchema),
    can_apply: z.boolean(),
    validation: CodeValidationSchema,
    diff: z.string(),
    page_object_code: z.string(),
  })
  .transform((p) => ({
    caseId: p.case_id,
    status: p.status,
    repairs: p.repairs,
    canApply: p.can_apply,
    validation: p.validation,
    diff: p.diff,
    pageObjectCode: p.page_object_code,
  }));

export type ElementStatus = (typeof ELEMENT_STATUSES)[number];
export type CaseRepairStatus = (typeof CASE_REPAIR_STATUSES)[number];
export type Candidate = z.infer<typeof CandidateSchema>;
export type ElementChange = z.infer<typeof ElementChangeSchema>;
export type MemberRepair = z.infer<typeof MemberRepairSchema>;
export type CaseRepair = z.infer<typeof CaseRepairSchema>;
export type Maintenance = z.infer<typeof MaintenanceSchema>;
export type RepairPreview = z.infer<typeof RepairPreviewSchema>;
// {old element id: new element id}, the tester's picks for ambiguous matches
export type RepairChoices = Record<number, number>;
