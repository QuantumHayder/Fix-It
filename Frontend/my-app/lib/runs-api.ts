import { ApiError, apiRequest, authHeaders } from "./api-client";
import { RunDetailSchema, RunPreviewSchema, RunSummaryListSchema } from "./runs";

// What would run, plus the bundle hash the tester approves
export async function previewRun(accessToken: string, snapshotId: number, caseIds: number[]) {
  if (caseIds.length === 0) throw new Error("Select at least one test case.");
  const body = await apiRequest("/snapshots/" + snapshotId + "/runs/preview", {
    method: "POST",
    headers: authHeaders(accessToken),
    body: JSON.stringify({ case_ids: caseIds }),
  });
  const parsed = RunPreviewSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid run preview.");
  return parsed.data;
}

// Gate 2: approve exactly the reviewed bundle. The run then starts in the background.
export async function createRun(accessToken: string, snapshotId: number, caseIds: number[], bundleHash: string) {
  const body = await apiRequest("/snapshots/" + snapshotId + "/runs", {
    method: "POST",
    headers: authHeaders(accessToken),
    body: JSON.stringify({ case_ids: caseIds, bundle_hash: bundleHash }),
  });
  const parsed = RunDetailSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid test run.");
  return parsed.data;
}

export async function getRun(accessToken: string, runId: number, signal?: AbortSignal) {
  const body = await apiRequest("/runs/" + runId, { headers: authHeaders(accessToken), signal });
  const parsed = RunDetailSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid test run.");
  return parsed.data;
}

export async function listWebsiteRuns(accessToken: string, websiteId: number, signal?: AbortSignal) {
  const body = await apiRequest("/websites/" + websiteId + "/runs", { headers: authHeaders(accessToken), signal });
  const parsed = RunSummaryListSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid run list.");
  return parsed.data;
}

// Screenshots and traces need the auth header, so a plain <img src> can't load them.
export async function fetchResultFile(
  accessToken: string,
  resultId: number,
  kind: "screenshot" | "trace",
  signal?: AbortSignal
) {
  const baseUrl = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");
  const response = await fetch(baseUrl + "/results/" + resultId + "/" + kind, {
    headers: { Authorization: authHeaders(accessToken).Authorization },
    signal,
  });
  if (!response.ok) throw new ApiError("Could not load the " + kind + ".", response.status);
  return response.blob();
}
