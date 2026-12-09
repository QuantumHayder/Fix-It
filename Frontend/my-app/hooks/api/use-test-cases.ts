"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { generateTestCases, listTestCases, reviewTestCase } from "@/lib/test-cases-api";
import type { TestCase } from "@/lib/test-cases";
import { useUserInfoStore } from "@/stores/user-info-store";

// Query key: ["test-cases", snapshotId] -> latest revision of every case of one snapshot
export function useTestCases(snapshotId: number) {
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useQuery({
    queryKey: ["test-cases", snapshotId],
    queryFn: ({ signal }) => listTestCases(accessToken ?? "", snapshotId, signal),
    enabled: Boolean(accessToken) && snapshotId > 0,
  });
}

export function useGenerateTestCases(snapshotId: number) {
  const queryClient = useQueryClient();
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useMutation({
    mutationFn: (model: string | null) => generateTestCases(accessToken ?? "", snapshotId, model),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["test-cases", snapshotId] }),
    // the backend logs failed calls too, so refresh the usage table either way
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["llm-usage", snapshotId] }),
    retry: false, // never run the model twice by accident
  });
}

export function useReviewTestCase(snapshotId: number) {
  const queryClient = useQueryClient();
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useMutation({
    mutationFn: (input: { caseId: number; decision: "approve" | "decline" }) =>
      reviewTestCase(accessToken ?? "", input.caseId, input.decision),
    onSuccess: (updated) => {
      // swap the reviewed case into the cached list, no need to refetch
      queryClient.setQueryData<TestCase[]>(["test-cases", snapshotId], (cases) =>
        cases?.map((c) => (c.id === updated.id ? updated : c))
      );
    },
    retry: false,
  });
}
