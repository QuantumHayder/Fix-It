import { Suspense } from "react";
import TestCaseWorkspace from "@/components/testing/test-case-workspace";

// With cacheComponents on, useParams() needs a Suspense boundary on dynamic routes.
export default function TestCasesPage() {
  return (
    <Suspense fallback={<p className="text-sm text-hero-muted">Loading test cases…</p>}>
      <TestCaseWorkspace />
    </Suspense>
  );
}
