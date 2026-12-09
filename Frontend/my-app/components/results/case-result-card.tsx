"use client";

import EvidenceViewer from "@/components/results/evidence-viewer";
import StatusBadge from "@/components/results/status-badge";
import { formatDuration } from "@/lib/formatters";
import type { TestResult } from "@/lib/runs";

const STEP_ICON: Record<string, string> = { passed: "✓", failed: "✗", error: "!", skipped: "–", untested: "–" };

export default function CaseResultCard({ result }: { result: TestResult }) {
  const finished = !["pending", "running"].includes(result.status);

  return (
    <article aria-labelledby={"result-" + result.id} className="rounded-3xl border border-hero/10 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id={"result-" + result.id} className="text-lg font-semibold text-hero">{result.purpose}</h3>
          <p className="text-xs text-hero-muted">
            Version {result.versionNo} (revision #{result.testCaseId}) · {formatDuration(result.durationMs)}
          </p>
        </div>
        <StatusBadge status={result.status} />
      </div>

      {result.actualResult && <p className="mt-3 text-sm text-hero">{result.actualResult}</p>}

      {result.status === "error" && (
        <p className="mt-1 text-xs text-hero-muted">
          Error = the test could not do a step (e.g. an element to click was not found), as opposed to a failed check.
        </p>
      )}

      {result.errorMessage && (
        <pre className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
          {result.errorMessage}
        </pre>
      )}

      {result.steps.length > 0 && (
        <ol className="mt-4 space-y-1 text-sm">
          {result.steps.map((step, i) => (
            <li key={i} className="flex gap-2">
              <span aria-hidden className={step.status === "passed" ? "text-green-700" : step.status === "failed" || step.status === "error" ? "text-red-700" : "text-hero-muted"}>
                {STEP_ICON[step.status] ?? "·"}
              </span>
              <span className="text-hero">
                <span className="font-medium">{step.keyword}</span> {step.name}
                <span className="text-xs text-hero-muted"> · {step.status} · {formatDuration(step.durationMs)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}

      {finished && (
        <div className="mt-4">
          <EvidenceViewer result={result} />
        </div>
      )}

      {result.logTail && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer text-hero-muted">Runner log</summary>
          <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-xl bg-hero px-4 py-3 text-site-surface">{result.logTail}</pre>
        </details>
      )}
    </article>
  );
}
