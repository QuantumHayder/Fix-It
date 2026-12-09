"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useCreateRun, useRunPreview } from "@/hooks/api/use-runs";
import type { TestCase } from "@/lib/test-cases";

type Props = {
  snapshotId: number;
  websiteId: number;
  candidates: TestCase[]; // approved cases with code (latest revisions)
  title: string;
  description: string;
  initialLogicalIds?: string[]; // preselected cases; default = all candidates
};

// Gate 2: pick cases -> review the exact bundle (hash + checks) -> approve -> run.
// Selection is kept by logical case id, so a newer revision of a picked case
// is used automatically (and needs a new review, since its hash changes).
export default function RunApproval({ snapshotId, websiteId, candidates, title, description, initialLogicalIds }: Props) {
  const router = useRouter();
  const previewMutation = useRunPreview(snapshotId);
  const createRunMutation = useCreateRun(snapshotId);
  const [selected, setSelected] = useState<string[]>(
    initialLogicalIds ?? candidates.map((c) => c.logicalCaseId)
  );
  const [confirmedHash, setConfirmedHash] = useState<string | null>(null);

  const caseIds = candidates.filter((c) => selected.includes(c.logicalCaseId)).map((c) => c.id);

  // a preview only counts for exactly the cases selected now
  const preview = previewMutation.data;
  const previewIsCurrent =
    preview !== undefined &&
    preview.cases.length === caseIds.length &&
    preview.cases.every((c) => caseIds.includes(c.id));
  const confirmed = previewIsCurrent && preview.bundleHash !== null && confirmedHash === preview.bundleHash;

  function toggle(logicalId: string) {
    setSelected((list) => (list.includes(logicalId) ? list.filter((id) => id !== logicalId) : [...list, logicalId]));
    createRunMutation.reset();
  }

  async function approveAndRun() {
    if (!previewIsCurrent || !preview.bundleHash || createRunMutation.isPending) return;
    try {
      const run = await createRunMutation.mutateAsync({ caseIds, bundleHash: preview.bundleHash });
      router.push(`/websites/${websiteId}/runs/${run.id}`);
    } catch {
      // the error is shown below the button
    }
  }

  return (
    <section className="rounded-3xl border border-hero/10 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-hero">{title}</h2>
      <p className="mt-1 text-sm text-hero-muted">{description}</p>

      <fieldset className="mt-4 space-y-2">
        <legend className="text-sm font-medium text-hero">Cases to run</legend>
        {candidates.map((c) => (
          <label key={c.logicalCaseId} className="flex items-start gap-3 text-sm text-hero">
            <input
              type="checkbox"
              checked={selected.includes(c.logicalCaseId)}
              onChange={() => toggle(c.logicalCaseId)}
              disabled={createRunMutation.isPending}
              className="mt-1"
            />
            <span>
              {c.purpose} <span className="text-xs text-hero-muted">· version {c.versionNo}</span>
              {c.validation && !c.validation.ok && (
                <span className="ml-2 text-xs text-red-700">code has {c.validation.errors.length} problem(s)</span>
              )}
            </span>
          </label>
        ))}
      </fieldset>

      <button
        type="button"
        disabled={caseIds.length === 0 || previewMutation.isPending || createRunMutation.isPending}
        onClick={() => previewMutation.mutate(caseIds)}
        className="site-link mt-4 rounded-full border border-hero/20 px-5 py-2 text-sm font-medium text-hero hover:bg-hero/5 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {previewMutation.isPending ? "Checking…" : previewIsCurrent ? "Check again" : "Review run"}
      </button>

      {previewMutation.error && (
        <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {previewMutation.error.message}
        </p>
      )}

      {previewIsCurrent && !preview.canRun && (
        <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <p className="font-medium">These cases can&apos;t run yet:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {preview.cases.filter((c) => !c.ok).map((c) => (
              <li key={c.id}>{c.purpose}: {c.problems.join("; ")}</li>
            ))}
          </ul>
        </div>
      )}

      {previewIsCurrent && preview.canRun && preview.bundleHash && (
        <div className="mt-4 space-y-3 rounded-2xl border border-green-200 bg-green-50/50 p-4 text-sm text-hero">
          <p>
            ✓ All {preview.cases.length} case(s) passed the checks (syntax, step bindings, locators). This exact code
            bundle will run, one case after another, in a visible browser:
          </p>
          <ul className="list-disc pl-5 text-hero-muted">
            {preview.cases.map((c) => <li key={c.id}>{c.purpose} · version {c.versionNo}</li>)}
          </ul>
          <p className="text-xs text-hero-muted">
            Bundle SHA-256: <code className="break-all text-hero">{preview.bundleHash}</code>
            <br />If any code changes after this, the hash changes and the run needs a new approval.
          </p>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmedHash(e.target.checked ? preview.bundleHash : null)}
              className="mt-1"
            />
            <span>I reviewed the code of these cases and approve running this exact bundle.</span>
          </label>
          <button
            type="button"
            disabled={!confirmed || createRunMutation.isPending}
            onClick={approveAndRun}
            className="site-link rounded-full bg-hero px-6 py-2.5 font-medium text-site-surface transition-colors hover:bg-hero-blue disabled:cursor-not-allowed disabled:opacity-50"
          >
            {createRunMutation.isPending ? "Starting…" : "Approve and run"}
          </button>
        </div>
      )}

      {createRunMutation.error && (
        <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {createRunMutation.error.message}
        </p>
      )}
    </section>
  );
}
