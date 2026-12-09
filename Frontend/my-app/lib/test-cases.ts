import { z } from "zod";
import { LLMCallSchema } from "./llm";

// Must match CaseStatus in Backend/app/schemas/test_case.py
export const CASE_STATUSES = ["proposed", "approved", "declined"] as const;

// ---------- one test case (latest revision) ----------

export const TestCaseSchema = z
  .object({
    id: z.number(),
    snapshot_id: z.number(),
    logical_case_id: z.string(),
    version_no: z.number(),
    purpose: z.string(),
    steps: z.array(z.string()),
    expected_result: z.string(),
    gherkin_code: z.string(),
    element_ids: z.array(z.number()),
    status: z.enum(CASE_STATUSES),
    approved_at: z.string().nullable(),
    declined_at: z.string().nullable(),
    created_at: z.string(),
  })
  .transform((c) => ({
    id: c.id,
    snapshotId: c.snapshot_id,
    logicalCaseId: c.logical_case_id,
    versionNo: c.version_no,
    purpose: c.purpose,
    steps: c.steps,
    expectedResult: c.expected_result,
    gherkinCode: c.gherkin_code,
    elementIds: c.element_ids,
    status: c.status,
    approvedAt: c.approved_at,
    declinedAt: c.declined_at,
    createdAt: c.created_at,
  }));

export const TestCaseListSchema = z.array(TestCaseSchema);

// ---------- generate (POST /snapshots/{id}/test-cases/generate) ----------

export const GenerateCasesResponseSchema = z
  .object({
    cases: z.array(TestCaseSchema),
    questions: z.array(z.string()),
    warnings: z.array(z.string()),
    call: LLMCallSchema,
  })
  .transform((r) => ({ cases: r.cases, questions: r.questions, warnings: r.warnings, call: r.call }));

// counts for the review summary, e.g. "2 approved · 1 declined · 3 waiting"
export function countByStatus(cases: TestCase[]) {
  return {
    proposed: cases.filter((c) => c.status === "proposed").length,
    approved: cases.filter((c) => c.status === "approved").length,
    declined: cases.filter((c) => c.status === "declined").length,
  };
}

export type CaseStatus = (typeof CASE_STATUSES)[number];
export type TestCase = z.infer<typeof TestCaseSchema>;
export type GenerateCasesResponse = z.infer<typeof GenerateCasesResponseSchema>;
