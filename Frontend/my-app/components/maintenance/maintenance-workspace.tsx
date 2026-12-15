"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import RepairCard from "@/components/maintenance/repair-card";
import { useMaintenance } from "@/hooks/api/use-maintenance";
import { useSnapshot } from "@/hooks/api/use-snapshots";
import { ELEMENT_STATUS_STYLE } from "@/components/maintenance/status-styles";
import type { ElementChange, Maintenance } from "@/lib/maintenance";

// Loads the rescan from the URL, then compares it with the inspection before it.
export default function MaintenanceWorkspace() {
  const params = useParams<{ websiteId: string; snapshotId: string }>();
  const websiteId = Number(params.websiteId);
  const snapshotId = Number(params.snapshotId);
  const snapshotQuery = useSnapshot(snapshotId);
  const belongs = snapshotQuery.data?.websiteId === websiteId;
  const maintenanceQuery = useMaintenance(snapshotId, belongs && snapshotQuery.data?.previousSnapshotId != null);

  if (!Number.isInteger(snapshotId) || snapshotId <= 0) {
    return <p role="alert" className="text-red-700">This link is not valid.</p>;
  }
  if (snapshotQuery.isPending) return <p className="text-sm text-hero-muted">Loading inspection…</p>;
  if (snapshotQuery.error) return <p role="alert" className="text-red-700">{snapshotQuery.error.message}</p>;
  if (!belongs) return <p role="alert" className="text-red-700">Snapshot not found for this website.</p>;
  if (snapshotQuery.data.previousSnapshotId === null) {
    return (
      <p className="rounded-3xl border border-dashed border-hero/20 p-6 text-sm text-hero-muted">
        This is the first inspection of this page, so there is nothing to compare with. Use &quot;Rescan page&quot; on
        the test cases page after the website changed.
      </p>
    );
  }
  if (maintenanceQuery.isPending) {
    return <p className="text-sm text-hero-muted">Comparing the two inspections…</p>;
  }
  if (maintenanceQuery.error) return <p role="alert" className="text-red-700">{maintenanceQuery.error.message}</p>;

  return <MaintenanceView websiteId={websiteId} maintenance={maintenanceQuery.data} />;
}

function MaintenanceView({ websiteId, maintenance }: { websiteId: number; maintenance: Maintenance }) {
  const { summary } = maintenance;
  const base = `/websites/${websiteId}/snapshots/`;

  return (
    <div className="space-y-6">
      <div>
        <Link href={base + maintenance.previousSnapshotId + "/test-cases"} className="site-link rounded text-sm text-hero-blue underline underline-offset-4">
          ← Back to the tests of inspection #{maintenance.previousSnapshotId}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-hero">
          Maintenance · inspection #{maintenance.previousSnapshotId} → #{maintenance.snapshotId}
        </h1>
        <p className="mt-1 break-all text-sm text-hero-muted">{maintenance.pageUrl}</p>
        <p className="mt-2 max-w-3xl text-sm text-hero">
          The rescan is compared with the earlier inspection. A repair only changes <strong>locators</strong> in the page
          object: steps, Gherkin and checks stay exactly the same, so a real change in behaviour still makes the test
          fail. You approve each repair (Gate 3), and running it needs a new run approval (Gate 2).
        </p>
      </div>

      <section aria-label="Changes on the page" className="rounded-3xl border border-hero/10 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-hero">What changed on the page</h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          {(["unchanged", "changed", "ambiguous", "missing"] as const).map((s) => (
            <div key={s} className={"rounded-xl px-3 py-2 " + ELEMENT_STATUS_STYLE[s].className}>
              <dt className="text-xs">{ELEMENT_STATUS_STYLE[s].label}</dt>
              <dd className="text-lg font-semibold">{summary[s] ?? 0}</dd>
            </div>
          ))}
          <div className="rounded-xl bg-hero/5 px-3 py-2 text-hero">
            <dt className="text-xs">New elements</dt>
            <dd className="text-lg font-semibold">{summary.added ?? 0}</dd>
          </div>
        </dl>

        {maintenance.elementChanges.length > 0 && (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-medium text-hero">
              Changed, ambiguous and missing elements ({maintenance.elementChanges.length})
            </summary>
            <ul className="mt-2 space-y-2">
              {maintenance.elementChanges.map((change) => <ElementChangeRow key={change.oldElementId} change={change} />)}
            </ul>
          </details>
        )}
        {maintenance.addedElements.length > 0 && (
          <details className="mt-2">
            <summary className="cursor-pointer text-sm font-medium text-hero">
              New elements ({maintenance.addedElements.length})
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-hero-muted">
              {maintenance.addedElements.map((a) => <li key={a.elementId}>{a.description}</li>)}
            </ul>
          </details>
        )}
      </section>

      <section aria-labelledby="repairs-heading" className="space-y-4">
        <h2 id="repairs-heading" className="text-lg font-semibold text-hero">Tests of inspection #{maintenance.previousSnapshotId}</h2>
        {maintenance.cases.length === 0 ? (
          <p className="rounded-3xl border border-dashed border-hero/20 p-6 text-sm text-hero-muted">
            No approved test with code is left on the earlier inspection (repaired tests move to this one).
          </p>
        ) : (
          maintenance.cases.map((c) => (
            <RepairCard key={c.caseId} caseRepair={c} snapshotId={maintenance.snapshotId} />
          ))
        )}
        <Link
          href={base + maintenance.snapshotId + "/test-cases"}
          className="site-link inline-block rounded-full border border-hero/20 px-5 py-2 text-sm font-medium text-hero hover:bg-hero/5"
        >
          Repaired tests and runs of inspection #{maintenance.snapshotId} →
        </Link>
      </section>
    </div>
  );
}

function ElementChangeRow({ change }: { change: ElementChange }) {
  const style = ELEMENT_STATUS_STYLE[change.status];
  return (
    <li className="rounded-xl border border-hero/10 px-4 py-2 text-sm">
      <span className={"mr-2 rounded-full px-2 py-0.5 text-xs " + style.className}>{style.label}</span>
      <span className="text-hero">{change.oldDescription}</span>
      {change.newLocator && (
        <p className="mt-1 break-all font-mono text-xs text-hero-muted">
          {change.oldLocator} → {change.newLocator}
        </p>
      )}
      {change.note && <p className="mt-1 text-xs text-red-800">{change.note}</p>}
    </li>
  );
}
