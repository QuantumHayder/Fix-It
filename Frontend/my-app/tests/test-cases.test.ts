import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ApiError } from "../lib/api-client";
import { countByStatus, TestCaseListSchema } from "../lib/test-cases";
import {
  generateCode,
  generateTestCases,
  listTestCases,
  reviewTestCase,
  updateCode,
} from "../lib/test-cases-api";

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
  python_code: "",
  page_object_code: null,
  validation: null,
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

// An approved case after code generation
const apiCaseWithCode = {
  ...apiCase,
  status: "approved",
  approved_at: "2026-11-20T10:05:00.000+00:00",
  python_code: 'from behave import given\n\n@given("I am on the page")\ndef step_open(context):\n    context.po.open()\n',
  page_object_code: "class TargetPage:\n    pass\n",
  validation: { ok: false, errors: ["Binding: no step definition matches 'Then I should see \"Dashboard\"'"], warnings: [] },
};

test("a case without code has hasCode false", async () => {
  globalThis.fetch = async () => Response.json([apiCase]);
  const [testCase] = await listTestCases("test-token", 7);
  assert.equal(testCase.hasCode, false);
  assert.equal(testCase.validation, null);
});

test("generateCode posts the model and converts the case, calls and skipped elements", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, API_URL + "/test-cases/1/generate-code");
    assert.equal(options?.method, "POST");
    assert.deepEqual(JSON.parse(String(options?.body)), { model: null });
    return Response.json({
      case: apiCaseWithCode,
      skipped_elements: ['combobox "Language" (element #15)'],
      calls: [{ ...apiCall, purpose: "code" }, { ...apiCall, id: 6, purpose: "code" }],
    });
  };
  const result = await generateCode("test-token", 1, null);
  assert.equal(result.case.hasCode, true);
  assert.match(result.case.stepsCode, /@given\("I am on the page"\)/);
  assert.equal(result.case.pageObjectCode, "class TargetPage:\n    pass\n");
  assert.equal(result.case.validation?.ok, false);
  assert.equal(result.case.validation?.errors.length, 1);
  assert.deepEqual(result.skippedElements, ['combobox "Language" (element #15)']);
  assert.equal(result.calls.length, 2);
});

test("generating code for a case that is not approved keeps the 409 message", async () => {
  globalThis.fetch = async () =>
    Response.json({ detail: "Approve the test case before generating its code" }, { status: 409 });
  await assert.rejects(generateCode("test-token", 2, null), /Approve the test case/);
});

test("updateCode sends the edits with the backend's field names", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, API_URL + "/test-cases/1/code");
    assert.equal(options?.method, "PUT");
    assert.deepEqual(JSON.parse(String(options?.body)), { gherkin_code: "Feature: X", python_code: "pass\n" });
    // a saved edit is a new revision of the same logical case
    return Response.json({ ...apiCaseWithCode, id: 4, version_no: 2 });
  };
  const updated = await updateCode("test-token", 1, { gherkinCode: "Feature: X", stepsCode: "pass\n" });
  assert.equal(updated.id, 4);
  assert.equal(updated.versionNo, 2);
  assert.equal(updated.logicalCaseId, apiCase.logical_case_id);
});

test("updateCode refuses empty code before any request", async () => {
  globalThis.fetch = async () => assert.fail("fetch must not be called");
  await assert.rejects(updateCode("test-token", 1, { gherkinCode: " ", stepsCode: "pass" }), /can't be empty/);
});