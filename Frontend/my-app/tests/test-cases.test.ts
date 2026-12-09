import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ApiError } from "../lib/api-client";
import { countByStatus, TestCaseListSchema } from "../lib/test-cases";
import { generateTestCases, listTestCases, reviewTestCase } from "../lib/test-cases-api";

const API_URL = "http://localhost:8000";
const originalFetch = globalThis.fetch;
const originalApiUrl = process.env.NEXT_PUBLIC_API_URL;

// Shape returned by FastAPI (TestCaseResponse)
const apiCase = {
  id: 1,
  snapshot_id: 7,
  logical_case_id: "0b6c5a8e-1111-4c2d-9e1f-222233334444",
  version_no: 1,
  purpose: "Log in with valid credentials",
  steps: ["Fill Email", "Fill Password", "Click Log in"],
  expected_result: "The dashboard is shown",
  gherkin_code: 'Feature: Log in\n  Scenario: Log in\n    Given I am on the page\n    When I click the "Log in" button\n    Then I should see "Dashboard"',
  element_ids: [11, 12],
  status: "proposed",
  approved_at: null,
  declined_at: null,
  created_at: "2026-11-20T10:00:00.000+00:00",
};

const apiCall = {
  id: 5,
  snapshot_id: 7,
  model_name: "qwen2.5-coder:7b",
  model_version: "sha256:abc",
  purpose: "cases",
  timestamp: "2026-11-20T10:00:00.000+00:00",
  duration_ms: 17009,
  input_tokens: 2100,
  output_tokens: 498,
  token_count_source: "runtime",
  status: "success",
  error_message: null,
};

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = API_URL;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalApiUrl === undefined) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = originalApiUrl;
});

test("listTestCases converts the case list", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, API_URL + "/snapshots/7/test-cases");
    assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer test-token");
    return Response.json([apiCase]);
  };
  const [testCase] = await listTestCases("test-token", 7);
  assert.equal(testCase.purpose, "Log in with valid credentials");
  assert.equal(testCase.expectedResult, "The dashboard is shown");
  assert.match(testCase.gherkinCode, /^Feature: Log in/);
  assert.deepEqual(testCase.elementIds, [11, 12]);
  assert.equal(testCase.status, "proposed");
});

test("generateTestCases posts the chosen model and converts the answer", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, API_URL + "/snapshots/7/test-cases/generate");
    assert.equal(options?.method, "POST");
    assert.deepEqual(JSON.parse(String(options?.body)), { model: "qwen2.5-coder:7b" });
    return Response.json(
      { cases: [apiCase], questions: ["What does a wrong password show?"], warnings: [], call: apiCall },
      { status: 201 }
    );
  };
  const result = await generateTestCases("test-token", 7, "qwen2.5-coder:7b");
  assert.equal(result.cases.length, 1);
  assert.deepEqual(result.questions, ["What does a wrong password show?"]);
  assert.equal(result.call.purpose, "cases");
});

test("generateTestCases sends null for the default model", async () => {
  globalThis.fetch = async (_url, options) => {
    assert.deepEqual(JSON.parse(String(options?.body)), { model: null });
    return Response.json({ cases: [apiCase], questions: [], warnings: [], call: apiCall }, { status: 201 });
  };
  await generateTestCases("test-token", 7, null);
});

test("generating while proposals wait keeps the backend's 409 message", async () => {
  globalThis.fetch = async () =>
    Response.json(
      { detail: "Approve or decline the current proposals before generating new ones" },
      { status: 409 }
    );
  await assert.rejects(generateTestCases("test-token", 7, null), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 409);
    assert.match(error.message, /Approve or decline/);
    return true;
  });
});

test("reviewTestCase calls approve and decline", async () => {
  const seen: string[] = [];
  globalThis.fetch = async (url, options) => {
    assert.equal(options?.method, "POST");
    seen.push(String(url));
    const approved = String(url).endsWith("/approve");
    return Response.json({
      ...apiCase,
      status: approved ? "approved" : "declined",
      approved_at: approved ? "2026-11-20T10:05:00.000+00:00" : null,
      declined_at: approved ? null : "2026-11-20T10:05:00.000+00:00",
    });
  };
  assert.equal((await reviewTestCase("test-token", 1, "approve")).status, "approved");
  assert.equal((await reviewTestCase("test-token", 1, "decline")).status, "declined");
  assert.deepEqual(seen, [API_URL + "/test-cases/1/approve", API_URL + "/test-cases/1/decline"]);
});

test("an unknown status from the server is rejected", async () => {
  globalThis.fetch = async () => Response.json([{ ...apiCase, status: "maybe" }]);
  await assert.rejects(listTestCases("test-token", 7), /invalid test case list/);
});

test("a missing token fails before any request", async () => {
  globalThis.fetch = async () => assert.fail("fetch must not be called");
  await assert.rejects(listTestCases("", 7), /Sign in/);
});

test("countByStatus counts each review state", () => {
  const cases = TestCaseListSchema.parse([
    apiCase,
    { ...apiCase, id: 2, status: "approved" },
    { ...apiCase, id: 3, status: "approved" },
    { ...apiCase, id: 4, status: "declined" },
  ]);
  assert.deepEqual(countByStatus(cases), { proposed: 1, approved: 2, declined: 1 });
});
