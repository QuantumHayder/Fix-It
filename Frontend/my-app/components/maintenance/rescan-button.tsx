"use client";

import { useRouter } from "next/navigation";
import { useInspectWebsite } from "@/hooks/api/use-snapshots";

type Props = { websiteId: number; pageUrl: string };

// Maintenance starts only when the tester asks: inspect the same page again,
// then compare it with the stored inspection.
export default function RescanButton({ websiteId, pageUrl }: Props) {
  const router = useRouter();
  const inspectMutation = useInspectWebsite(websiteId);

  async function rescan() {
    try {
      const snapshot = await inspectMutation.mutateAsync({ pageUrl });
      router.push(`/websites/${websiteId}/snapshots/${snapshot.id}/maintenance`);
    } catch {
      // the error is shown below the button
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={inspectMutation.isPending}
        onClick={rescan}
        className="site-link rounded-full border border-hero/20 px-5 py-2 text-sm font-medium text-hero hover:bg-hero/5 disabled:cursor-wait disabled:opacity-60"
      >
        {inspectMutation.isPending ? "Rescanning… (browser open)" : "Website changed? Rescan page"}
      </button>
      {inspectMutation.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {inspectMutation.error.message}
        </p>
      )}
    </div>
  );
}
