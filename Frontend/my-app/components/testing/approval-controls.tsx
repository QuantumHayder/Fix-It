"use client";

import type { CaseStatus } from "@/lib/test-cases";

type Props = {
  status: CaseStatus;
  onDecide: (decision: "approve" | "decline") => void;
  pending: boolean;
};

// Approve (Gate 1), decline, or ask for changes (the chat comes in the next step)
export default function ApprovalControls({ status, onDecide, pending }: Props) {
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        disabled={pending || status === "approved"}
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
        disabled
        title="Asking the model for changes in the chat comes in the next step."
        className="rounded-full border border-hero/20 px-5 py-2 text-sm font-medium text-hero disabled:cursor-not-allowed disabled:opacity-50"
      >
        Request changes (chat coming soon)
      </button>
    </div>
  );
}
