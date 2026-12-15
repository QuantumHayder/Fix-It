import { z } from "zod";

// Must match Backend/app/schemas/test_run.py
export const RUN_STATUSES = ["queued", "running", "completed", "error", "cancelled"] as const;
export const RESULT_STATUSES = ["pending", "running", "passed", "failed", "skipped", "error", "cancelled"] as const;

// ---------- preview (POST /snapshots/{id}/runs/preview) ----------

export const RunPreviewSchema = z
  .object({
    can_run: z.boolean(),
    bundle_hash: z.string().nullable(), // null when a case can't run
    cases: z.array(
      z.object({
        id: z.number(),
        logical_case_id: z.string(),
        purpose: z.string(),
        version_no: z.number(),
        ok: z.boolean(),
        problems: z.array(z.string()),
      })
    ),
  })
  .transform((p) => ({
    canRun: p.can_run,
    bundleHash: p.bundle_hash,
    cases: p.cases.map((c) => ({
      id: c.id,
      logicalCaseId: c.logical_case_id,
      purpose: c.purpose,
      versionNo: c.version_no,
      ok: c.ok,
      problems: c.problems,
    })),
  }));

// ---------- runs ----------

const StepResultSchema = z
  .object({
    keyword: z.string(),
    name: z.string(),
    status: z.string(),
    duration_ms: z.number(),
    error: z.string().nullable(),
  })
  .transform((s) => ({ keyword: s.keyword, name: s.name, status: s.status, durationMs: s.duration_ms, error: s.error }));

const TestResultSchema = z
  .object({
    id: z.number(),
    test_case_id: z.number(),
    logical_case_id: z.string(),
    purpose: z.string(),
    version_no: z.number(),
    status: z.enum(RESULT_STATUSES),
    failed_step: z.string().nullable(),
    error_message: z.string().nullable(),
    actual_result: z.string().nullable(),
    duration_ms: z.number().nullable(),
    has_screenshot: z.boolean(),
    has_trace: z.boolean(),
    steps: z.array(StepResultSchema),
    log_tail: z.string(),
  })
  .transform((r) => ({
    id: r.id,
    testCaseId: r.test_case_id,
    logicalCaseId: r.logical_case_id,
    purpose: r.purpose,
    versionNo: r.version_no,
    status: r.status,
    failedStep: r.failed_step,
    errorMessage: r.error_message,
    actualResult: r.actual_result,
    durationMs: r.duration_ms,
    hasScreenshot: r.has_screenshot,
    hasTrace: r.has_trace,
    steps: r.steps,
    logTail: r.log_tail,
  }));

const runSummaryFields = {
  id: z.number(),
  snapshot_id: z.number(),
  website_id: z.number(),
  page_url: z.string(),
  status: z.enum(RUN_STATUSES),
  approved_by: z.string(),
  approved_at: z.string(),
  created_at: z.string(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  code_bundle_hash: z.string(),
  error_message: z.string().nullable(),
  counts: z.object({
    passed: z.number(),
    failed: z.number(),
    error: z.number(),
    skipped: z.number(),
    waiting: z.number(),
    cancelled: z.number(),
  }),
  pass_rate: z.number().nullable(), // null = no case passed or failed
};

function toSummary(r: z.infer<z.ZodObject<typeof runSummaryFields>>) {
  return {
    id: r.id,
    snapshotId: r.snapshot_id,
    websiteId: r.website_id,
    pageUrl: r.page_url,
    status: r.status,
    approvedBy: r.approved_by,
    approvedAt: r.approved_at,
    createdAt: r.created_at,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    bundleHash: r.code_bundle_hash,
    errorMessage: r.error_message,
    counts: r.counts,
    passRate: r.pass_rate,
    // still running: the results page keeps polling
    isActive: r.status === "queued" || r.status === "running",
  };
}

export const RunSummarySchema = z.object(runSummaryFields).transform(toSummary);
export const RunSummaryListSchema = z.array(RunSummarySchema);

export const RunDetailSchema = z
  .object({ ...runSummaryFields, results: z.array(TestResultSchema) })
  .transform((r) => ({ ...toSummary(r), results: r.results }));

// "Pass rate: 50%" or "No results" (spec: only passed / (passed + failed))
export function formatPassRate(passRate: number | null) {
  return passRate === null ? "No results" : passRate + "%";
}

// Pass rate over the results of many runs, rounded like the backend (1 decimal).
// null = nothing passed or failed yet.
export function overallPassRate(runs: { counts: { passed: number; failed: number } }[]) {
  let passed = 0;
  let failed = 0;
  for (const run of runs) {
    passed += run.counts.passed;
    failed += run.counts.failed;
  }
  if (passed + failed === 0) return null;
  return Math.round((passed / (passed + failed)) * 1000) / 10;
}

export type RunStatus = (typeof RUN_STATUSES)[number];
export type ResultStatus = (typeof RESULT_STATUSES)[number];
export type RunPreview = z.infer<typeof RunPreviewSchema>;
export type RunSummary = z.infer<typeof RunSummarySchema>;
export type RunDetail = z.infer<typeof RunDetailSchema>;
export type TestResult = z.infer<typeof TestResultSchema>;
