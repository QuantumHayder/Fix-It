"use client";

import ApprovalControls from "@/components/testing/approval-controls";
import type { CaseStatus, TestCase } from "@/lib/test-cases";

const STATUS_STYLE: Record<CaseStatus, { label: string; className: string }> = {
  proposed: { label: "Waiting for review", className: "bg-hero-orange/10 text-hero-orange" },
  approved: { label: "Approved", className: "bg-green-50 text-green-800" },
  declined: { label: "Declined", className: "bg-red-50 text-red-800" },
};

type Props = {
  testCase: TestCase;
  number: number; // position in the list, 1-based
  nameOf: (elementId: number) => string;
  onDecide: (decision: "approve" | "decline") => void;
  pending: boolean;
};

export default function TestCaseCard({ testCase, number, nameOf, onDecide, pending }: Props) {
  const status = STATUS_STYLE[testCase.status];

  return (
    <article
      aria-labelledby={"case-" + testCase.id}
      className={
        "rounded-3xl border bg-white p-6 shadow-sm " +
        (testCase.status === "declined" ? "border-red-200 opacity-75" : "border-hero/10")
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 id={"case-" + testCase.id} className="text-lg font-semibold text-hero">
          {number}. {testCase.purpose}
        </h3>
        <span className={"rounded-full px-3 py-1 text-xs font-medium " + status.className}>
          {status.label}
        </span>
      </div>
      <p className="mt-1 text-xs text-hero-muted">
        Version {testCase.versionNo} · uses {testCase.elementIds.map(nameOf).join(", ")}
      </p>

      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 text-sm text-hero">
          <div>
            <h4 className="font-semibold">Steps</h4>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-hero-muted">
              {testCase.steps.map((step, i) => <li key={i}>{step}</li>)}
            </ol>
          </div>
          <div>
            <h4 className="font-semibold">Expected result</h4>
            <p className="mt-1 text-hero-muted">{testCase.expectedResult}</p>
          </div>
        </div>

        <div>
          <h4 className="text-sm font-semibold text-hero">Gherkin</h4>
          <pre className="mt-1 overflow-x-auto rounded-xl bg-hero px-4 py-3 text-xs leading-relaxed text-site-surface">
            <code>{testCase.gherkinCode}</code>
          </pre>
        </div>
      </div>

      <div className="mt-5">
        <ApprovalControls status={testCase.status} onDecide={onDecide} pending={pending} />
      </div>
    </article>
  );
}
