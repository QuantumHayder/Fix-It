"use client";

import { useState } from "react";
import { useCaseVersions, useRestoreVersion, useVersionDiff } from "@/hooks/api/use-test-cases";
import { formatDateTime } from "@/lib/formatters";
import type { TestCase, TestCaseVersion } from "@/lib/test-cases";

const STATUS_LABEL = { proposed: "waiting for review", approved: "approved", declined: "declined" };

type Props = {
  testCase: TestCase; // the latest revision
  snapshotId: number;
};

// Every revision of one case: compare two of them, or restore an older one.
// Nothing is deleted: a restore adds a new revision on top.
export default function VersionHistory({ testCase, snapshotId }: Props) {
  const [open, setOpen] = useState(false);
  // only load the history once the tester opens it
  const versionsQuery = useCaseVersions(snapshotId, testCase.id, open);

  if (testCase.versionNo === 1) return null; // nothing to compare yet

  return (
    <details
      className="mt-6 border-t border-hero/10 pt-5"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold text-hero">
        Version history ({testCase.versionNo} versions)
      </summary>

      <div className="mt-3">
        {versionsQuery.isPending ? (
          <p className="text-sm text-hero-muted">Loading versions…</p>
        ) : versionsQuery.error ? (
          <p role="alert" className="text-sm text-red-700">{versionsQuery.error.message}</p>
        ) : (
          // key: start again from "previous vs current" when a new revision arrives
          <HistoryBody key={testCase.id} versions={versionsQuery.data} snapshotId={snapshotId} />
        )}
      </div>
    </details>
  );
}

function HistoryBody({ versions, snapshotId }: { versions: TestCaseVersion[]; snapshotId: number }) {
  // newest first, so [0] is the current version and [1] the one before it
  const [fromId, setFromId] = useState<number>(versions[1]?.id ?? versions[0].id);
  const [toId, setToId] = useState<number>(versions[0].id);
  const restoreMutation = useRestoreVersion(snapshotId);

  function restore(version: TestCaseVersion) {
    const ok = window.confirm(
      `Restore version ${version.versionNo}? It is copied into a new version; no history is lost. ` +
        "If it tests something different from the current version, the case needs your approval again."
    );
    if (ok) restoreMutation.mutate(version.id);
  }

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-hero/10 rounded-2xl border border-hero/10 text-sm">
        {versions.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
            <div>
              <span className="font-medium text-hero">Version {v.versionNo}</span>
              {v.isLatest && <span className="ml-2 rounded-full bg-hero/10 px-2 py-0.5 text-xs text-hero">current</span>}
              <p className="text-xs text-hero-muted">
                {formatDateTime(v.createdAt)} · {STATUS_LABEL[v.status]} · {v.hasCode ? "has code" : "no code"}
              </p>
            </div>
            {!v.isLatest && (
              <button
                type="button"
                disabled={restoreMutation.isPending}
                onClick={() => restore(v)}
                className="site-link rounded-full border border-hero/20 px-4 py-1.5 text-xs font-medium text-hero hover:bg-hero/5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {restoreMutation.isPending && restoreMutation.variables === v.id ? "Restoring…" : "Restore"}
              </button>
            )}
          </li>
        ))}
      </ul>

      {restoreMutation.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {restoreMutation.error.message}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm text-hero">
        <span>Compare</span>
        <VersionSelect label="Older version" versions={versions} value={fromId} onChange={setFromId} />
        <span>with</span>
        <VersionSelect label="Newer version" versions={versions} value={toId} onChange={setToId} />
      </div>

      <DiffView snapshotId={snapshotId} fromId={fromId} toId={toId} />
    </div>
  );
}

type SelectProps = {
  label: string;
  versions: TestCaseVersion[];
  value: number;
  onChange: (id: number) => void;
};

function VersionSelect({ label, versions, value, onChange }: SelectProps) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="rounded-full border border-hero/20 bg-white px-3 py-1 text-sm"
    >
      {versions.map((v) => (
        <option key={v.id} value={v.id}>
          Version {v.versionNo}{v.isLatest ? " (current)" : ""}
        </option>
      ))}
    </select>
  );
}

function DiffView({ snapshotId, fromId, toId }: { snapshotId: number; fromId: number; toId: number }) {
  const diffQuery = useVersionDiff(snapshotId, fromId, toId);

  if (fromId === toId) {
    return <p className="text-sm text-hero-muted">Pick two different versions to compare.</p>;
  }
  if (diffQuery.isPending) return <p className="text-sm text-hero-muted">Loading diff…</p>;
  if (diffQuery.error) return <p role="alert" className="text-sm text-red-700">{diffQuery.error.message}</p>;
  if (diffQuery.data.changes.length === 0) {
    return <p className="text-sm text-hero-muted">These two versions are identical.</p>;
  }

  return (
    <div className="space-y-3">
      {diffQuery.data.changes.map((change) => (
        <div key={change.field}>
          <h5 className="text-sm font-semibold text-hero">{change.field}</h5>
          <pre className="mt-1 overflow-x-auto rounded-xl border border-hero/10 bg-white py-2 text-xs leading-relaxed">
            {change.diff.split("\n").map((line, i) => (
              <div key={i} className={"px-4 " + lineStyle(line)}>{line || " "}</div>
            ))}
          </pre>
        </div>
      ))}
    </div>
  );
}

// unified diff: "+" added, "-" removed, "@@" position header, "---"/"+++" file names
function lineStyle(line: string) {
  if (line.startsWith("+++") || line.startsWith("---")) return "text-hero-muted";
  if (line.startsWith("@@")) return "bg-hero/5 text-hero-blue";
  if (line.startsWith("+")) return "bg-green-50 text-green-800";
  if (line.startsWith("-")) return "bg-red-50 text-red-800";
  return "text-hero";
}
