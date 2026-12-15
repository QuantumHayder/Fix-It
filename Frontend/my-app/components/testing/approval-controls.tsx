"use client";

import type { CaseStatus } from "@/lib/test-cases";

type Props = {
  status: CaseStatus;
  onDecide: (decision: "approve" | "decline") => void;
  onEdit: () => void;
  pending: boolean;
  // why approval is not possible right now (e.g. open questions), or null
  approveBlockedReason: string | null;
};

// Approve (Gate 1), decline, or edit what the case tests
export default function ApprovalControls({ status, onDecide, onEdit, pending, approveBlockedReason }: Props) {
  const approveBlocked = approveBlockedReason !== null && status !== "approved";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending || status === "approved" || approveBlocked}
          onClick={() => onDecide("approve")}
          className="site-link rounded-full bg-green-700 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {status === "approved" ? "Approved" : "Approve"}
        </button>
        <button
          type="button"
          disabled={pending || status === "declined"}
          onClick={() => onDecide("decline")}
          className="site-link rounded-full border border-red-300 px-5 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {status === "declined" ? "Declined" : "Decline"}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={onEdit}
          className="site-link rounded-full border border-hero/20 px-5 py-2 text-sm font-medium text-hero hover:bg-hero/5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Edit case
        </button>
      </div>
      {approveBlocked && <p className="text-xs text-hero-orange">{approveBlockedReason}</p>}
    </div>
  );
}
