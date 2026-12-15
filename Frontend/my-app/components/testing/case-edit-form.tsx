"use client";

import { useState, type FormEvent } from "react";
import { useEditCase } from "@/hooks/api/use-test-cases";
import type { TestCase } from "@/lib/test-cases";

type Props = {
  testCase: TestCase;
  snapshotId: number;
  onClose: () => void;
};

const fieldClass =
  "mt-1 w-full rounded-xl border border-hero/20 bg-white px-3 py-2 text-sm text-hero outline-offset-2 focus-visible:outline-2 focus-visible:outline-hero-blue";

// Edit what a case tests. Saving creates a new version that needs approval again,
// because the test's intent changed.
export default function CaseEditForm({ testCase, snapshotId, onClose }: Props) {
  const editMutation = useEditCase(snapshotId);
  const [purpose, setPurpose] = useState(testCase.purpose);
  const [stepsText, setStepsText] = useState(testCase.steps.join("\n"));
  const [expectedResult, setExpectedResult] = useState(testCase.expectedResult);
  const [gherkinCode, setGherkinCode] = useState(testCase.gherkinCode);
  const id = (name: string) => `case-${testCase.id}-${name}`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await editMutation.mutateAsync({
        caseId: testCase.id,
        purpose,
        steps: stepsText.split("\n"),
        expectedResult,
        gherkinCode,
      });
      onClose();
    } catch {
      // the error is shown above the buttons
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-4 space-y-4">
      <fieldset disabled={editMutation.isPending} className="space-y-4">
        <div>
          <label htmlFor={id("purpose")} className="text-sm font-semibold text-hero">Purpose</label>
          <input id={id("purpose")} value={purpose} onChange={(e) => setPurpose(e.target.value)} className={fieldClass} />
        </div>
        <div>
          <label htmlFor={id("steps")} className="text-sm font-semibold text-hero">Steps (one per line)</label>
          <textarea id={id("steps")} rows={4} value={stepsText} onChange={(e) => setStepsText(e.target.value)} className={fieldClass} />
        </div>
        <div>
          <label htmlFor={id("expected")} className="text-sm font-semibold text-hero">Expected result</label>
          <textarea id={id("expected")} rows={2} value={expectedResult} onChange={(e) => setExpectedResult(e.target.value)} className={fieldClass} />
        </div>
        <div>
          <label htmlFor={id("gherkin")} className="text-sm font-semibold text-hero">Gherkin</label>
          <textarea
            id={id("gherkin")}
            rows={8}
            spellCheck={false}
            value={gherkinCode}
            onChange={(e) => setGherkinCode(e.target.value)}
            className={fieldClass + " font-mono text-xs"}
          />
          <p className="mt-1 text-xs text-hero-muted">
            Keep the Gherkin in line with the steps and expected result. Put exact values in quotes.
          </p>
        </div>
      </fieldset>

      <p className="text-xs text-hero-muted">
        Saving creates version {testCase.versionNo + 1}. It changes what the case tests, so it goes back to review and
        needs your approval again.{testCase.hasCode && " Regenerate the code after approving if its checks fail."}
      </p>

      {editMutation.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {editMutation.error.message}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={editMutation.isPending}
          className="site-link rounded-full bg-hero px-5 py-2 text-sm font-medium text-site-surface transition-colors hover:bg-hero-blue disabled:cursor-wait disabled:opacity-60"
        >
          {editMutation.isPending ? "Saving…" : "Save as new version"}
        </button>
        <button
          type="button"
          disabled={editMutation.isPending}
          onClick={onClose}
          className="site-link rounded-full border border-hero/20 px-5 py-2 text-sm font-medium text-hero hover:bg-hero/5 disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
