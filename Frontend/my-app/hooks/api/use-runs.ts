"use client";

import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { createRun, fetchResultFile, getRun, listWebsiteRuns, previewRun } from "@/lib/runs-api";
import { useUserInfoStore } from "@/stores/user-info-store";

// while a run is queued/running, ask for its status this often
const POLL_MS = 2000;

export function useRunPreview(snapshotId: number) {
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useMutation({
    mutationFn: (caseIds: number[]) => previewRun(accessToken ?? "", snapshotId, caseIds),
    retry: false,
  });
}

export function useCreateRun(snapshotId: number) {
  const queryClient = useQueryClient();
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useMutation({
    mutationFn: (input: { caseIds: number[]; bundleHash: string }) =>
      createRun(accessToken ?? "", snapshotId, input.caseIds, input.bundleHash),
    onSuccess: (run) => {
      queryClient.setQueryData(["runs", run.id], run);
      queryClient.invalidateQueries({ queryKey: ["runs", "website", run.websiteId] });
    },
    retry: false, // never start a run twice by accident
  });
}

// Polls until the run is finished
export function useRun(runId: number) {
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useQuery({
    queryKey: ["runs", runId],
    queryFn: ({ signal }) => getRun(accessToken ?? "", runId, signal),
    enabled: Boolean(accessToken) && Number.isInteger(runId) && runId > 0,
    refetchInterval: (query) => (query.state.data?.isActive ? POLL_MS : false),
    retry: false,
  });
}

export function useWebsiteRuns(websiteId: number) {
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useQuery({
    queryKey: ["runs", "website", websiteId],
    queryFn: ({ signal }) => listWebsiteRuns(accessToken ?? "", websiteId, signal),
    enabled: Boolean(accessToken) && websiteId > 0,
    // keep the history fresh while one of its runs is still going
    refetchInterval: (query) => (query.state.data?.some((r) => r.isActive) ? POLL_MS : false),
  });
}

// The runs of several websites (dashboard). Same query key as useWebsiteRuns, so the cache is shared.
export function useRunsOfWebsites(websiteIds: number[]) {
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useQueries({
    queries: websiteIds.map((websiteId) => ({
      queryKey: ["runs", "website", websiteId],
      queryFn: ({ signal }: { signal: AbortSignal }) => listWebsiteRuns(accessToken ?? "", websiteId, signal),
      enabled: Boolean(accessToken),
    })),
    combine: (results) => ({
      runs: results.flatMap((r) => r.data ?? []),
      isPending: results.some((r) => r.isPending),
      isError: results.some((r) => r.isError),
    }),
  });
}

// The screenshot as a Blob (a saved result never changes)
export function useResultScreenshot(resultId: number, enabled: boolean) {
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useQuery({
    queryKey: ["result-file", resultId, "screenshot"],
    queryFn: ({ signal }) => fetchResultFile(accessToken ?? "", resultId, "screenshot", signal),
    enabled: Boolean(accessToken) && enabled,
    staleTime: Infinity,
    retry: false,
  });
}
