"use client";

import MetricCard from "@/components/dashboard/metric-card";
import WebsiteUrlForm from "@/components/dashboard/website-url-form";
import { useRunsOfWebsites } from "@/hooks/api/use-runs";
import { useWebsites } from "@/hooks/api/use-websites";
import { formatPassRate, overallPassRate } from "@/lib/runs";

export default function DashboardPage() {
  const websitesQuery = useWebsites();
  const websites = websitesQuery.data ?? [];
  const websiteCount = websitesQuery.data ? String(websites.length) : "…";

  // Pass rate = passed / (passed + failed) over every run of every website; "No results" when both are 0
  const runsQuery = useRunsOfWebsites(websites.map((w) => w.id));
  const passRate = overallPassRate(runsQuery.runs);
  let passRateValue = formatPassRate(passRate);
  let passRateNote = "Run tests to see a pass rate.";
  if (!websitesQuery.data || runsQuery.isPending) {
    passRateValue = "…";
    passRateNote = "";
  } else if (runsQuery.isError) {
    passRateValue = "—";
    passRateNote = "Could not load the test runs.";
  } else if (passRate !== null) {
    passRateNote = "Over " + runsQuery.runs.length + " run" + (runsQuery.runs.length === 1 ? "" : "s") + ". Errors and skipped tests are not counted.";
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-hero">Dashboard</h1>

      <WebsiteUrlForm />

      <div className="grid gap-4 sm:grid-cols-2">
        <MetricCard title="Websites" value={websiteCount} />
        <MetricCard title="Test pass rate" value={passRateValue} note={passRateNote || undefined} />
      </div>
    </div>
  );
}
