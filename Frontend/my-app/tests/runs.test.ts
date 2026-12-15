import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ApiError } from "../lib/api-client";
import { formatPassRate, overallPassRate } from "../lib/runs";
import { createRun, fetchResultFile, getRun, listWebsiteRuns, previewRun } from "../lib/runs-api";

const API_URL = "http://localhost:8000";
const originalFetch = globalThis.fetch;
const originalApiUrl = process.env.NEXT_PUBLIC_API_URL;
const HASH = "a".repeat(64);

// Shape returned by FastAPI (TestRunDetail)
const apiRun = {
  id: 9,
  snapshot_id: 2,
  website_id: 1,
  page_url: "https://example.com/login",
  status: "completed",
  approved_by: "tester",
  approved_at: "2026-12-09T10:00:00.000+00:00",
  created_at: "2026-12-09T10:00:00.000+00:00",
  started_at: "2026-12-09T10:00:01.000+00:00",
  finished_at: "2026-12-09T10:00:12.000+00:00",
  code_bundle_hash: HASH,
  error_message: null,
  counts: { passed: 1, failed: 1, error: 0, skipped: 0, waiting: 0, cancelled: 0 },
  pass_rate: 50,
  results: [
    {
      id: 3,
      test_case_id: 4,
      logical_case_id: "case-a",
      purpose: "Forgot email link is shown",
      version_no: 2,
      status: "failed",
      failed_step: "Then I should see the 'Forgot email?' link",
      error_message: "ASSERT FAILED: Locator expected to be visible",
      actual_result: "Stopped at: Then I should see the 'Forgot email?' link",
      duration_ms: 7524,
      has_screenshot: true,
      has_trace: true,
      steps: [
        { keyword: "Given", name: "I am on the page", status: "passed", duration_ms: 1300, error: null },
        { keyword: "Then", name: "I should see the 'Forgot email?' link", status: "failed", duration_ms: 5000, error: "ASSERT FAILED" },
      ],
      log_tail: "1 step passed, 1 failed",
    },
  ],
};

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = API_URL;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalApiUrl === undefined) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = originalApiUrl;
});

test("previewRun sends the case ids and converts the hash and problems", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, API_URL + "/snapshots/2/runs/preview");
    assert.equal(options?.method, "POST");
    assert.deepEqual(JSON.parse(String(options?.body)), { case_ids: [4, 5] });
    return Response.json({
      can_run: false,
      bundle_hash: null,
      cases: [
        { id: 4, logical_case_id: "case-a", purpose: "A", version_no: 2, ok: true, problems: [] },
        { id: 5, logical_case_id: "case-b", purpose: "B", version_no: 1, ok: false, problems: ["The case has no code yet"] },
      ],
    });
  };
  const preview = await previewRun("test-token", 2, [4, 5]);
  assert.equal(preview.canRun, false);
  assert.equal(preview.bundleHash, null);
  assert.deepEqual(preview.cases[1].problems, ["The case has no code yet"]);
});

test("previewRun refuses an empty selection before any request", async () => {
  globalThis.fetch = async () => assert.fail("fetch must not be called");
  await assert.rejects(previewRun("test-token", 2, []), /Select at least one/);
});

test("createRun sends the approved hash (Gate 2)", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, API_URL + "/snapshots/2/runs");
    assert.deepEqual(JSON.parse(String(options?.body)), { case_ids: [4], bundle_hash: HASH });
    return Response.json({ ...apiRun, status: "queued", counts: { ...apiRun.counts, passed: 0, failed: 0, waiting: 1 }, pass_rate: null }, { status: 201 });
  };
  const run = await createRun("test-token", 2, [4], HASH);
  assert.equal(run.status, "queued");
  assert.equal(run.isActive, true);
  assert.equal(run.passRate, null);
});

test("a changed bundle keeps the backend's 409 message", async () => {
  globalThis.fetch = async () =>
    Response.json({ detail: "The code changed after you reviewed it. Review the run again and approve the new version." }, { status: 409 });
  await assert.rejects(createRun("test-token", 2, [4], HASH), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 409);
    assert.match(error.message, /changed after you reviewed/);
    return true;
  });
});

test("getRun converts results, steps and evidence flags", async () => {
  globalThis.fetch = async (url) => {
    assert.equal(url, API_URL + "/runs/9");
    return Response.json(apiRun);
  };
  const run = await getRun("test-token", 9);
  assert.equal(run.isActive, false);
  assert.equal(run.bundleHash, HASH);
  assert.equal(run.passRate, 50);
  const [result] = run.results;
  assert.equal(result.status, "failed");
  assert.equal(result.failedStep, "Then I should see the 'Forgot email?' link");
  assert.equal(result.steps[1].durationMs, 5000);
  assert.equal(result.hasTrace, true);
});

test("listWebsiteRuns converts the history", async () => {
  globalThis.fetch = async (url) => {
    assert.equal(url, API_URL + "/websites/1/runs");
    // a summary is a run without its results
    return Response.json([{ ...apiRun, results: undefined }]);
  };
  const [run] = await listWebsiteRuns("test-token", 1);
  assert.equal(run.id, 9);
  assert.equal(run.counts.failed, 1);
});

test("an unknown result status is rejected", async () => {
  globalThis.fetch = async () =>
    Response.json({ ...apiRun, results: [{ ...apiRun.results[0], status: "flaky" }] });
  await assert.rejects(getRun("test-token", 9), /invalid test run/);
});

test("fetchResultFile sends the token and returns the file", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, API_URL + "/results/3/screenshot");
    assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer test-token");
    return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { "Content-Type": "image/png" } });
  };
  const blob = await fetchResultFile("test-token", 3, "screenshot");
  assert.equal(blob.size, 4);
});

test("fetchResultFile reports a missing file", async () => {
  globalThis.fetch = async () => Response.json({ detail: "This result has no trace" }, { status: 404 });
  await assert.rejects(fetchResultFile("test-token", 3, "trace"), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 404);
    return true;
  });
});

test("formatPassRate shows No results when nothing passed or failed", () => {
  assert.equal(formatPassRate(null), "No results");
  assert.equal(formatPassRate(66.7), "66.7%");
});

test("overallPassRate adds up passed and failed over all runs", () => {
  const run = (passed: number, failed: number) => ({ counts: { passed, failed } });
  assert.equal(overallPassRate([]), null);
  assert.equal(overallPassRate([run(0, 0)]), null); // only errors/skips: no pass rate
  assert.equal(overallPassRate([run(1, 1), run(2, 0)]), 75);
  assert.equal(overallPassRate([run(2, 1)]), 66.7); // 1 decimal, like the backend
});
