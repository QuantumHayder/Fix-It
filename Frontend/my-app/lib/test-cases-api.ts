import { apiRequest, authHeaders } from "./api-client";
import { GenerateCasesResponseSchema, TestCaseListSchema, TestCaseSchema } from "./test-cases";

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
