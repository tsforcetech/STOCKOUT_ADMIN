import { Badge, type BadgeTone } from "@/components/ui/misc";
import { humanize } from "@/lib/utils/format";
import type { FinancialExecutionCapabilityFields } from "@/api/types/financial";

const EXECUTION: Record<string, { label: string; tone: BadgeTone }> = {
  READY_FOR_EXECUTION: { label: "Ready to run", tone: "success" },
  EXECUTION_RESTRICTED: { label: "Restricted (not approved)", tone: "warning" },
  INELIGIBLE: { label: "Not eligible", tone: "neutral" },
  ALREADY_COMPLETED: { label: "Already done", tone: "info" },
  RECONCILIATION_REQUIRED: { label: "Needs reconciliation", tone: "danger" },
  FEATURE_DISABLED: { label: "Switched off", tone: "neutral" },
  CONFIGURATION_UNAVAILABLE: { label: "Not configured", tone: "warning" },
};

/** Status of THIS operation for THIS order (RDR-07). Never a global "live" switch. */
export function Execution({ r }: { r: FinancialExecutionCapabilityFields }) {
  if (!r.executionStatus)
    return <Badge tone="neutral">Status unavailable</Badge>;
  const e = EXECUTION[r.executionStatus] ?? {
    label: humanize(r.executionStatus),
    tone: "neutral" as BadgeTone,
  };
  return (
    <Badge tone={e.tone} title={r.executionBlockedReason ?? undefined}>
      {e.label}
    </Badge>
  );
}
