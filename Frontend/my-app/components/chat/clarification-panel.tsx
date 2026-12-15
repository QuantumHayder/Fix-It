"use client";

import { useState } from "react";
import { useAnswerQuestion, useQuestions } from "@/hooks/api/use-chat";
import type { Question } from "@/lib/chat";

// The assistant's questions about expected behaviour it could not see on the page.
// An answer becomes a confirmed requirement; open questions block approval (Gate 1).
export default function ClarificationPanel({ snapshotId }: { snapshotId: number }) {
  const questionsQuery = useQuestions(snapshotId);
  const answerMutation = useAnswerQuestion(snapshotId);

  if (questionsQuery.isPending || questionsQuery.error || questionsQuery.data.length === 0) {
    return null; // nothing asked yet (a load error shows up again on the next refetch)
  }

  const questions = questionsQuery.data;
  const open = questions.filter((q) => q.status === "open");
  const done = questions.filter((q) => q.status !== "open");

  return (
    <section
      aria-labelledby="questions-heading"
      className={
        "rounded-3xl border bg-white p-6 shadow-sm " + (open.length > 0 ? "border-hero-orange/40" : "border-hero/10")
      }
    >
      <h2 id="questions-heading" className="text-lg font-semibold text-hero">
        Questions from the assistant {open.length > 0 && <span className="text-hero-orange">({open.length} open)</span>}
      </h2>
      <p className="mt-1 text-sm text-hero-muted">
        The page alone can&apos;t answer these. Your answer becomes a confirmed requirement that test cases and code
        must follow. Skip a question if it doesn&apos;t matter for these tests.
        {open.length > 0 && " Test cases can be approved once every question is answered or skipped."}
      </p>

      {answerMutation.error && (
        <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {answerMutation.error.message}
        </p>
      )}

      {open.length > 0 && (
        <ul className="mt-4 space-y-3">
          {open.map((q) => (
            <OpenQuestion
              key={q.id}
              question={q}
              pending={answerMutation.isPending && answerMutation.variables?.questionId === q.id}
              disabled={answerMutation.isPending}
              onAnswer={(answer) => answerMutation.mutate({ questionId: q.id, answer })}
            />
          ))}
        </ul>
      )}

      {done.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-medium text-hero">
            Answered and skipped ({done.length})
          </summary>
          <ul className="mt-2 space-y-2 text-sm">
            {done.map((q) => (
              <li key={q.id} className="rounded-xl bg-hero/5 px-4 py-2">
                <p className="text-hero">{q.question}</p>
                <p className="text-hero-muted">
                  {q.status === "answered" ? <>Answer: {q.answer}</> : <em>Skipped</em>}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

type OpenQuestionProps = {
  question: Question;
  pending: boolean;
  disabled: boolean;
  onAnswer: (answer: string | null) => void;
};

function OpenQuestion({ question, pending, disabled, onAnswer }: OpenQuestionProps) {
  const [answer, setAnswer] = useState("");
  const inputId = "answer-" + question.id;

  return (
    <li className="rounded-xl border border-hero/10 px-4 py-3">
      <label htmlFor={inputId} className="block text-sm font-medium text-hero">{question.question}</label>
      <textarea
        id={inputId}
        rows={2}
        value={answer}
        disabled={disabled}
        onChange={(e) => setAnswer(e.target.value)}
        placeholder='Use exact values in quotes, e.g. The message "Cart is empty!" is shown'
        className="mt-2 w-full rounded-xl border border-hero/20 bg-white px-3 py-2 text-sm text-hero outline-offset-2 focus-visible:outline-2 focus-visible:outline-hero-blue"
      />
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={disabled || answer.trim().length < 2}
          onClick={() => onAnswer(answer)}
          className="site-link rounded-full bg-hero px-4 py-1.5 text-sm font-medium text-site-surface transition-colors hover:bg-hero-blue disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Saving…" : "Answer"}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onAnswer(null)}
          className="site-link rounded-full border border-hero/20 px-4 py-1.5 text-sm font-medium text-hero hover:bg-hero/5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Skip
        </button>
      </div>
    </li>
  );
}
