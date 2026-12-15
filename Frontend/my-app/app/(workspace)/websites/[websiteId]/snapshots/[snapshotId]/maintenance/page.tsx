import { Suspense } from "react";
import MaintenanceWorkspace from "@/components/maintenance/maintenance-workspace";

// With cacheComponents on, useParams() needs a Suspense boundary on dynamic routes.
export default function MaintenancePage() {
  return (
    <Suspense fallback={<p className="text-sm text-hero-muted">Loading comparison…</p>}>
      <MaintenanceWorkspace />
    </Suspense>
  );
}
