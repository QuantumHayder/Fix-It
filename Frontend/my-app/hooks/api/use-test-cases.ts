"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  generateCode,
  generateTestCases,
  listTestCases,
  reviewTestCase,
  updateCode,
} from "@/lib/test-cases-api";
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

// Put a changed case into the cached list. A code change can create a new
// revision (new id), so match on the logical case id, which never changes.
function replaceCase(queryClient: QueryClient, snapshotId: number, updated: TestCase) {
  queryClient.setQueryData<TestCase[]>(["test-cases", snapshotId], (cases) =>
    cases?.map((c) => (c.logicalCaseId === updated.logicalCaseId ? updated : c))
  );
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
    onSuccess: (updated) => replaceCase(queryClient, snapshotId, updated),
    retry: false,
  });
}

export function useGenerateCode(snapshotId: number) {
  const queryClient = useQueryClient();
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useMutation({
    mutationFn: (input: { caseId: number; model: string | null }) =>
      generateCode(accessToken ?? "", input.caseId, input.model),
    onSuccess: (result) => replaceCase(queryClient, snapshotId, result.case),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["llm-usage", snapshotId] }),
    retry: false,
  });
}

export function useUpdateCode(snapshotId: number) {
  const queryClient = useQueryClient();
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useMutation({
    mutationFn: (input: { caseId: number; gherkinCode: string; stepsCode: string }) =>
      updateCode(accessToken ?? "", input.caseId, input),
    onSuccess: (updated) => replaceCase(queryClient, snapshotId, updated),
    retry: false,
  });
}
