import type { ResultStatus, RunStatus } from "@/lib/runs";

const STYLES: Record<ResultStatus | RunStatus, string> = {
  passed: "bg-green-50 text-green-800",
  failed: "bg-red-50 text-red-800",
  error: "bg-hero-orange/10 text-hero-orange",
  skipped: "bg-hero/5 text-hero-muted",
  pending: "bg-hero/5 text-hero-muted",
  queued: "bg-hero/5 text-hero-muted",
  running: "bg-blue-50 text-hero-blue",
  completed: "bg-hero/5 text-hero",
  cancelled: "bg-hero/5 text-hero-muted",
};

export default function StatusBadge({ status }: { status: ResultStatus | RunStatus }) {
  return (
    <span className={"rounded-full px-3 py-1 text-xs font-medium capitalize " + STYLES[status]}>
      {status === "running" ? "Running…" : status}
    </span>
  );
}
