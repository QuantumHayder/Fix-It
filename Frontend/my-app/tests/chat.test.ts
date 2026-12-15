import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ApiError } from "../lib/api-client";
import { answerQuestion, listQuestions } from "../lib/chat-api";

const API_URL = "http://localhost:8000";
const originalFetch = globalThis.fetch;
const originalApiUrl = process.env.NEXT_PUBLIC_API_URL;

// Shape returned by FastAPI (ClarificationQuestion)
const apiQuestion = {
  id: 3,
  question: "What should the cart page show when it is empty?",
  asked_at: "2026-12-16T10:00:00.000+00:00",
  llm_call_id: 20,
  status: "open",
  answer: null,
  answered_at: null,
};

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = API_URL;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalApiUrl === undefined) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = originalApiUrl;
});

test("listQuestions converts the questions of one inspection", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, API_URL + "/snapshots/7/questions");
    assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer test-token");
    return Response.json([apiQuestion]);
  };
  const [question] = await listQuestions("test-token", 7);
  assert.equal(question.status, "open");
  assert.equal(question.llmCallId, 20);
  assert.equal(question.answer, null);
});

test("answerQuestion sends the trimmed answer and returns the new requirement", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, API_URL + "/questions/3/answer");
    assert.equal(options?.method, "POST");
    assert.deepEqual(JSON.parse(String(options?.body)), { answer: 'The text "Cart is empty!"' });
    return Response.json({
      question: { ...apiQuestion, status: "answered", answer: 'The text "Cart is empty!"', answered_at: "2026-12-16T10:01:00.000+00:00" },
      requirement: { id: "R3", text: 'What should the cart page show when it is empty? Answer: The text "Cart is empty!"' },
    });
  };
  const result = await answerQuestion("test-token", 3, '  The text "Cart is empty!"  ');
  assert.equal(result.question.status, "answered");
  assert.equal(result.requirement?.id, "R3");
});

test("answerQuestion with null or blank text skips the question", async () => {
  globalThis.fetch = async (_url, options) => {
    assert.deepEqual(JSON.parse(String(options?.body)), { answer: null });
    return Response.json({ question: { ...apiQuestion, status: "skipped", answered_at: "2026-12-16T10:01:00.000+00:00" }, requirement: null });
  };
  const result = await answerQuestion("test-token", 3, "   ");
  assert.equal(result.question.status, "skipped");
  assert.equal(result.requirement, null);
});

test("answering twice keeps the backend's 409 message", async () => {
  globalThis.fetch = async () => Response.json({ detail: "This question was already answered" }, { status: 409 });
  await assert.rejects(answerQuestion("test-token", 3, "again"), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 409);
    assert.equal(error.message, "This question was already answered");
    return true;
  });
});
