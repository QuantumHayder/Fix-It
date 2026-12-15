import { apiRequest, authHeaders } from "./api-client";
import { AnswerResponseSchema, QuestionListSchema } from "./chat";

export async function listQuestions(accessToken: string, snapshotId: number, signal?: AbortSignal) {
  const body = await apiRequest("/snapshots/" + snapshotId + "/questions", {
    headers: authHeaders(accessToken),
    signal,
  });
  const parsed = QuestionListSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid question list.");
  return parsed.data;
}

// answer = null skips the question. A real answer becomes a confirmed requirement.
export async function answerQuestion(accessToken: string, questionId: number, answer: string | null) {
  const text = answer?.trim() || null;
  const body = await apiRequest("/questions/" + questionId + "/answer", {
    method: "POST",
    headers: authHeaders(accessToken),
    body: JSON.stringify({ answer: text }),
  });
  const parsed = AnswerResponseSchema.safeParse(body);
  if (!parsed.success) throw new Error("The server returned an invalid answer.");
  return parsed.data;
}
