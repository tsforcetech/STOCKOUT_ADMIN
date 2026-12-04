import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowClockwiseIcon, ArrowSquareOutIcon, MagnifyingGlassIcon, TruckIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Badge, type BadgeTone } from "@/components/ui/misc";
import { DetailList } from "@/components/common/page-header";
import { getErrorMessage, isApiError } from "@/lib/api/errors";
import { formatMoney, humanize } from "@/lib/utils/format";
import { adminOrdersService } from "@/services/admin-orders.service";
import type { AdminShipmentBookingDto } from "@/api/types/admin-orders";
import { formatUtcDateTime } from "@/features/team/utc";

/**
 * Porter delivery bookings for one order (PORTER-BOOKING-01 v1.1, PORTER-TRACKING-01). Read from STOCKOUT's stored state;
 * the admin console never calls Porter. Retry keeps the original providerRequestId, so it can't create a second booking.
 * Repair-and-retry (editing pickup/drop addresses) is not offered here.
 */

/** Handoff v1.1 §5: retry only from these states. BLOCKED_MISSING_DATA needs repair first (409 BOOKING_MISSING_DATA_REQUIRES_REPAIR). */
export const RETRYABLE = ["FAILED", "OUTCOME_UNCERTAIN", "BLOCKED_CONFIGURATION", "RETRY_SCHEDULED"];

const TONE: Record<string, BadgeTone> = {
  CONFIRMED: "success",
  NOT_REQUIRED: "neutral",
  CANCELLED: "neutral",
  FAILED: "danger",
  BLOCKED_CONFIGURATION: "danger",
  BLOCKED_MISSING_DATA: "danger",
  OUTCOME_UNCERTAIN: "warning",
  RETRY_SCHEDULED: "warning",
  CANCELLATION_PENDING: "warning",
};

const MESSAGES: Record<string, string> = {
  BOOKING_ALREADY_CONFIRMED: "This booking is already confirmed with the carrier.",
  BOOKING_CANCELLED_OR_CANCELLING: "This shipment is cancelled, so it can't be booked again.",
  BOOKING_MISSING_DATA_REQUIRES_REPAIR: "The pickup or drop address is incomplete. It needs repairing before a retry (ask the backend team).",
  MISSING_CRN_CANNOT_TRACK: "There's no carrier reference yet, so there's nothing to check with the carrier.",
};
const message = (e: unknown) => (isApiError(e) && e.code && MESSAGES[e.code]) || getErrorMessage(e);

const money = (v: number | null | undefined, cur: string) => (v == null ? "—" : formatMoney(v, cur));

function BookingCard({ b, onChanged }: { b: AdminShipmentBookingDto; onChanged: () => void }) {
  const [confirmRetry, setConfirmRetry] = React.useState(false);
  const [busy, setBusy] = React.useState<"retry" | "reconcile" | null>(null);
  const cur = b.currency || "AED";
  const run = async (kind: "retry" | "reconcile") => {
    setBusy(kind);
    try {
      if (kind === "retry") {
        const r = await adminOrdersService.retryBooking(b.subOrderId);
        toast.success(`Booking queued again (${humanize(r.bookingStatus).toLowerCase()}).`);
      } else {
        await adminOrdersService.reconcileBooking(b.subOrderId, "Admin requested status check");
        toast.success("Carrier status check scheduled.");
      }
      onChanged();
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(null);
      setConfirmRetry(false);
    }
  };
  const tracking = b.trackingUrl && /^https:\/\//i.test(b.trackingUrl) ? b.trackingUrl : null;
  return (
    <li className="rounded-lg border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={TONE[b.bookingStatus] ?? "info"}>{humanize(b.bookingStatus)}</Badge>
        <span className="font-medium text-foreground">
          {b.providerName}
          {b.selectedVehicleType ? ` · ${b.selectedVehicleType}` : ""}
        </span>
        {b.providerOrderId && <span className="font-mono text-xs text-muted-foreground">CRN {b.providerOrderId}</span>}
        {b.requiresManualReconciliation && <Badge tone="danger">Manual reconciliation</Badge>}
        {b.isRetryExhausted && <Badge tone="warning">Retries used up</Badge>}
        <span className="ml-auto flex gap-1">
          {RETRYABLE.includes(b.bookingStatus) && (
            <Button size="sm" variant="secondary" loading={busy === "retry"} onClick={() => setConfirmRetry(true)}>
              <ArrowClockwiseIcon /> Retry booking
            </Button>
          )}
          {b.providerOrderId && (
            <Button size="sm" variant="ghost" loading={busy === "reconcile"} onClick={() => void run("reconcile")}>
              <MagnifyingGlassIcon /> Check with carrier
            </Button>
          )}
        </span>
      </div>
      {(b.lastErrorCode || b.manualReconciliationReason) && (
        <p className="mt-2 rounded-md bg-danger-soft p-2 text-xs text-danger-soft-foreground">
          {b.lastErrorCode && <span className="font-mono">{b.lastErrorCode}</span>}
          {b.lastErrorMessage ? ` · ${b.lastErrorMessage}` : ""}
          {b.manualReconciliationReason ? ` · ${b.manualReconciliationReason}` : ""}
        </p>
      )}
      <DetailList
        columns={3}
        items={[
          { label: "Trip", value: b.providerStatus ? humanize(b.providerStatus) : "—" },
          { label: "Driver", value: [b.driverName, b.driverVehicleNumber].filter(Boolean).join(" · ") || "—" },
          { label: "Pickup expected", value: formatUtcDateTime(b.estimatedPickupTimeUtc) },
          { label: "Collected", value: formatUtcDateTime(b.physicalCollectionAtUtc) },
          { label: "Delivered", value: formatUtcDateTime(b.deliveryCompletedAtUtc) },
          { label: "Attempts", value: `${b.attemptCount}${b.nextRetryAtUtc ? ` · next ${formatUtcDateTime(b.nextRetryAtUtc)}` : ""}` },
          { label: "Quoted fare", value: money(b.originalQuotedProviderAmount, cur) },
          { label: "Booked fare", value: money(b.bookedEstimatedProviderFare, cur) },
          { label: "Actual fare", value: money(b.finalActualProviderFare, cur) },
          { label: "Variance (actual vs quoted)", value: money(b.actualVsQuotedFareVariance ?? b.fareVariance, cur) },
          { label: "Fare check", value: b.fareReconciliationStatus ? humanize(b.fareReconciliationStatus) : "—" },
          { label: "Status check", value: b.reconciliationStatus ? humanize(b.reconciliationStatus) : "—" },
          { label: "Submission", value: humanize(b.providerSubmissionState) },
          { label: "Request ID", value: <span className="font-mono text-xs">{b.providerRequestId}</span> },
          { label: "Carrier cancellation", value: b.carrierCancellationStatus ? humanize(b.carrierCancellationStatus) : "—" },
        ]}
      />
      {tracking && (
        <a href={tracking} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium underline underline-offset-4">
          Carrier tracking page <ArrowSquareOutIcon className="size-3.5" aria-hidden />
        </a>
      )}
      <ConfirmDialog
        open={confirmRetry}
        onOpenChange={setConfirmRetry}
        title="Retry this delivery booking?"
        description="The booking is sent to the carrier again with the same request ID, so it can't create a second booking. If it succeeds, the carrier books a vehicle and charges the StockOut account."
        confirmLabel="Retry booking"
        tone="primary"
        loading={busy === "retry"}
        onConfirm={() => void run("retry")}
      />
    </li>
  );
}

export function DeliveryBookingsPanel({ orderId, bookings }: { orderId: string; bookings: AdminShipmentBookingDto[] | undefined }) {
  const qc = useQueryClient();
  const timeline = useQuery({
    queryKey: ["admin-delivery-timeline", orderId],
    queryFn: ({ signal }) => adminOrdersService.deliveryTimeline(orderId, signal),
    enabled: !!bookings?.length,
    retry: false,
  });
  if (!bookings?.length) return null;
  const refresh = () => void qc.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).includes(orderId) });
  return (
    <section aria-label="Delivery bookings" className="space-y-3">
      <h2 className="flex items-center gap-2 font-heading text-base font-bold text-foreground">
        <TruckIcon className="size-5" aria-hidden /> Delivery bookings
      </h2>
      <ul className="space-y-2">
        {bookings.map((b) => (
          <BookingCard key={b.bookingId} b={b} onChanged={refresh} />
        ))}
      </ul>
      {!!timeline.data?.length && (
        <details className="rounded-lg border border-border p-3 text-sm">
          <summary className="cursor-pointer font-medium">Carrier events ({timeline.data.length})</summary>
          <ol className="mt-2 space-y-1 text-xs">
            {timeline.data.map((e) => (
              <li key={e.lifecycleEventId} className="flex flex-wrap gap-x-2">
                <span className="text-muted-foreground">{formatUtcDateTime(e.providerEventAtUtc ?? e.observedAtUtc)}</span>
                <span className="font-medium">{humanize(e.eventType)}</span>
                {e.providerStatus && <span>({e.providerStatus})</span>}
                {e.driverName && <span>· {e.driverName}{e.driverVehicleNumber ? ` ${e.driverVehicleNumber}` : ""}</span>}
                <span className="text-muted-foreground">· {humanize(e.eventSource)}</span>
                {e.notes && <span className="text-muted-foreground">· {e.notes}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
