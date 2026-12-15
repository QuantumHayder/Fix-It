"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { answerQuestion, listQuestions } from "@/lib/chat-api";
import { useUserInfoStore } from "@/stores/user-info-store";

// Query key: ["questions", snapshotId] -> the assistant's questions for one inspection
export function useQuestions(snapshotId: number) {
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useQuery({
    queryKey: ["questions", snapshotId],
    queryFn: ({ signal }) => listQuestions(accessToken ?? "", snapshotId, signal),
    enabled: Boolean(accessToken) && snapshotId > 0,
  });
}

export function useAnswerQuestion(snapshotId: number) {
  const queryClient = useQueryClient();
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useMutation({
    mutationFn: (input: { questionId: number; answer: string | null }) =>
      answerQuestion(accessToken ?? "", input.questionId, input.answer),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["questions", snapshotId] });
      // an answer adds a requirement to the snapshot
      queryClient.invalidateQueries({ queryKey: ["snapshots", snapshotId] });
    },
    retry: false,
  });
}
