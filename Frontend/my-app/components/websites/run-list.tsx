"use client";

import Link from "next/link";
import StatusBadge from "@/components/results/status-badge";
import { useWebsiteRuns } from "@/hooks/api/use-runs";
import { formatDateTime } from "@/lib/formatters";
import { formatPassRate } from "@/lib/runs";

// Website history: every test run, newest first
export default function RunList({ websiteId }: { websiteId: number }) {
  const runsQuery = useWebsiteRuns(websiteId);

  return (
    <section className="rounded-3xl border border-hero/10 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-hero">Test runs</h2>

      {runsQuery.isPending && <p className="mt-3 text-sm text-hero-muted">Loading…</p>}
      {runsQuery.error && <p role="alert" className="mt-3 text-sm text-red-700">{runsQuery.error.message}</p>}
      {runsQuery.data?.length === 0 && (
        <p className="mt-3 text-sm text-hero-muted">No runs yet. Approve test cases and their code to run them.</p>
      )}

      <ul className="mt-3 divide-y divide-hero/10">
        {runsQuery.data?.map((run) => (
          <li key={run.id}>
            <Link
              href={`/websites/${websiteId}/runs/${run.id}`}
              className="site-link flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-3 hover:bg-hero/5"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-hero">
                  Run #{run.id} · pass rate {formatPassRate(run.passRate)}
                </p>
                <p className="text-xs text-hero-muted">
                  {formatDateTime(run.createdAt)} · {run.counts.passed} passed · {run.counts.failed} failed ·{" "}
                  {run.counts.error} error · inspection #{run.snapshotId}
                </p>
              </div>
              <StatusBadge status={run.status} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
