import { apiRequest, authHeaders } from "./api-client";
import { MaintenanceSchema, RepairPreviewSchema, type RepairChoices } from "./maintenance";
import { TestCaseSchema } from "./test-cases";
import { z } from "zod";

const RepairResultSchema = z
  .object({ case: TestCaseSchema, diff: z.string() })
  .transform((r) => ({ case: r.case, diff: r.diff }));

// Compares a rescan with the inspection before it (snapshotId = the rescan)
export async function getMaintenance(accessToken: string, snapshotId: number, signal?: AbortSignal) {
  const body = await apiRequest("/snapshots/" + snapshotId + "/maintenance", {
    headers: authHeaders(accessToken),
    signal,
  });
  const parsed = MaintenanceSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid comparison.");
  return parsed.data;
}

function repairBody(caseId: number, choices: RepairChoices) {
  return JSON.stringify({ case_id: caseId, choices });
}

// The exact page object diff a repair would make. Changes nothing.
export async function previewRepair(accessToken: string, snapshotId: number, caseId: number, choices: RepairChoices) {
  const body = await apiRequest("/snapshots/" + snapshotId + "/repairs/preview", {
    method: "POST",
    headers: authHeaders(accessToken),
    body: repairBody(caseId, choices),
  });
  const parsed = RepairPreviewSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid repair preview.");
  return parsed.data;
}

// Gate 3: apply the approved locator repair (a new case version on the rescan)
export async function applyRepair(accessToken: string, snapshotId: number, caseId: number, choices: RepairChoices) {
  const body = await apiRequest("/snapshots/" + snapshotId + "/repairs/apply", {
    method: "POST",
    headers: authHeaders(accessToken),
    body: repairBody(caseId, choices),
  });
  const parsed = RepairResultSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid repair result.");
  return parsed.data;
}
