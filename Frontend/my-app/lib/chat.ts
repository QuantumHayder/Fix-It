import { z } from "zod";

// Must match QuestionStatus in Backend/app/schemas/chat.py
export const QUESTION_STATUSES = ["open", "answered", "skipped"] as const;

// A question the assistant asked the tester, with the answer if there is one
export const QuestionSchema = z
  .object({
    id: z.number(),
    question: z.string(),
    asked_at: z.string(),
    llm_call_id: z.number().nullable(),
    status: z.enum(QUESTION_STATUSES),
    answer: z.string().nullable(),
    answered_at: z.string().nullable(),
  })
  .transform((q) => ({
    id: q.id,
    question: q.question,
    askedAt: q.asked_at,
    llmCallId: q.llm_call_id,
    status: q.status,
    answer: q.answer,
    answeredAt: q.answered_at,
  }));

export const QuestionListSchema = z.array(QuestionSchema);

export const AnswerResponseSchema = z
  .object({
    question: QuestionSchema,
    // the requirement the answer became; null when the question was skipped
    requirement: z.object({ id: z.string(), text: z.string() }).nullable(),
  })
  .transform((r) => ({ question: r.question, requirement: r.requirement }));

export type QuestionStatus = (typeof QUESTION_STATUSES)[number];
export type Question = z.infer<typeof QuestionSchema>;
export type AnswerResponse = z.infer<typeof AnswerResponseSchema>;
