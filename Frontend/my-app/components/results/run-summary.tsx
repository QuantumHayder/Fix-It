import StatusBadge from "@/components/results/status-badge";
import { formatDateTime, formatDuration } from "@/lib/formatters";
import { formatPassRate, type RunDetail } from "@/lib/runs";

export default function RunSummary({ run }: { run: RunDetail }) {
  const total = run.results.length;
  const done = total - run.counts.waiting;
  const durationMs =
    run.startedAt && run.finishedAt ? new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime() : null;

  return (
    <section aria-label="Run summary" className="rounded-3xl border border-hero/10 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={run.status} />
        {run.isActive && (
          <p role="status" className="text-sm text-hero-muted">
            {done} of {total} cases done. The browser opens on your screen for each case.
          </p>
        )}
      </div>

      {run.errorMessage && (
        <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {run.errorMessage}
        </p>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4 lg:grid-cols-7">
        <Metric label="Pass rate" value={formatPassRate(run.passRate)} />
        <Metric label="Passed" value={run.counts.passed} />
        <Metric label="Failed" value={run.counts.failed} />
        <Metric label="Error" value={run.counts.error} />
        <Metric label="Skipped" value={run.counts.skipped} />
        <Metric label="Cancelled" value={run.counts.cancelled} />
        <Metric label="Duration" value={formatDuration(durationMs)} />
      </dl>
      <p className="mt-2 text-xs text-hero-muted">Pass rate = passed / (passed + failed). Errors and skips are counted separately.</p>

      <p className="mt-4 text-xs text-hero-muted">
        Approved by {run.approvedBy} on {formatDateTime(run.approvedAt)} · bundle SHA-256{" "}
        <code className="break-all text-hero">{run.bundleHash}</code>
      </p>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-hero/5 px-3 py-2">
      <dt className="text-xs text-hero-muted">{label}</dt>
      <dd className="font-semibold text-hero">{value}</dd>
    </div>
  );
}
