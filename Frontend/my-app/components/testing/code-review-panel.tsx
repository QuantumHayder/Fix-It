"use client";

import { useState } from "react";
import CodeEditor from "@/components/testing/code-editor";
import { useUpdateCode } from "@/hooks/api/use-test-cases";
import type { CodeValidation, TestCase } from "@/lib/test-cases";

type Tab = "gherkin" | "steps" | "pageObject";

const TABS: { id: Tab; label: string }[] = [
  { id: "gherkin", label: "Gherkin" },
  { id: "steps", label: "Step definitions" },
  { id: "pageObject", label: "Page object" },
];

type Props = {
  testCase: TestCase; // must have code
  snapshotId: number;
  onRegenerate: () => void;
  regenerating: boolean;
};

// Code review for one approved case. The parent gives it key={testCase.id},
// so the drafts start fresh whenever a new revision arrives.
export default function CodeReviewPanel({ testCase, snapshotId, onRegenerate, regenerating }: Props) {
  const updateMutation = useUpdateCode(snapshotId);
  const [tab, setTab] = useState<Tab>("steps");
  const [gherkinDraft, setGherkinDraft] = useState(testCase.gherkinCode);
  const [stepsDraft, setStepsDraft] = useState(testCase.stepsCode);

  const dirty = gherkinDraft !== testCase.gherkinCode || stepsDraft !== testCase.stepsCode;
  const busy = updateMutation.isPending || regenerating;

  function save() {
    updateMutation.mutate({ caseId: testCase.id, gherkinCode: gherkinDraft, stepsCode: stepsDraft });
  }

  function discard() {
    setGherkinDraft(testCase.gherkinCode);
    setStepsDraft(testCase.stepsCode);
    updateMutation.reset();
  }

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Code files" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={
              "rounded-full px-4 py-1.5 text-sm font-medium transition-colors " +
              (tab === t.id ? "bg-hero text-site-surface" : "border border-hero/20 text-hero hover:bg-hero/5")
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "gherkin" && (
        <CodeEditor label="Gherkin feature" language="plaintext" value={gherkinDraft} onChange={setGherkinDraft} readOnly={busy} />
      )}
      {tab === "steps" && (
        <CodeEditor label="Step definitions" language="python" value={stepsDraft} onChange={setStepsDraft} readOnly={busy} />
      )}
      {tab === "pageObject" && (
        <>
          <p className="text-xs text-hero-muted">
            Read-only: built from the inspection, so every locator is one the browser found exactly once on the page.
          </p>
          <CodeEditor label="Page object" language="python" value={testCase.pageObjectCode ?? ""} readOnly />
        </>
      )}

      {dirty ? (
        <p className="text-xs text-hero-muted">
          Unsaved changes. The checks below are for the saved version. Changing a Then step changes what the
          case expects, so saving sends it back to case review for approval.
        </p>
      ) : (
        testCase.validation && <ValidationReport validation={testCase.validation} />
      )}

      {updateMutation.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {updateMutation.error.message}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!dirty || busy}
          onClick={save}
          className="site-link rounded-full bg-hero px-5 py-2 text-sm font-medium text-site-surface transition-colors hover:bg-hero-blue disabled:cursor-not-allowed disabled:opacity-50"
        >
          {updateMutation.isPending ? "Saving…" : "Save as new version"}
        </button>
        <button
          type="button"
          disabled={!dirty || busy}
          onClick={discard}
          className="site-link rounded-full border border-hero/20 px-5 py-2 text-sm font-medium text-hero hover:bg-hero/5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Discard changes
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onRegenerate}
          className="site-link rounded-full border border-hero/20 px-5 py-2 text-sm font-medium text-hero hover:bg-hero/5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {regenerating ? "Regenerating…" : "Regenerate code"}
        </button>
      </div>
    </div>
  );
}

function ValidationReport({ validation }: { validation: CodeValidation }) {
  return (
    <div className="space-y-2 text-sm">
      {validation.ok ? (
        <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-green-800">
          ✓ All checks passed: Gherkin syntax, Python syntax, every step bound to exactly one definition, every element and locator observed on the page.
        </p>
      ) : (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-800">
          <p className="font-medium">Fix these before the test can run:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {validation.errors.map((e) => <li key={e} className="whitespace-pre-wrap">{e}</li>)}
          </ul>
        </div>
      )}
      {validation.warnings.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-hero-orange/30 bg-hero-orange/10 px-4 py-3 text-xs text-hero-orange">
          {validation.warnings.map((w) => <li key={w}>⚠ {w}</li>)}
        </ul>
      )}
    </div>
  );
}
