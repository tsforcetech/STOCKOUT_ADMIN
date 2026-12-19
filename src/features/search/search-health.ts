import { asUtc } from "@/features/team/utc";
import type { SearchHealth } from "@/api/types/search-health";

export type HealthTone = "ok" | "warning" | "danger" | "unknown";

/** A queue older than this is called a backlog. */
export const BACKLOG_MINUTES = 30;

/**
 * Summarises search index health. Missing timestamps are "unknown", never "healthy with zero" (SR04/SR05).
 */
export function assessSearchHealth(h: SearchHealth | undefined, now = Date.now()): { tone: HealthTone; label: string; reasons: string[] } {
  if (!h) return { tone: "unknown", label: "Unknown", reasons: ["Search health could not be loaded."] };
  const reasons: string[] = [];
  let tone: HealthTone = "ok";
  const bump = (t: HealthTone) => {
    const rank = { ok: 0, unknown: 1, warning: 2, danger: 3 } as const;
    if (rank[t] > rank[tone]) tone = t;
  };
  if (h.terminalFailureCount > 0) {
    bump("danger");
    reasons.push(`${h.terminalFailureCount} listing update(s) failed permanently and need backend investigation.`);
  }
  if (h.openFailureCount > 0) {
    bump("warning");
    reasons.push(`${h.openFailureCount} listing update(s) failed and are being retried.`);
  }
  const oldest = asUtc(h.oldestPendingInboxCreatedAtUtc);
  if (h.pendingInboxCount > 0 && oldest) {
    const ageMin = (now - new Date(oldest).getTime()) / 60000;
    if (ageMin > BACKLOG_MINUTES) {
      bump("warning");
      reasons.push(`${h.pendingInboxCount} update(s) waiting; the oldest has waited since ${new Date(oldest).toLocaleString()}.`);
    }
  }
  if (!h.lastSuccessfulIndexingAtUtc) {
    bump("unknown");
    reasons.push("No successful indexing run is recorded.");
  }
  const label = tone === "ok" ? "Healthy" : tone === "warning" ? "Needs attention" : tone === "danger" ? "Failing" : "Unknown";
  return { tone, label, reasons };
}
