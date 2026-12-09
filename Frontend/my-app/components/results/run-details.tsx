"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import CaseResultCard from "@/components/results/case-result-card";
import RunSummary from "@/components/results/run-summary";
import RunApproval from "@/components/testing/run-approval";
import { useRun } from "@/hooks/api/use-runs";
import { useTestCases } from "@/hooks/api/use-test-cases";
import type { RunDetail } from "@/lib/runs";

// Loads the run from the URL and keeps polling while it runs.
export default function RunDetails() {
  const params = useParams<{ websiteId: string; runId: string }>();
  const websiteId = Number(params.websiteId);
  const runId = Number(params.runId);
  const runQuery = useRun(runId);

  if (!Number.isInteger(runId) || runId <= 0) {
    return <p role="alert" className="text-red-700">This run link is not valid.</p>;
  }
  if (runQuery.isPending) {
    return <p className="text-sm text-hero-muted">Loading run…</p>;
  }
  if (runQuery.error) {
    return <p role="alert" className="text-red-700">{runQuery.error.message}</p>;
  }
  if (runQuery.data.websiteId !== websiteId) {
    return <p role="alert" className="text-red-700">Run not found for this website.</p>;
  }

  return <RunView run={runQuery.data} />;
}

function RunView({ run }: { run: RunDetail }) {
  const testCasesHref = `/websites/${run.websiteId}/snapshots/${run.snapshotId}/test-cases`;

  return (
    <div className="space-y-6">
      <div>
        <Link href={"/websites/" + run.websiteId} className="site-link rounded text-sm text-hero-blue underline underline-offset-4">
          ← Back to website
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-hero">Test run #{run.id}</h1>
        <p className="mt-1 break-all text-sm text-hero-muted">
          {run.pageUrl} · inspection #{run.snapshotId}
        </p>
      </div>

      <RunSummary run={run} />

      <section aria-label="Results" className="space-y-4">
        {run.results.map((result) => <CaseResultCard key={result.id} result={result} />)}
      </section>

      {!run.isActive && (
        <>
          <p className="text-sm text-hero-muted">
            A result looks wrong?{" "}
            <Link href={testCasesHref} className="text-hero-blue underline underline-offset-4">
              Revise the cases or their code
            </Link>
            , then run again below. Every rerun needs a new approval.
          </p>
          <Rerun run={run} />
        </>
      )}
    </div>
  );
}

function Rerun({ run }: { run: RunDetail }) {
  const casesQuery = useTestCases(run.snapshotId);
  if (!casesQuery.data) return null;

  const candidates = casesQuery.data.filter((c) => c.status === "approved" && c.hasCode);
  if (candidates.length === 0) return null;

  // the cases of this run that still exist as approved cases
  const runCases = run.results.map((r) => r.logicalCaseId).filter((id) => candidates.some((c) => c.logicalCaseId === id));

  return (
    <RunApproval
      snapshotId={run.snapshotId}
      websiteId={run.websiteId}
      candidates={candidates}
      initialLogicalIds={runCases}
      title="Run again"
      description="Uses the latest version of each case. Review the bundle and approve it again to start a new run."
    />
  );
}
