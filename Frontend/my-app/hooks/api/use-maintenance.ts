"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { applyRepair, getMaintenance, previewRepair } from "@/lib/maintenance-api";
import type { RepairChoices } from "@/lib/maintenance";
import { useUserInfoStore } from "@/stores/user-info-store";

// Query key: ["maintenance", snapshotId] -> comparison of a rescan with the inspection before it
export function useMaintenance(snapshotId: number, enabled: boolean) {
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useQuery({
    queryKey: ["maintenance", snapshotId],
    queryFn: ({ signal }) => getMaintenance(accessToken ?? "", snapshotId, signal),
    enabled: Boolean(accessToken) && snapshotId > 0 && enabled,
    retry: false,
  });
}

export function usePreviewRepair(snapshotId: number) {
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useMutation({
    mutationFn: (input: { caseId: number; choices: RepairChoices }) =>
      previewRepair(accessToken ?? "", snapshotId, input.caseId, input.choices),
    retry: false,
  });
}

export function useApplyRepair(snapshotId: number) {
  const queryClient = useQueryClient();
  const accessToken = useUserInfoStore((s) => s.accessToken);
  return useMutation({
    mutationFn: (input: { caseId: number; choices: RepairChoices }) =>
      applyRepair(accessToken ?? "", snapshotId, input.caseId, input.choices),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["maintenance", snapshotId] });
      // the case moved to the rescan: both inspections' case lists change
      queryClient.invalidateQueries({ queryKey: ["test-cases"] });
      queryClient.invalidateQueries({ queryKey: ["snapshots", snapshotId] });
    },
    retry: false, // never apply a repair twice by accident
  });
}
