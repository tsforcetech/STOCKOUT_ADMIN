import * as React from "react";
import { Link, useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftIcon } from "@phosphor-icons/react";
import { PageHeader, DetailList } from "@/components/common/page-header";
import { SectionCard, RefreshButton } from "@/components/common/section-card";
import { FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ErrorState, PageSkeleton } from "@/components/feedback/states";
import { formatMoney, humanize } from "@/lib/utils/format";
import { asUtc, formatUtcDateTime } from "@/features/team/utc";
import { Notice, PanelTitle } from "@/features/listings/shared";
import { DeliveryUpdate } from "@/features/orders/delivery-panel";
import type {
  AcknowledgeDeliveryExceptionRequest,
  AdminDeliveryShipmentDetailDto,
  DeliveryScheduleDto,
  ResolveDeliveryExceptionRequest,
  ShipmentDeliveryExceptionDto,
  UpdateDeliveryScheduleRequest,
} from "@/api/types/admin-delivery";
import type { AdminSubOrderDto } from "@/api/types/admin-orders";
import { adminDeliveryKeys, adminDeliveryService } from "@/services/admin-delivery.service";
import { adminOrderKeys, adminOrdersService } from "@/services/admin-orders.service";
import { StatusPill, addressLines, deliveryError, isCollection, methodLabel, parseAddress, providerLabel } from "./shared";

const CLOSED = ["RESOLVED", "DISMISSED"];
const isClosed = (s: string) => CLOSED.includes(s.toUpperCase());

/** UTC ISO → value for <input type="datetime-local"> in the viewer's time zone. */
export function toLocalInput(iso: string | null | undefined): string {
  const u = asUtc(iso);
  if (!u) return "";
  const d = new Date(u);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

function ErrorLine({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-sm bg-danger-soft p-3 text-sm text-danger-soft-foreground">
      {deliveryError(error)}
    </p>
  );
}

function useRefresh(d: AdminDeliveryShipmentDetailDto) {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: adminDeliveryKeys.deliveries }),
      qc.invalidateQueries({ queryKey: adminOrderKeys.detail(d.orderId) }),
    ]);
}

type ScheduleField = keyof Omit<UpdateDeliveryScheduleRequest, "changeReason" | "expectedRowVersion">;
const SCHEDULE_FIELDS: Array<{ key: ScheduleField; label: string }> = [
  { key: "requestedCollectionWindowStartUtc", label: "Collection window from" },
  { key: "requestedCollectionWindowEndUtc", label: "Collection window to" },
  { key: "confirmedCollectionAppointmentUtc", label: "Confirmed collection" },
  { key: "requestedDeliveryWindowStartUtc", label: "Delivery window from" },
  { key: "requestedDeliveryWindowEndUtc", label: "Delivery window to" },
  { key: "confirmedDeliveryAppointmentUtc", label: "Confirmed delivery" },
];

/** Schedule edit: reasoned, sent with the sub-order rowVersion (the detail DTO carries none, so it comes from the order). */
function EditSchedule({ d, so }: { d: AdminDeliveryShipmentDetailDto; so: AdminSubOrderDto | undefined }) {
  const refresh = useRefresh(d);
  const [open, setOpen] = React.useState(false);
  const [values, setValues] = React.useState<Record<ScheduleField, string>>({} as Record<ScheduleField, string>);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  const start = () => {
    const s: DeliveryScheduleDto = d.deliverySchedule;
    setValues(Object.fromEntries(SCHEDULE_FIELDS.map((f) => [f.key, toLocalInput(s[f.key])])) as Record<ScheduleField, string>);
    setReason("");
    setError(null);
    setOpen(true);
  };
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const body: UpdateDeliveryScheduleRequest = {
        ...(Object.fromEntries(SCHEDULE_FIELDS.map((f) => [f.key, fromLocalInput(values[f.key] ?? "")])) as Record<ScheduleField, string | null>),
        changeReason: reason.trim(),
        expectedRowVersion: so?.rowVersion ?? null,
      };
      await adminDeliveryService.updateSchedule(d.subOrderId, body);
      setOpen(false);
      await refresh();
    } catch (e) {
      setError(e);
      void refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="secondary" onClick={start} disabled={!so}>
        Edit schedule
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent
          title={`Schedule: ${d.subOrderNumber}`}
          description="Times are in your local time zone. Leave a field empty to clear it."
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={() => void submit()} loading={busy} disabled={!reason.trim()}>
                Save schedule
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <ErrorLine error={error} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {SCHEDULE_FIELDS.map((f) => (
                <FormField key={f.key} label={f.label} htmlFor={`sch-${f.key}`}>
                  <Input type="datetime-local" value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
                </FormField>
              ))}
            </div>
            <FormField label="Reason for change" htmlFor="sch-reason" required hint="Kept in the schedule history.">
              <Textarea rows={2} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />
            </FormField>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ScheduleCard({ d, so }: { d: AdminDeliveryShipmentDetailDto; so: AdminSubOrderDto | undefined }) {
  const s = d.deliverySchedule;
  const collection = isCollection(d.fulfillmentMethod);
  const window = (a: string | null, b: string | null) => (a || b ? `${formatUtcDateTime(a)} – ${formatUtcDateTime(b)}` : "—");
  return (
    <SectionCard>
      <PanelTitle title="Schedule" description={`Confirmation: ${humanize(s.scheduleConfirmationStatus)}${s.scheduleSource ? ` · set by ${humanize(s.scheduleSource)}` : ""}`} actions={<EditSchedule d={d} so={so} />} />
      <DetailList
        items={[
          { label: "Collection window", value: window(s.requestedCollectionWindowStartUtc, s.requestedCollectionWindowEndUtc) },
          { label: "Confirmed collection", value: formatUtcDateTime(s.confirmedCollectionAppointmentUtc) },
          ...(collection
            ? []
            : [
                { label: "Delivery window", value: window(s.requestedDeliveryWindowStartUtc, s.requestedDeliveryWindowEndUtc) },
                { label: "Confirmed delivery", value: formatUtcDateTime(s.confirmedDeliveryAppointmentUtc) },
              ]),
          { label: "Last changed", value: formatUtcDateTime(s.scheduleUpdatedAtUtc) },
        ]}
      />
      {s.requiresCarrierReconciliation && (
        <Notice tone="warning" className="mt-4">
          Needs checking with the carrier{s.carrierReconciliationNote ? `: ${s.carrierReconciliationNote}` : "."}
        </Notice>
      )}
    </SectionCard>
  );
}

function AddressCard({ d }: { d: AdminDeliveryShipmentDetailDto }) {
  const a = parseAddress(d.deliveryAddressSnapshotJson);
  if (isCollection(d.fulfillmentMethod) && !a) return null;
  return (
    <SectionCard>
      <PanelTitle title={isCollection(d.fulfillmentMethod) ? "Buyer address" : "Delivery address"} description="As captured at checkout." />
      {!a ? (
        <p className="text-sm text-muted-foreground">No address recorded.</p>
      ) : (
        <DetailList
          items={[
            { label: "Contact", value: [a.contactName, a.contactPhone].filter(Boolean).join(" · ") || "—" },
            ...(a.siteName || a.siteContactName ? [{ label: "Site", value: [a.siteName, a.siteContactName, a.siteContactPhone].filter(Boolean).join(" · ") }] : []),
            {
              label: "Address",
              full: true,
              value: addressLines(a).length ? (
                <span className="whitespace-pre-line">{addressLines(a).join("\n")}</span>
              ) : (
                (a.mapFormattedAddress ?? "—")
              ),
            },
            ...(a.mapFormattedAddress && addressLines(a).length ? [{ label: "Map address", value: a.mapFormattedAddress, full: true }] : []),
            ...(a.deliveryNotes ? [{ label: "Delivery notes", value: a.deliveryNotes, full: true }] : []),
          ]}
        />
      )}
    </SectionCard>
  );
}

/** Carrier booking: only when the server returned one. Manual delivery has none, and nothing is invented. */
function BookingCard({ d }: { d: AdminDeliveryShipmentDetailDto }) {
  const b = d.booking;
  if (!b) return null;
  const items: Array<{ label: string; value: React.ReactNode }> = [
    { label: "Provider", value: b.providerName },
    { label: "Booking status", value: <StatusPill value={b.bookingStatus} /> },
  ];
  const add = (label: string, v: React.ReactNode | null | undefined) => v != null && v !== "" && items.push({ label, value: v });
  add("Provider status", b.providerStatus ? <StatusPill value={b.providerStatus} /> : null);
  add("Provider reference", b.providerOrderId);
  add("Request id", b.providerRequestId);
  add("Driver", [b.driverName, b.driverVehicleNumber, b.driverVehicleType].filter(Boolean).join(" · ") || null);
  add("Estimated pickup", b.estimatedPickupTimeUtc ? formatUtcDateTime(b.estimatedPickupTimeUtc) : null);
  add("Reconciliation", b.reconciliationStatus ? humanize(b.reconciliationStatus) : null);
  add("Manual reconciliation", b.requiresManualReconciliation ? (b.manualReconciliationReason ?? "Required") : null);
  add("Cancellation", b.carrierCancellationStatus ? humanize(b.carrierCancellationStatus) : null);
  add("Last error", b.lastErrorMessage ?? b.lastErrorCode);
  add(
    "Tracking",
    b.trackingUrl ? (
      <a href={b.trackingUrl} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">
        Open provider tracking
      </a>
    ) : null,
  );
  return (
    <SectionCard>
      <PanelTitle title="Carrier booking" />
      <DetailList items={items} />
    </SectionCard>
  );
}

function FinancialCard({ d }: { d: AdminDeliveryShipmentDetailDto }) {
  const f = d.financialBreakdown;
  if (!f) return null;
  const cur = d.booking?.currency ?? "AED";
  const money: Array<[string, number | null]> = [
    ["Delivery charged to buyer", f.originalCustomerDeliveryCharge],
    ["Invoiced delivery", f.originalInvoiceDeliveryComponent],
    ["Quoted provider fare", f.originalQuotedProviderFare],
    ["StockOut markup", f.originalStockoutMarkup],
    ["Booked provider fare", f.bookedEstimatedProviderFare],
    ["Actual provider fare", f.finalActualProviderFare],
    ["Actual vs booked", f.actualVsBookedFareVariance],
    ["Actual vs quoted", f.actualVsQuotedFareVariance],
    ["Buyer delivery refund due", f.buyerDeliveryRefundEntitlement || null],
    ["Retained delivery charge", f.retainedDeliveryCharge || null],
    ["Seller delivery liability", f.sellerDeliveryLiability || null],
    ["Liability recovered", f.confirmedLiabilityRecovery || null],
    ["Liability outstanding", f.outstandingLiability || null],
  ];
  const items = money.filter(([, v]) => v != null).map(([label, v]) => ({ label, value: formatMoney(v, cur) }));
  if (f.fareReconciliationStatus) items.push({ label: "Fare reconciliation", value: humanize(f.fareReconciliationStatus) });
  if (f.financialReconciliationStatus) items.push({ label: "Financial reconciliation", value: humanize(f.financialReconciliationStatus) });
  if (!items.length) return null;
  return (
    <SectionCard>
      <PanelTitle title="Delivery money" />
      <DetailList items={items} columns={3} />
    </SectionCard>
  );
}

type ExceptionAction = { kind: "ack" | "resolve"; ex: ShipmentDeliveryExceptionDto };

function ExceptionDialog({ action, onClose, onDone }: { action: ExceptionAction | null; onClose: () => void; onDone: () => Promise<unknown> }) {
  const [ackStatus, setAckStatus] = React.useState<AcknowledgeDeliveryExceptionRequest["status"]>("ACKNOWLEDGED");
  const [resolveAction, setResolveAction] = React.useState<ResolveDeliveryExceptionRequest["action"]>("RESOLVED");
  const [source, setSource] = React.useState("");
  const [reference, setReference] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    if (!action) return;
    setAckStatus("ACKNOWLEDGED");
    setResolveAction("RESOLVED");
    setSource("");
    setReference("");
    setNotes("");
    setError(null);
  }, [action]);

  if (!action) return null;
  const ack = action.kind === "ack";
  const valid = ack || (source.trim() && reference.trim() && notes.trim());
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (ack) await adminDeliveryService.acknowledgeException(action.ex.exceptionId, { status: ackStatus, notes: notes.trim() || null, expectedRowVersion: action.ex.rowVersion });
      else
        await adminDeliveryService.resolveException(action.ex.exceptionId, {
          action: resolveAction,
          evidenceSource: source.trim(),
          evidenceReference: reference.trim(),
          resolutionNotes: notes.trim(),
          expectedRowVersion: action.ex.rowVersion,
        });
      await onDone();
      onClose();
    } catch (e) {
      setError(e);
      void onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !busy && !o && onClose()}>
      <DialogContent
        title={ack ? "Acknowledge exception" : "Close exception"}
        description={action.ex.summary}
        footer={
          <>
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} loading={busy} disabled={!valid}>
              {ack ? "Acknowledge" : "Save"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <ErrorLine error={error} />
          {ack ? (
            <FormField label="Status" htmlFor="ex-status">
              <NativeSelect value={ackStatus} onChange={(e) => setAckStatus(e.target.value as typeof ackStatus)}>
                <option value="ACKNOWLEDGED">Acknowledged</option>
                <option value="UNDER_INVESTIGATION">Under investigation</option>
              </NativeSelect>
            </FormField>
          ) : (
            <>
              <FormField label="Outcome" htmlFor="ex-action">
                <NativeSelect value={resolveAction} onChange={(e) => setResolveAction(e.target.value as typeof resolveAction)}>
                  <option value="RESOLVED">Resolved</option>
                  <option value="EVIDENCE_RECORDED">Evidence recorded (keep open)</option>
                  <option value="DISMISSED">Dismissed</option>
                </NativeSelect>
              </FormField>
              <FormField label="Evidence source" htmlFor="ex-source" required hint="For example: call with seller, driver photo, delivery note.">
                <Input value={source} maxLength={100} onChange={(e) => setSource(e.target.value)} />
              </FormField>
              <FormField label="Evidence reference" htmlFor="ex-ref" required>
                <Input value={reference} maxLength={200} onChange={(e) => setReference(e.target.value)} />
              </FormField>
            </>
          )}
          <FormField label="Notes" htmlFor="ex-notes" required={!ack}>
            <Textarea rows={3} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ExceptionsCard({ d }: { d: AdminDeliveryShipmentDetailDto }) {
  const refresh = useRefresh(d);
  const [action, setAction] = React.useState<ExceptionAction | null>(null);
  return (
    <SectionCard>
      <PanelTitle title="Exceptions" description={d.exceptions.length ? undefined : "No delivery exceptions."} />
      {d.exceptions.length > 0 && (
        <ul className="divide-y divide-border">
          {d.exceptions.map((ex) => (
            <li key={ex.exceptionId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">{humanize(ex.exceptionType)}</span>
                  <StatusPill value={ex.severity} />
                  <StatusPill value={ex.status} />
                </div>
                <p className="text-sm text-foreground">{ex.summary}</p>
                {ex.recommendedAction && <p className="text-sm text-muted-foreground">Suggested: {ex.recommendedAction}</p>}
                {ex.resolutionNotes && (
                  <p className="text-sm text-muted-foreground">
                    Outcome: {ex.resolutionNotes}
                    {ex.resolutionEvidenceSource ? ` (${ex.resolutionEvidenceSource}${ex.resolutionEvidenceRef ? `, ${ex.resolutionEvidenceRef}` : ""})` : ""}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {humanize(ex.source)} · raised {formatUtcDateTime(ex.createdAtUtc)}
                  {ex.resolvedAtUtc ? ` · closed ${formatUtcDateTime(ex.resolvedAtUtc)}` : ""}
                </p>
              </div>
              {!isClosed(ex.status) && (
                <div className="flex shrink-0 gap-2">
                  {ex.status.toUpperCase() === "OPEN" && (
                    <Button size="sm" variant="secondary" onClick={() => setAction({ kind: "ack", ex })}>
                      Acknowledge
                    </Button>
                  )}
                  <Button size="sm" onClick={() => setAction({ kind: "resolve", ex })}>
                    Resolve
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <ExceptionDialog action={action} onClose={() => setAction(null)} onDone={refresh} />
    </SectionCard>
  );
}

function HistoryCard({ d }: { d: AdminDeliveryShipmentDetailDto }) {
  if (!d.evidence.length && !d.scheduleAudit.length && !d.lifecycleTimeline.length) return null;
  return (
    <SectionCard>
      <PanelTitle title="History" />
      <div className="space-y-5 text-sm">
        {d.evidence.length > 0 && (
          <div>
            <h3 className="mb-2 font-medium text-foreground">Delivery proof</h3>
            <ul className="space-y-1.5">
              {d.evidence.map((e) => (
                <li key={e.evidenceId} className="text-muted-foreground">
                  <span className="text-foreground">{humanize(e.evidenceType)}</span> · {e.documentReference} · {humanize(e.verificationStatus)} · {formatUtcDateTime(e.recordedAtUtc)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {d.scheduleAudit.length > 0 && (
          <div>
            <h3 className="mb-2 font-medium text-foreground">Schedule changes</h3>
            <ul className="space-y-1.5">
              {d.scheduleAudit.map((a) => (
                <li key={a.scheduleAuditId} className="text-muted-foreground">
                  {formatUtcDateTime(a.changedAtUtc)} · {humanize(a.actorRole)} · <span className="text-foreground">{a.changeReason}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {d.lifecycleTimeline.length > 0 && (
          <div>
            <h3 className="mb-2 font-medium text-foreground">Events</h3>
            <ul className="space-y-1.5">
              {d.lifecycleTimeline.map((e) => (
                <li key={e.lifecycleEventId} className="text-muted-foreground">
                  {formatUtcDateTime(e.observedAtUtc)} · <span className="text-foreground">{humanize(e.eventType)}</span>
                  {e.notes ? ` · ${e.notes}` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </SectionCard>
  );
}

export default function DeliveryDetailPage() {
  const { subOrderId = "" } = useParams();
  const q = useQuery({ queryKey: adminDeliveryKeys.detail(subOrderId), queryFn: ({ signal }) => adminDeliveryService.detail(subOrderId, signal), retry: false });
  const orderId = q.data?.orderId;
  // The shipment DTO has no rowVersion; the sub-order's comes from the order (also used by DeliveryUpdate).
  const order = useQuery({ queryKey: adminOrderKeys.detail(orderId ?? ""), queryFn: ({ signal }) => adminOrdersService.detail(orderId!, signal), enabled: !!orderId, retry: false });
  const so = order.data?.order.subOrders.find((s) => s.subOrderId === subOrderId);

  if (q.isLoading) return <PageSkeleton />;
  if (q.error || !q.data)
    return (
      <SectionCard>
        <ErrorState error={q.error} title={deliveryError(q.error)} onRetry={() => void q.refetch()} />
      </SectionCard>
    );
  const d = q.data;
  const seller = d.sellerTradingName || d.sellerLegalName || d.sellerOrganizationId;

  return (
    <>
      <Link to="/delivery" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground sm:px-3">
        <ArrowLeftIcon className="size-4" aria-hidden /> Deliveries
      </Link>
      <PageHeader
        eyebrow="Shipment"
        title={d.subOrderNumber}
        description={
          <>
            Part of order{" "}
            <Link to={`/orders/${d.orderId}`} className="underline underline-offset-4">
              {d.orderNumber}
            </Link>
          </>
        }
        actions={<RefreshButton onClick={() => void Promise.all([q.refetch(), order.refetch()])} spinning={q.isFetching} />}
      />
      <div className="space-y-4">
        <SectionCard>
          <PanelTitle title="Overview" actions={so ? <DeliveryUpdate orderId={d.orderId} so={so} /> : undefined} />
          <DetailList
            columns={3}
            items={[
              { label: "Seller", value: seller },
              { label: "Buyer organisation", value: d.buyerOrganizationId ?? "Individual buyer" },
              { label: "Order status", value: <StatusPill value={d.subOrderStatus} /> },
              { label: "Method", value: methodLabel(d.fulfillmentMethod) },
              { label: "Fulfilment", value: <StatusPill value={d.fulfillmentStatus} /> },
              { label: "Handled by", value: providerLabel(d.booking?.providerName, d.fulfillmentMethod) },
              ...(d.collectionReference ? [{ label: "Collection reference", value: d.collectionReference }] : []),
              ...(d.collectionReadyAtUtc ? [{ label: "Ready for collection", value: formatUtcDateTime(d.collectionReadyAtUtc) }] : []),
              ...(d.collectionInstructions ? [{ label: "Collection instructions", value: d.collectionInstructions, full: true }] : []),
            ]}
          />
          {order.error && (
            <Notice tone="warning" className="mt-4">
              The order couldn't be loaded, so fulfilment and schedule changes are unavailable. Refresh to try again.
            </Notice>
          )}
        </SectionCard>
        <ExceptionsCard d={d} />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ScheduleCard d={d} so={so} />
          <AddressCard d={d} />
        </div>
        <BookingCard d={d} />
        <FinancialCard d={d} />
        <HistoryCard d={d} />
      </div>
    </>
  );
}
