import { Badge, type BadgeTone } from "@/components/ui/misc";
import { humanize } from "@/lib/utils/format";
import { getErrorMessage, isApiError } from "@/lib/api/errors";

/**
 * Delivery dashboard helpers (handoff v1.2 §19). While the external provider is disabled every shipment is a manual
 * StockOut delivery or a buyer collection: carrier/booking wording appears only when the server returns provider data.
 */

const METHOD: Record<string, string> = {
  STOCKOUT_DELIVERY: "StockOut delivery",
  PLATFORM_ARRANGED_DELIVERY: "StockOut delivery",
  SELF_COLLECTION: "Buyer collects",
  BUYER_PICKUP: "Buyer collects",
  PICKUP: "Buyer collects",
};
export const methodLabel = (m: string | null | undefined) => (m ? (METHOD[m.toUpperCase()] ?? humanize(m)) : "—");
export const isCollection = (m: string | null | undefined) => ["SELF_COLLECTION", "BUYER_PICKUP", "PICKUP"].includes((m ?? "").toUpperCase());

/** "Manual" unless the server returned a provider; never invents a carrier. */
export const providerLabel = (providerName: string | null | undefined, method: string | null | undefined) =>
  providerName ? providerName : isCollection(method) ? "Buyer collection" : "Manual (StockOut team)";

const TONE: Record<string, BadgeTone> = {
  DELIVERED: "success",
  COLLECTED: "success",
  COMPLETED: "success",
  CONFIRMED: "success",
  RESOLVED: "success",
  IN_TRANSIT: "info",
  READY_FOR_COLLECTION: "info",
  PREPARING: "warning",
  NOT_STARTED: "neutral",
  UNSCHEDULED: "neutral",
  PROPOSED: "warning",
  OPEN: "danger",
  ACKNOWLEDGED: "warning",
  UNDER_INVESTIGATION: "warning",
  DISMISSED: "neutral",
  CANCELLED: "neutral",
  HIGH: "danger",
  CRITICAL: "danger",
  MEDIUM: "warning",
  LOW: "neutral",
};
export function StatusPill({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  return <Badge tone={TONE[value.toUpperCase()] ?? "neutral"}>{humanize(value)}</Badge>;
}

const MESSAGES: Record<string, string> = {
  DELIVERY_OPERATIONS_UNAVAILABLE: "Delivery operations aren't configured on the server yet.",
  SUB_ORDER_NOT_FOUND: "This part of the order no longer exists.",
  CONCURRENCY_CONFLICT: "This changed since the page loaded. It has been reloaded; check it and try again.",
  INVALID_ROW_VERSION: "This needs reloading. It has been refreshed; try again.",
  ROW_VERSION_MISMATCH: "This changed since the page loaded. It has been reloaded; check it and try again.",
  EXCEPTION_NOT_FOUND: "This exception no longer exists.",
  EXCEPTION_ALREADY_RESOLVED: "This exception is already closed.",
  INVALID_SCHEDULE: "Those dates aren't accepted. Check that each window ends after it starts.",
  CHANGE_REASON_REQUIRED: "Enter a reason for the schedule change.",
  FORBIDDEN: "This needs Platform Admin authority.",
};
export const deliveryError = (e: unknown) => (isApiError(e) && e.code && MESSAGES[e.code]) || getErrorMessage(e);

export interface AddressSnapshot {
  label?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  siteName?: string | null;
  siteContactName?: string | null;
  siteContactPhone?: string | null;
  building?: string | null;
  unit?: string | null;
  street?: string | null;
  area?: string | null;
  city?: string | null;
  stateOrEmirate?: string | null;
  countryCode?: string | null;
  postalCode?: string | null;
  deliveryNotes?: string | null;
  mapFormattedAddress?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

/** deliveryAddressSnapshotJson is the address frozen at checkout; unreadable JSON is treated as absent. */
export function parseAddress(json: string | null | undefined): AddressSnapshot | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as unknown;
    return v && typeof v === "object" ? (v as AddressSnapshot) : null;
  } catch {
    return null;
  }
}

export const addressLines = (a: AddressSnapshot) =>
  [[a.unit, a.building].filter(Boolean).join(", "), a.street, a.area, [a.city, a.stateOrEmirate].filter(Boolean).join(", "), a.postalCode].filter((x) => !!x && String(x).trim()) as string[];
