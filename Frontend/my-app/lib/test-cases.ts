import { z } from "zod";
import { LLMCallSchema } from "./llm";

// Must match CaseStatus in Backend/app/schemas/test_case.py
export const CASE_STATUSES = ["proposed", "approved", "declined"] as const;

// ---------- one test case (latest revision) ----------

// Static checks of the generated code (syntax, step bindings, locators)
const CodeValidationSchema = z.object({
  ok: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});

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
    python_code: z.string(), // "" before code generation
    page_object_code: z.string().nullable(),
    validation: CodeValidationSchema.nullable(), // null until code exists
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
    stepsCode: c.python_code,
    pageObjectCode: c.page_object_code,
    validation: c.validation,
    hasCode: c.python_code !== "",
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

// ---------- generate code (POST /test-cases/{id}/generate-code) ----------

export const GenerateCodeResponseSchema = z
  .object({
    case: TestCaseSchema,
    skipped_elements: z.array(z.string()), // no unique locator, left out of the page object
    calls: z.array(LLMCallSchema), // first try, plus a fix-up call if needed
  })
  .transform((r) => ({ case: r.case, skippedElements: r.skipped_elements, calls: r.calls }));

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
export type GenerateCodeResponse = z.infer<typeof GenerateCodeResponseSchema>;
export type CodeValidation = z.infer<typeof CodeValidationSchema>;

// ---------- versions (GET /test-cases/{id}/versions, /diff, POST /restore) ----------

export const TestCaseVersionSchema = z
  .object({
    id: z.number(),
    version_no: z.number(),
    previous_version_id: z.number().nullable(),
    purpose: z.string(),
    status: z.enum(CASE_STATUSES),
    has_code: z.boolean(),
    is_latest: z.boolean(),
    created_at: z.string(),
  })
  .transform((v) => ({
    id: v.id,
    versionNo: v.version_no,
    previousVersionId: v.previous_version_id,
    purpose: v.purpose,
    status: v.status,
    hasCode: v.has_code,
    isLatest: v.is_latest,
    createdAt: v.created_at,
  }));

// newest first
export const TestCaseVersionListSchema = z.array(TestCaseVersionSchema);

export const VersionDiffSchema = z
  .object({
    from_id: z.number(),
    from_version: z.number(),
    to_id: z.number(),
    to_version: z.number(),
    // only the parts that changed; diff is unified diff text
    changes: z.array(z.object({ field: z.string(), diff: z.string() })),
  })
  .transform((d) => ({
    fromId: d.from_id,
    fromVersion: d.from_version,
    toId: d.to_id,
    toVersion: d.to_version,
    changes: d.changes,
  }));

export type TestCaseVersion = z.infer<typeof TestCaseVersionSchema>;
export type VersionDiff = z.infer<typeof VersionDiffSchema>;
