"use client";

import { useEffect, useMemo, useState } from "react";
import { useResultScreenshot } from "@/hooks/api/use-runs";
import { fetchResultFile } from "@/lib/runs-api";
import type { TestResult } from "@/lib/runs";
import { useUserInfoStore } from "@/stores/user-info-store";

// Screenshot of the page at the end of the test, plus the Playwright trace
export default function EvidenceViewer({ result }: { result: TestResult }) {
  const accessToken = useUserInfoStore((s) => s.accessToken);
  const screenshotQuery = useResultScreenshot(result.id, result.hasScreenshot);
  const [traceState, setTraceState] = useState<"idle" | "loading" | "error">("idle");

  // the file needs the auth header, so we show it from a local blob: URL
  const screenshotUrl = useMemo(
    () => (screenshotQuery.data ? URL.createObjectURL(screenshotQuery.data) : null),
    [screenshotQuery.data]
  );
  useEffect(() => () => { if (screenshotUrl) URL.revokeObjectURL(screenshotUrl); }, [screenshotUrl]);

  async function downloadTrace() {
    setTraceState("loading");
    try {
      const blob = await fetchResultFile(accessToken ?? "", result.id, "trace");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `trace-result-${result.id}.zip`;
      link.click();
      URL.revokeObjectURL(url);
      setTraceState("idle");
    } catch {
      setTraceState("error");
    }
  }

  if (!result.hasScreenshot && !result.hasTrace) {
    return <p className="text-xs text-hero-muted">No screenshot or trace was recorded.</p>;
  }

  return (
    <div className="space-y-2">
      {result.hasScreenshot && (
        <div>
          <h5 className="text-sm font-semibold text-hero">Screenshot at the end of the test</h5>
          {screenshotQuery.isPending && <p className="text-xs text-hero-muted">Loading screenshot…</p>}
          {screenshotQuery.error && <p role="alert" className="text-xs text-red-700">{screenshotQuery.error.message}</p>}
          {screenshotUrl && (
            <a href={screenshotUrl} target="_blank" rel="noreferrer" className="mt-1 block max-h-80 overflow-auto rounded-xl border border-hero/10">
              {/* a local blob: URL, which next/image can't optimize */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={screenshotUrl} alt={`Page at the end of: ${result.purpose}`} className="w-full" />
            </a>
          )}
        </div>
      )}

      {result.hasTrace && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-hero-muted">
          <button
            type="button"
            onClick={downloadTrace}
            disabled={traceState === "loading"}
            className="site-link rounded-full border border-hero/20 px-4 py-1.5 text-sm font-medium text-hero hover:bg-hero/5 disabled:cursor-wait disabled:opacity-60"
          >
            {traceState === "loading" ? "Downloading…" : "Download Playwright trace"}
          </button>
          <span>Open it with <code>playwright show-trace</code> or at trace.playwright.dev to replay every step.</span>
          {traceState === "error" && <span role="alert" className="text-red-700">Could not download the trace.</span>}
        </div>
      )}
    </div>
  );
}
