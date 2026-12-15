"use client";

import { useState } from "react";
import { useAddRequirement, useObserveLinks } from "@/hooks/api/use-snapshots";
import type { SnapshotDetail } from "@/lib/snapshots";

type Props = {
  snapshot: SnapshotDetail;
  selectedIds: number[]; // the current (maybe unsaved) selection
  requirementsText: string; // one requirement per line
  onAddRequirements: (lines: string[]) => void;
};

// Observes where the selected links lead (final URL, title, main heading), so
// expected results don't have to be guessed. The tester ticks the facts that
// describe CORRECT behaviour; only those become requirements.
export default function LinkDestinations({ snapshot, selectedIds, requirementsText, onAddRequirements }: Props) {
  const observeMutation = useObserveLinks(snapshot.id);
  // once the scope is saved, ticked facts are saved right away (this also works after test cases exist)
  const addMutation = useAddRequirement(snapshot.id);
  const [checked, setChecked] = useState<number[]>([]);
  const [added, setAdded] = useState(0);

  const selected = new Set(selectedIds);
  const selectedLinks = snapshot.elements.filter((el) => selected.has(el.id) && el.href);
  // stored observations of the links that are selected now
  const destinations = snapshot.linkDestinations.filter((d) => selected.has(d.elementId));
  const currentLines = new Set(requirementsText.split("\n").map((line) => line.trim()));
  const nameOf = new Map(snapshot.elements.map((el) => [el.id, el.displayName]));

  function toggle(elementId: number) {
    setAdded(0);
    setChecked((ids) => (ids.includes(elementId) ? ids.filter((id) => id !== elementId) : [...ids, elementId]));
  }

  async function addChecked() {
    const lines = destinations
      .filter((d) => checked.includes(d.elementId) && d.suggestedRequirement)
      .map((d) => d.suggestedRequirement as string)
      .filter((line) => !currentLines.has(line));
    if (snapshot.hasScope) {
      try {
        for (const line of lines) await addMutation.mutateAsync(line);
      } catch {
        return; // the error is shown below the button
      }
    }
    // also show them in the requirements box, so a later "Save scope" keeps them
    onAddRequirements(lines);
    setAdded(lines.length);
    setChecked([]);
  }

  return (
    <section aria-labelledby="links-heading" className="rounded-3xl border border-hero/10 bg-white p-6 shadow-sm">
      <h2 id="links-heading" className="text-lg font-semibold text-hero">Where do the selected links go?</h2>
      <p className="mt-1 text-sm text-hero-muted">
        The browser opens each selected link&apos;s page on this website and records its URL and title, so the
        expected results use real values instead of guesses. Links to other websites are not opened.
      </p>

      <button
        type="button"
        disabled={observeMutation.isPending || selectedLinks.length === 0}
        onClick={() => {
          setAdded(0);
          observeMutation.mutate(selectedLinks.map((el) => el.id));
        }}
        className="site-link mt-4 rounded-full bg-hero px-5 py-2 text-sm font-medium text-site-surface transition-colors hover:bg-hero-blue disabled:cursor-not-allowed disabled:opacity-60"
      >
        {observeMutation.isPending
          ? "Opening the pages…"
          : `Observe ${selectedLinks.length} selected link${selectedLinks.length === 1 ? "" : "s"}`}
      </button>
      {selectedLinks.length === 0 && (
        <p className="mt-2 text-xs text-hero-muted">Select at least one link in the element list.</p>
      )}

      {observeMutation.isPending && (
        <p role="status" className="mt-3 text-sm text-hero-muted">
          A browser window opens each page one after another. This takes a few seconds per page.
        </p>
      )}

      {observeMutation.error && (
        <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {observeMutation.error.message}
        </p>
      )}

      {observeMutation.data && observeMutation.data.skipped.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs text-hero-muted">
          {observeMutation.data.skipped.map((s) => (
            <li key={s.elementId}>Not opened: {nameOf.get(s.elementId) ?? "#" + s.elementId} ({s.reason})</li>
          ))}
        </ul>
      )}

      {destinations.length > 0 && (
        <div className="mt-5 space-y-3">
          <p className="text-sm text-hero">
            This is what the website does <strong>now</strong>. Tick only what is <strong>correct</strong> behaviour:
            those lines become requirements that the test cases must check.
          </p>

          <ul className="space-y-2">
            {destinations.map((d) => {
              const inRequirements = d.suggestedRequirement !== null && currentLines.has(d.suggestedRequirement);
              return (
                <li key={d.elementId} className="rounded-xl border border-hero/10 px-4 py-3 text-sm">
                  {d.suggestedRequirement ? (
                    <label className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        className="mt-1"
                        disabled={inRequirements}
                        checked={inRequirements || checked.includes(d.elementId)}
                        onChange={() => toggle(d.elementId)}
                      />
                      <span>
                        <span className="text-hero">{d.suggestedRequirement}</span>
                        {inRequirements && <span className="ml-2 text-xs text-green-700">✓ in requirements</span>}
                      </span>
                    </label>
                  ) : (
                    <p className="text-red-800">
                      &quot;{d.elementName}&quot; ({d.linkTarget}) could not be opened: {d.error}
                    </p>
                  )}
                  <p className="mt-1 pl-7 text-xs text-hero-muted">
                    Observed {new Date(d.observedAt).toLocaleString()}
                    {d.finalUrl && d.finalUrl !== d.linkTarget && ` · redirected from ${d.linkTarget}`}
                  </p>
                </li>
              );
            })}
          </ul>

          <button
            type="button"
            disabled={checked.length === 0 || addMutation.isPending}
            onClick={addChecked}
            className="site-link rounded-full border border-hero/20 px-5 py-2 text-sm font-medium text-hero hover:bg-hero/5 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {addMutation.isPending ? "Saving…" : `Add ${checked.length} ticked to requirements`}
          </button>
          {addMutation.error && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {addMutation.error.message}
            </p>
          )}
          {added > 0 && (
            <p role="status" className="text-sm text-green-800">
              Added {added} requirement{added === 1 ? "" : "s"}.{" "}
              {snapshot.hasScope ? "They are saved." : "Click \"Save scope\" to keep them."}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
