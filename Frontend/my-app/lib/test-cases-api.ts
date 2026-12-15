import { apiRequest, authHeaders } from "./api-client";
import {
  GenerateCasesResponseSchema,
  GenerateCodeResponseSchema,
  TestCaseListSchema,
  TestCaseSchema,
  TestCaseVersionListSchema,
  VersionDiffSchema,
} from "./test-cases";

export async function listTestCases(accessToken: string, snapshotId: number, signal?: AbortSignal) {
  const body = await apiRequest("/snapshots/" + snapshotId + "/test-cases", {
    headers: authHeaders(accessToken),
    signal,
  });
  const parsed = TestCaseListSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid test case list.");
  return parsed.data;
}

// Runs the local model, so this can take a while
export async function generateTestCases(accessToken: string, snapshotId: number, model: string | null) {
  const body = await apiRequest("/snapshots/" + snapshotId + "/test-cases/generate", {
    method: "POST",
    headers: authHeaders(accessToken),
    // null = the backend uses its default model (OLLAMA_MODEL)
    body: JSON.stringify({ model: model || null }),
  });
  const parsed = GenerateCasesResponseSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned invalid test cases.");
  return parsed.data;
}

// decision = "approve" (Gate 1) or "decline"
export async function reviewTestCase(accessToken: string, caseId: number, decision: "approve" | "decline") {
  const body = await apiRequest("/test-cases/" + caseId + "/" + decision, {
    method: "POST",
    headers: authHeaders(accessToken),
  });
  const parsed = TestCaseSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid test case.");
  return parsed.data;
}

// Writes the behave steps for an approved case. Up to two model calls, so it can be slow.
export async function generateCode(accessToken: string, caseId: number, model: string | null) {
  const body = await apiRequest("/test-cases/" + caseId + "/generate-code", {
    method: "POST",
    headers: authHeaders(accessToken),
    body: JSON.stringify({ model: model || null }),
  });
  const parsed = GenerateCodeResponseSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned invalid generated code.");
  return parsed.data;
}

// Saves manual edits as a new revision (the page object can't be edited)
export async function updateCode(
  accessToken: string,
  caseId: number,
  input: { gherkinCode: string; stepsCode: string }
) {
  if (!input.gherkinCode.trim() || !input.stepsCode.trim()) {
    throw new Error("The Gherkin and the step definitions can't be empty.");
  }
  const body = await apiRequest("/test-cases/" + caseId + "/code", {
    method: "PUT",
    headers: authHeaders(accessToken),
    body: JSON.stringify({ gherkin_code: input.gherkinCode, python_code: input.stepsCode }),
  });
  const parsed = TestCaseSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid test case.");
  return parsed.data;
}

// Every revision of one case, newest first (any revision id of the case works)
export async function listVersions(accessToken: string, caseId: number, signal?: AbortSignal) {
  const body = await apiRequest("/test-cases/" + caseId + "/versions", {
    headers: authHeaders(accessToken),
    signal,
  });
  const parsed = TestCaseVersionListSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid version list.");
  return parsed.data;
}

// Text diff from revision fromId (older side) to revision toId
export async function getVersionDiff(accessToken: string, fromId: number, toId: number, signal?: AbortSignal) {
  const body = await apiRequest("/test-cases/" + toId + "/diff?against=" + fromId, {
    headers: authHeaders(accessToken),
    signal,
  });
  const parsed = VersionDiffSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid diff.");
  return parsed.data;
}

// Copies an older revision into a new latest revision. If it tests something
// different, the case goes back to "proposed" and needs approval again.
export async function restoreVersion(accessToken: string, caseId: number) {
  const body = await apiRequest("/test-cases/" + caseId + "/restore", {
    method: "POST",
    headers: authHeaders(accessToken),
  });
  const parsed = TestCaseSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid test case.");
  return parsed.data;
}

export type EditCaseInput = {
  purpose: string;
  steps: string[];
  expectedResult: string;
  gherkinCode: string;
};

// Saves the tester's changes to what the case tests as a new revision.
// It changes the test's intent, so the case needs approval again.
export async function editCase(accessToken: string, caseId: number, input: EditCaseInput) {
  const steps = input.steps.map((s) => s.trim()).filter(Boolean);
  if (input.purpose.trim().length < 3) throw new Error("The purpose needs at least 3 characters.");
  if (steps.length === 0) throw new Error("Add at least one step.");
  if (input.expectedResult.trim().length < 3) throw new Error("Describe the expected result.");
  if (!input.gherkinCode.trim()) throw new Error("The Gherkin can't be empty.");
  const body = await apiRequest("/test-cases/" + caseId, {
    method: "PUT",
    headers: authHeaders(accessToken),
    body: JSON.stringify({
      purpose: input.purpose.trim(),
      steps,
      expected_result: input.expectedResult.trim(),
      gherkin_code: input.gherkinCode,
    }),
  });
  const parsed = TestCaseSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid test case.");
  return parsed.data;
}
