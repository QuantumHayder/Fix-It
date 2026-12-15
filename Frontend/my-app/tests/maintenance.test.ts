import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ApiError } from "../lib/api-client";
import { applyRepair, getMaintenance, previewRepair } from "../lib/maintenance-api";

const API_URL = "http://localhost:8000";
const originalFetch = globalThis.fetch;
const originalApiUrl = process.env.NEXT_PUBLIC_API_URL;

const candidate = {
  element_id: 187,
  description: 'button "Submit message" (element #187)',
  locator: 'page.get_by_role("button", name="Submit message", exact=True)',
  usable: true,
  score: 5,
  supporting: ["same id ('send-btn')", "same type ('submit')", "same form ('contact')"],
  conflicting: ["accessible name changed ('send' → 'submit message')"],
};

const memberRepair = {
  member: "send_button",
  used_by_steps: true,
  old_element_id: 182,
  old_description: 'button "Send" (element #182)',
  old_locator: 'page.get_by_role("button", name="Send", exact=True)',
  status: "changed",
  chosen_element_id: 187,
  new_locator: candidate.locator,
  candidates: [candidate],
  problem: null,
};

const apiMaintenance = {
  snapshot_id: 6,
  previous_snapshot_id: 5,
  page_url: "http://127.0.0.1:8765",
  summary: { unchanged: 3, changed: 1, ambiguous: 1, missing: 1, added: 3 },
  element_changes: [{
    old_element_id: 182, old_description: 'button "Send" (element #182)', old_locator: memberRepair.old_locator,
    status: "changed", match_element_id: 187, new_locator: candidate.locator, candidates: [candidate], note: null,
  }],
  added_elements: [{ element_id: 190, description: 'textbox "Promotions email" (element #190)' }],
  cases: [{ case_id: 22, logical_case_id: "abc", purpose: "send contact", version_no: 1, status: "repairable", repairs: [memberRepair] }],
};

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = API_URL;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalApiUrl === undefined) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = originalApiUrl;
});

test("getMaintenance converts the comparison with its evidence", async () => {
  globalThis.fetch = async (url) => {
    assert.equal(url, API_URL + "/snapshots/6/maintenance");
    return Response.json(apiMaintenance);
  };
  const m = await getMaintenance("test-token", 6);
  assert.equal(m.previousSnapshotId, 5);
  assert.equal(m.summary.changed, 1);
  assert.equal(m.elementChanges[0].newLocator, candidate.locator);
  assert.equal(m.cases[0].status, "repairable");
  assert.equal(m.cases[0].repairs[0].usedBySteps, true);
  assert.deepEqual(m.cases[0].repairs[0].candidates[0].supporting.length, 3);
  assert.equal(m.addedElements[0].elementId, 190);
});

test("previewRepair sends the case and the tester's choices", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, API_URL + "/snapshots/6/repairs/preview");
    assert.deepEqual(JSON.parse(String(options?.body)), { case_id: 23, choices: { "184": 189 } });
    return Response.json({
      case_id: 23, status: "repairable", repairs: [memberRepair], can_apply: true,
      validation: { ok: true, errors: [], warnings: [] }, diff: "-old\n+new", page_object_code: "class TargetPage: ...",
    });
  };
  const preview = await previewRepair("test-token", 6, 23, { 184: 189 });
  assert.equal(preview.canApply, true);
  assert.equal(preview.diff, "-old\n+new");
});

test("applyRepair returns the new version on the rescan", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, API_URL + "/snapshots/6/repairs/apply");
    assert.equal(options?.method, "POST");
    return Response.json({
      case: {
        id: 25, snapshot_id: 6, logical_case_id: "abc", version_no: 2, purpose: "send contact", steps: ["do it"],
        expected_result: "page shown", gherkin_code: "Feature: x", python_code: "code", page_object_code: "po",
        validation: { ok: true, errors: [], warnings: [] }, element_ids: [186, 187], status: "approved",
        approved_at: "2026-12-16T10:00:00.000+00:00", declined_at: null, created_at: "2026-12-16T10:05:00.000+00:00",
      },
      diff: "-old\n+new",
    });
  };
  const result = await applyRepair("test-token", 6, 22, {});
  assert.equal(result.case.snapshotId, 6);
  assert.equal(result.case.versionNo, 2);
});

test("applying an ambiguous repair without a choice keeps the backend's 409 message", async () => {
  globalThis.fetch = async () =>
    Response.json({ detail: "Choose the right element for every ambiguous match first" }, { status: 409 });
  await assert.rejects(applyRepair("test-token", 6, 23, {}), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 409);
    assert.match(error.message, /Choose the right element/);
    return true;
  });
});
