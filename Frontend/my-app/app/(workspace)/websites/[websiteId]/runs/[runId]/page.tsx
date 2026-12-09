import { Suspense } from "react";
import RunDetails from "@/components/results/run-details";

// With cacheComponents on, useParams() needs a Suspense boundary on dynamic routes.
export default function RunPage() {
  return (
    <Suspense fallback={<p className="text-sm text-hero-muted">Loading run…</p>}>
      <RunDetails />
    </Suspense>
  );
}
