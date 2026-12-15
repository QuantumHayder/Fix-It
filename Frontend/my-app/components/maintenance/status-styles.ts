import type { ElementStatus } from "@/lib/maintenance";

// Colours and labels for element statuses, shared by the maintenance components
export const ELEMENT_STATUS_STYLE: Record<ElementStatus, { label: string; className: string }> = {
  unchanged: { label: "Unchanged", className: "bg-green-50 text-green-800" },
  changed: { label: "Changed", className: "bg-hero-orange/10 text-hero-orange" },
  ambiguous: { label: "Ambiguous", className: "bg-purple-50 text-purple-800" },
  missing: { label: "Missing", className: "bg-red-50 text-red-800" },
};
