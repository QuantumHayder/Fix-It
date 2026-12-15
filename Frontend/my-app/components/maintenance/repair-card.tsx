"use client";

import { useState } from "react";
import DiffLines from "@/components/testing/diff-lines";
import { useApplyRepair, usePreviewRepair } from "@/hooks/api/use-maintenance";
import type { Candidate, CaseRepair, CaseRepairStatus, MemberRepair, RepairChoices } from "@/lib/maintenance";
import { ELEMENT_STATUS_STYLE } from "@/components/maintenance/status-styles";

const CASE_STATUS: Record<CaseRepairStatus, { label: string; className: string }> = {
  unchanged: { label: "No locator change needed", className: "bg-green-50 text-green-800" },
  repairable: { label: "Repair proposed", className: "bg-hero-orange/10 text-hero-orange" },
  needs_choice: { label: "Your choice needed", className: "bg-purple-50 text-purple-800" },
  blocked: { label: "Can't be repaired", className: "bg-red-50 text-red-800" },
};

type Props = { caseRepair: CaseRepair; snapshotId: number };

// One test of the earlier inspection: evidence per element, the tester's choices
// for ambiguous matches, the exact page object diff, and the Gate 3 approval.
export default function RepairCard({ caseRepair, snapshotId }: Props) {
  const previewMutation = usePreviewRepair(snapshotId);
  const applyMutation = useApplyRepair(snapshotId);
  const [choices, setChoices] = useState<RepairChoices>({});
  const status = CASE_STATUS[caseRepair.status];

  // members the steps use are what matter; the rest are left out if they can't be matched
  const used = caseRepair.repairs.filter((r) => r.usedBySteps);
  const ambiguous = used.filter((r) => r.status === "ambiguous" && r.oldElementId !== null && r.candidates.some((c) => c.usable));
  const allChosen = ambiguous.every((r) => choices[r.oldElementId as number] !== undefined);
  const preview = previewMutation.data;
  const busy = previewMutation.isPending || applyMutation.isPending;

  function choose(oldElementId: number, newElementId: number) {
    setChoices((c) => ({ ...c, [oldElementId]: newElementId }));
    previewMutation.reset(); // the old preview no longer matches the choices
  }

  function apply() {
    const ok = window.confirm(
      "Apply this locator repair? It creates a new version of the test on the rescanned inspection. " +
        "Steps and checks stay the same. Running it needs a new run approval."
    );
    if (ok) applyMutation.mutate({ caseId: caseRepair.caseId, choices });
  }

  if (applyMutation.isSuccess) {
    return (
      <article className="rounded-3xl border border-green-200 bg-white p-6 shadow-sm">
        <h3 className="font-semibold text-hero">{caseRepair.purpose}</h3>
        <p role="status" className="mt-2 text-sm text-green-800">
          ✓ Repair applied: version {applyMutation.data.case.versionNo} now lives on inspection #{snapshotId}. Approve a
          run there to check it on the changed page.
        </p>
      </article>
    );
  }

  return (
    <article aria-label={caseRepair.purpose} className="rounded-3xl border border-hero/10 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="text-lg font-semibold text-hero">{caseRepair.purpose}</h3>
        <span className={"rounded-full px-3 py-1 text-xs font-medium " + status.className}>{status.label}</span>
      </div>
      <p className="mt-1 text-xs text-hero-muted">Version {caseRepair.versionNo}</p>

      <ul className="mt-4 space-y-3">
        {used.map((r) => (
          <MemberRow
            key={r.member}
            repair={r}
            chosenId={r.oldElementId !== null ? choices[r.oldElementId] : undefined}
            onChoose={(id) => r.oldElementId !== null && choose(r.oldElementId, id)}
            disabled={busy}
          />
        ))}
      </ul>

      {caseRepair.status === "blocked" ? (
        <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          An element this test uses is gone from the page, so changing a locator can&apos;t fix it. Run the test to see
          the failure, or review what the test case should check.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          <button
            type="button"
            disabled={busy || !allChosen}
            onClick={() => previewMutation.mutate({ caseId: caseRepair.caseId, choices })}
            className="site-link rounded-full border border-hero/20 px-5 py-2 text-sm font-medium text-hero hover:bg-hero/5 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {previewMutation.isPending ? "Preparing…" : "Show the exact change"}
          </button>
          {!allChosen && <p className="text-xs text-purple-800">Choose an element for every ambiguous match first.</p>}

          {previewMutation.error && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {previewMutation.error.message}
            </p>
          )}

          {preview && (
            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-hero">Page object change (steps and Gherkin are not changed)</h4>
              {preview.diff ? <DiffLines diff={preview.diff} /> : <p className="text-sm text-hero-muted">No change.</p>}
              {preview.validation.ok ? (
                <p className="text-sm text-green-800">✓ The unchanged step code passes every check against the new page.</p>
              ) : (
                <ul className="list-disc space-y-1 rounded-xl border border-red-200 bg-red-50 py-3 pl-8 pr-4 text-sm text-red-800">
                  {preview.validation.errors.map((e) => <li key={e}>{e}</li>)}
                </ul>
              )}

              {applyMutation.error && (
                <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  {applyMutation.error.message}
                </p>
              )}

              <button
                type="button"
                disabled={busy || !preview.canApply}
                onClick={apply}
                className="site-link rounded-full bg-green-700 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {applyMutation.isPending
                  ? "Applying…"
                  : caseRepair.status === "unchanged"
                    ? "Move to the new inspection"
                    : "Approve and apply repair"}
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

type MemberRowProps = {
  repair: MemberRepair;
  chosenId: number | undefined;
  onChoose: (newElementId: number) => void;
  disabled: boolean;
};

function MemberRow({ repair, chosenId, onChoose, disabled }: MemberRowProps) {
  const style = ELEMENT_STATUS_STYLE[repair.status];
  const proposed = repair.candidates.find((c) => c.elementId === repair.chosenElementId);
  const choosable = repair.status === "ambiguous" ? repair.candidates.filter((c) => c.usable) : [];

  return (
    <li className="rounded-xl border border-hero/10 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className={"rounded-full px-2 py-0.5 text-xs " + style.className}>{style.label}</span>
        <code className="text-xs text-hero">context.po.{repair.member}</code>
        <span className="text-hero-muted">· {repair.oldDescription}</span>
      </div>

      {repair.status === "changed" && proposed && (
        <>
          <p className="mt-2 break-all font-mono text-xs">
            <span className="text-red-800">{repair.oldLocator}</span>
            <br />
            <span className="text-green-800">{repair.newLocator}</span>
          </p>
          <Evidence candidate={proposed} />
        </>
      )}

      {choosable.length > 0 && (
        <fieldset className="mt-2 space-y-2" disabled={disabled}>
          <legend className="text-xs font-medium text-purple-800">
            Which element on the new page is &quot;{repair.oldDescription}&quot;?
          </legend>
          {choosable.map((c) => (
            <label key={c.elementId} className="flex items-start gap-2 rounded-lg bg-hero/5 px-3 py-2">
              <input
                type="radio"
                name={"choice-" + repair.member}
                className="mt-1"
                checked={chosenId === c.elementId}
                onChange={() => onChoose(c.elementId)}
              />
              <span>
                <span className="text-hero">{c.description}</span>
                <span className="block break-all font-mono text-xs text-hero-muted">{c.locator}</span>
                <Evidence candidate={c} />
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {repair.problem && repair.status !== "ambiguous" && <p className="mt-2 text-xs text-red-800">{repair.problem}</p>}
    </li>
  );
}

// Why a candidate is (or isn't) the same element
function Evidence({ candidate }: { candidate: Candidate }) {
  return (
    <ul className="mt-1 space-y-0.5 text-xs">
      {candidate.supporting.map((s) => <li key={s} className="text-green-800">+ {s}</li>)}
      {candidate.conflicting.map((s) => <li key={s} className="text-red-800">− {s}</li>)}
    </ul>
  );
}
