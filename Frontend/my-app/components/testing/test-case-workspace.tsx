"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import ClarificationPanel from "@/components/chat/clarification-panel";
import ModelSelector from "@/components/chat/model-selector";
import RescanButton from "@/components/maintenance/rescan-button";
import LlmUsagePanel from "@/components/llm/llm-usage-panel";
import RunApproval from "@/components/testing/run-approval";
import TestCaseCard from "@/components/testing/test-case-card";
import { useQuestions } from "@/hooks/api/use-chat";
import { useSnapshot } from "@/hooks/api/use-snapshots";
import {
  useGenerateCode,
  useGenerateTestCases,
  useReviewTestCase,
  useTestCases,
} from "@/hooks/api/use-test-cases";
import { formatDuration, formatTokens } from "@/lib/formatters";
import type { SnapshotDetail } from "@/lib/snapshots";
import { countByStatus } from "@/lib/test-cases";

// Loads the snapshot from the URL, then shows the case review screen.
export default function TestCaseWorkspace() {
  const params = useParams<{ websiteId: string; snapshotId: string }>();
  const websiteId = Number(params.websiteId);
  const snapshotId = Number(params.snapshotId);
  const snapshotQuery = useSnapshot(snapshotId);

  if (!Number.isInteger(snapshotId) || snapshotId <= 0) {
    return <p role="alert" className="text-red-700">This test case link is not valid.</p>;
  }
  if (snapshotQuery.isPending) {
    return <p className="text-sm text-hero-muted">Loading inspection…</p>;
  }
  if (snapshotQuery.error) {
    return <p role="alert" className="text-red-700">{snapshotQuery.error.message}</p>;
  }
  // the snapshot must belong to the website in the URL
  if (snapshotQuery.data.websiteId !== websiteId) {
    return <p role="alert" className="text-red-700">Snapshot not found for this website.</p>;
  }

  return <CaseReview key={snapshotQuery.data.id} snapshot={snapshotQuery.data} />;
}

function CaseReview({ snapshot }: { snapshot: SnapshotDetail }) {
  const casesQuery = useTestCases(snapshot.id);
  const generateMutation = useGenerateTestCases(snapshot.id);
  const reviewMutation = useReviewTestCase(snapshot.id);
  const questionsQuery = useQuestions(snapshot.id);
  const openQuestions = (questionsQuery.data ?? []).filter((q) => q.status === "open").length;
  // the backend refuses approval while questions are open; the buttons say so up front
  const approveBlockedReason =
    openQuestions > 0
      ? `Answer or skip the ${openQuestions} open question${openQuestions === 1 ? "" : "s"} above before approving.`
      : null;
  const [model, setModel] = useState("");

  const inspectHref = `/websites/${snapshot.websiteId}/snapshots/${snapshot.id}/inspect`;

  // element id -> name, so the cases show names the tester recognizes
  const names = new Map(snapshot.elements.map((el) => [el.id, el.displayName]));
  const nameOf = (id: number) => (names.get(id) ?? "element") + " (#" + id + ")";

  const cases = casesQuery.data ?? [];
  const counts = countByStatus(cases);
  const result = generateMutation.data;
  // the backend only generates a new batch once every proposal is reviewed
  const canGenerate = snapshot.hasScope && counts.proposed === 0 && !generateMutation.isPending;

  // approved cases that have no code yet, done one after another (one model at a time)
  const generateAllMutation = useGenerateCode(snapshot.id);
  const [progress, setProgress] = useState<string | null>(null);
  const waitingForCode = cases.filter((c) => c.status === "approved" && !c.hasCode);
  // approved cases with code can be run (the preview re-checks everything)
  const runnable = cases.filter((c) => c.status === "approved" && c.hasCode);

  async function generateAllCode() {
    const todo = [...waitingForCode];
    for (const [i, testCase] of todo.entries()) {
      setProgress(`Generating code ${i + 1} of ${todo.length}: ${testCase.purpose}…`);
      try {
        await generateAllMutation.mutateAsync({ caseId: testCase.id, model: model || null });
      } catch {
        break; // the error is shown below the button
      }
    }
    setProgress(null);
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href={inspectHref} className="site-link rounded text-sm text-hero-blue underline underline-offset-4">
          ← Back to inspection
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-hero">Test cases · Inspection #{snapshot.id}</h1>
        <p className="mt-1 break-all text-sm text-hero-muted">
          {snapshot.pageUrl} · {snapshot.testType ?? "no test type"} test · {snapshot.selectedElementIds.length} selected elements
        </p>
        {snapshot.testGoal && <p className="mt-1 text-sm text-hero">Goal: {snapshot.testGoal}</p>}
        <div className="mt-3 flex flex-wrap items-start gap-3">
          <RescanButton websiteId={snapshot.websiteId} pageUrl={snapshot.pageUrl} />
          {snapshot.previousSnapshotId !== null && (
            <Link
              href={`/websites/${snapshot.websiteId}/snapshots/${snapshot.id}/maintenance`}
              className="site-link rounded-full border border-hero/20 px-5 py-2 text-sm font-medium text-hero hover:bg-hero/5"
            >
              Compare with inspection #{snapshot.previousSnapshotId} →
            </Link>
          )}
        </div>
      </div>

      {!snapshot.hasScope ? (
        <p className="rounded-3xl border border-dashed border-hero/20 p-6 text-sm text-hero-muted">
          Save the scope (elements, test type and goal) on the{" "}
          <Link href={inspectHref} className="text-hero-blue underline underline-offset-4">inspection page</Link>{" "}
          before generating test cases.
        </p>
      ) : (
        <section className="rounded-3xl border border-hero/10 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-hero">Generate test cases</h2>
          <p className="mt-1 text-sm text-hero-muted">
            The local model proposes test cases with Gherkin scenarios, using only the selected elements and your requirements.
            Approve or decline each proposal.
          </p>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <ModelSelector value={model} onChange={setModel} disabled={generateMutation.isPending} />
            </div>
            <button
              type="button"
              disabled={!canGenerate}
              onClick={() => generateMutation.mutate(model || null)}
              className="site-link rounded-full bg-hero px-6 py-2.5 font-medium text-site-surface transition-colors hover:bg-hero-blue disabled:cursor-not-allowed disabled:opacity-60"
            >
              {generateMutation.isPending ? "Generating…" : cases.length > 0 ? "Generate more cases" : "Generate test cases"}
            </button>
          </div>

          {counts.proposed > 0 && !generateMutation.isPending && (
            <p className="mt-3 text-sm text-hero-muted">
              Review the {counts.proposed} waiting proposal{counts.proposed === 1 ? "" : "s"} before generating more.
            </p>
          )}

          {generateMutation.isPending && (
            <p role="status" className="mt-3 text-sm text-hero-muted">
              Waiting for the model. This can take a minute, longer on the first call while the model loads.
            </p>
          )}

          {generateMutation.error && (
            <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {generateMutation.error.message}
            </p>
          )}

          {result && (
            <div className="mt-4 space-y-3 text-sm">
              <p className="rounded-xl bg-hero/5 px-4 py-2 text-xs text-hero-muted">
                {result.cases.length} new case{result.cases.length === 1 ? "" : "s"} · {result.call.modelName} ·{" "}
                {formatTokens(result.call.inputTokens)} in / {formatTokens(result.call.outputTokens)} out tokens
                ({result.call.tokenCountSource}) · {formatDuration(result.call.durationMs)}
              </p>

              {result.warnings.length > 0 && (
                <ul className="space-y-1 rounded-xl border border-hero-orange/30 bg-hero-orange/10 px-4 py-3 text-xs text-hero-orange">
                  {result.warnings.map((w) => <li key={w}>⚠ {w}</li>)}
                </ul>
              )}

              {result.questions.length > 0 && (
                <p className="text-xs text-hero-muted">
                  The model asked {result.questions.length} question{result.questions.length === 1 ? "" : "s"}: see
                  &quot;Questions from the assistant&quot; below.
                </p>
              )}
            </div>
          )}
        </section>
      )}

      <ClarificationPanel snapshotId={snapshot.id} />

      {snapshot.requirements.length > 0 && (
        <details className="rounded-3xl border border-hero/10 bg-white px-6 py-4 text-sm shadow-sm">
          <summary className="cursor-pointer font-semibold text-hero">
            Confirmed requirements ({snapshot.requirements.length})
          </summary>
          <ul className="mt-2 space-y-1 text-hero-muted">
            {snapshot.requirements.map((r) => <li key={r.id}><span className="font-medium text-hero">{r.id}</span> {r.text}</li>)}
          </ul>
        </details>
      )}

      <section aria-labelledby="cases-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="cases-heading" className="text-lg font-semibold text-hero">Proposed test cases</h2>
          {cases.length > 0 && (
            <p className="text-sm text-hero-muted">
              {counts.approved} approved · {counts.declined} declined · {counts.proposed} waiting
            </p>
          )}
        </div>

        {waitingForCode.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-hero/10 bg-white px-4 py-3">
            <button
              type="button"
              disabled={progress !== null}
              onClick={generateAllCode}
              className="site-link rounded-full bg-hero px-5 py-2 text-sm font-medium text-site-surface transition-colors hover:bg-hero-blue disabled:cursor-wait disabled:opacity-60"
            >
              Generate code for all approved cases ({waitingForCode.length})
            </button>
            {progress && <p role="status" className="text-sm text-hero-muted">{progress}</p>}
          </div>
        )}

        {generateAllMutation.error && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {generateAllMutation.error.message}
          </p>
        )}

        {reviewMutation.error && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {reviewMutation.error.message}
          </p>
        )}

        {casesQuery.isPending ? (
          <p className="text-sm text-hero-muted">Loading test cases…</p>
        ) : casesQuery.error ? (
          <p role="alert" className="text-red-700">{casesQuery.error.message}</p>
        ) : cases.length === 0 ? (
          <p className="rounded-3xl border border-dashed border-hero/20 p-6 text-sm text-hero-muted">
            No test cases yet.
          </p>
        ) : (
          cases.map((testCase, i) => (
            <TestCaseCard
              // logical id: a new revision updates the same card instead of remounting it
              key={testCase.logicalCaseId}
              testCase={testCase}
              number={i + 1}
              snapshotId={snapshot.id}
              model={model}
              nameOf={nameOf}
              pending={reviewMutation.isPending}
              approveBlockedReason={approveBlockedReason}
              onDecide={(decision) => reviewMutation.mutate({ caseId: testCase.id, decision })}
            />
          ))
        )}
      </section>

      {runnable.length > 0 && (
        <RunApproval
          // remount when the set of runnable revisions changes, so new cases start selected
          key={runnable.map((c) => c.id).join(",")}
          snapshotId={snapshot.id}
          websiteId={snapshot.websiteId}
          candidates={runnable}
          title="Run the tests"
          description="Gate 2: review exactly which code will run, then approve it. The run opens a visible browser for each case."
        />
      )}

      <LlmUsagePanel snapshotId={snapshot.id} />
    </div>
  );
}
