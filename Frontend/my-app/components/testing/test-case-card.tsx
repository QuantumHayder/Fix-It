"use client";

import { useState } from "react";
import ApprovalControls from "@/components/testing/approval-controls";
import CaseEditForm from "@/components/testing/case-edit-form";
import CodeReviewPanel from "@/components/testing/code-review-panel";
import VersionHistory from "@/components/testing/version-history";
import { useGenerateCode } from "@/hooks/api/use-test-cases";
import { formatDuration, formatTokens } from "@/lib/formatters";
import type { CaseStatus, TestCase } from "@/lib/test-cases";

const STATUS_STYLE: Record<CaseStatus, { label: string; className: string }> = {
  proposed: { label: "Waiting for review", className: "bg-hero-orange/10 text-hero-orange" },
  approved: { label: "Approved", className: "bg-green-50 text-green-800" },
  declined: { label: "Declined", className: "bg-red-50 text-red-800" },
};

type Props = {
  testCase: TestCase;
  number: number; // position in the list, 1-based
  snapshotId: number;
  model: string; // "" = backend default
  nameOf: (elementId: number) => string;
  onDecide: (decision: "approve" | "decline") => void;
  pending: boolean;
  approveBlockedReason: string | null; // e.g. open questions from the assistant
};

export default function TestCaseCard(props: Props) {
  const { testCase, number, snapshotId, model, nameOf, onDecide, pending, approveBlockedReason } = props;
  const [editing, setEditing] = useState(false);
  const status = STATUS_STYLE[testCase.status];
  const showCode = testCase.status === "approved" && !editing;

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

      {editing ? (
        <CaseEditForm testCase={testCase} snapshotId={snapshotId} onClose={() => setEditing(false)} />
      ) : (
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

        {/* once code exists, the Gherkin is edited in the code section below */}
        {!(showCode && testCase.hasCode) && (
          <div>
            <h4 className="text-sm font-semibold text-hero">Gherkin</h4>
            <pre className="mt-1 overflow-x-auto rounded-xl bg-hero px-4 py-3 text-xs leading-relaxed text-site-surface">
              <code>{testCase.gherkinCode}</code>
            </pre>
          </div>
        )}
      </div>
      )}

      {!editing && (
        <div className="mt-5">
          <ApprovalControls
            status={testCase.status}
            onDecide={onDecide}
            onEdit={() => setEditing(true)}
            pending={pending}
            approveBlockedReason={approveBlockedReason}
          />
        </div>
      )}

      {showCode && <CodeSection testCase={testCase} snapshotId={snapshotId} model={model} />}

      <VersionHistory testCase={testCase} snapshotId={snapshotId} />
    </article>
  );
}

function CodeSection({ testCase, snapshotId, model }: { testCase: TestCase; snapshotId: number; model: string }) {
  // lives here (not in the panel) so the call info stays after a new revision arrives
  const generateMutation = useGenerateCode(snapshotId);
  const generate = () => generateMutation.mutate({ caseId: testCase.id, model: model || null });
  const result = generateMutation.data;

  return (
    <section aria-label="Test code" className="mt-6 space-y-3 border-t border-hero/10 pt-5">
      <h4 className="font-semibold text-hero">Test code (behave + Playwright, page object model)</h4>

      {!testCase.hasCode && (
        <div className="space-y-2">
          <p className="text-sm text-hero-muted">
            The model writes the step definitions; the page object is built from the inspected locators.
          </p>
          <button
            type="button"
            disabled={generateMutation.isPending}
            onClick={generate}
            className="site-link rounded-full bg-hero px-5 py-2 text-sm font-medium text-site-surface transition-colors hover:bg-hero-blue disabled:cursor-wait disabled:opacity-60"
          >
            {generateMutation.isPending ? "Generating code…" : "Generate code"}
          </button>
        </div>
      )}

      {generateMutation.isPending && (
        <p role="status" className="text-sm text-hero-muted">
          Waiting for the model. If the first answer fails the checks, it gets one more try.
        </p>
      )}

      {generateMutation.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {generateMutation.error.message}
        </p>
      )}

      {result && (
        <div className="space-y-1 rounded-xl bg-hero/5 px-4 py-2 text-xs text-hero-muted">
          {result.calls.map((call, i) => (
            <p key={call.id}>
              {i === 0 ? "Generated" : "Fixed after failed checks"} · {call.modelName} ·{" "}
              {formatTokens(call.inputTokens)} in / {formatTokens(call.outputTokens)} out tokens ({call.tokenCountSource}) ·{" "}
              {formatDuration(call.durationMs)}
              {call.status !== "success" && " · " + call.status}
            </p>
          ))}
          {result.skippedElements.length > 0 && (
            <p>Not in the page object (no unique locator): {result.skippedElements.join(", ")}</p>
          )}
        </div>
      )}

      {testCase.hasCode && (
        <CodeReviewPanel
          key={testCase.id}
          testCase={testCase}
          snapshotId={snapshotId}
          onRegenerate={generate}
          regenerating={generateMutation.isPending}
        />
      )}
    </section>
  );
}
