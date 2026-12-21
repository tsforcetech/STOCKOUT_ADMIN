import { showVat } from "@/lib/tax";
import * as React from "react";
import { Link, useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftIcon, ImageIcon } from "@phosphor-icons/react";
import { PageHeader, DetailList } from "@/components/common/page-header";
import { SectionCard, RefreshButton } from "@/components/common/section-card";
import { CopyButton } from "@/components/common/copy-button";
import { FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/misc";
import { NativeSelect, Textarea } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ErrorState, PageSkeleton } from "@/components/feedback/states";
import { isApiError } from "@/lib/api/errors";
import { formatMoney, formatNumber, humanize } from "@/lib/utils/format";
import { newId } from "@/lib/utils/id";
import { DeliveryBookingsPanel } from "./delivery-bookings-panel";
import { buildConfirmLines, canPartiallyConfirm, orderedQty, type LineDraft } from "./partial-confirm";
import { Input } from "@/components/ui/input";
import { InvoiceRecovery } from "./invoice-recovery";
import type { AdminDeliveryPricingBreakdownDto, AdminOrderDetailDto, AdminSubOrderDto, AdminTimelineEventDto } from "@/api/types/admin-orders";
import { adminOrderKeys, adminOrdersService } from "@/services/admin-orders.service";
import { nonCardPaymentKeys, nonCardPaymentsService } from "@/services/non-card-payments.service";
import { Notice, PanelTitle, fmtUtc } from "@/features/listings/shared";
import { env } from "@/config/env";
import { DeliveryProof, DeliveryUpdate } from "./delivery-panel";
import { ADMIN_ORDER_MESSAGES, OrderStatusBadge, PaymentBadge, SubStatusBadge, canCancelOrder, deliveryModeLabel, effectiveOrderStatus, isNonCardMethod, showFulfilmentBadge } from "./order-labels";
import { BuyerCompany } from "@/features/listings/shared";

export const adminMessage = (e: unknown) => (isApiError(e) && e.code && ADMIN_ORDER_MESSAGES[e.code]) || (isApiError(e) ? e.message : "Something went wrong.");

function timeLeft(so: AdminSubOrderDto) {
  if (so.status !== "PENDING_CONFIRMATION") return null;
  if (so.isOverdue) return <Badge tone="danger">Confirmation overdue</Badge>;
  if (so.timeRemainingSeconds == null) return null;
  const m = Math.max(0, Math.floor(so.timeRemainingSeconds / 60));
  return <span className="text-xs text-muted-foreground">{m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`} left to confirm</span>;
}

function SellerPart({ so, currency, orderId }: { so: AdminSubOrderDto; currency: string; orderId: string }) {
  return (
    <div className="rounded-lg border border-border">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border bg-surface-muted px-4 py-3">
        <div className="min-w-0">
          <p className="font-medium text-foreground">{so.sellerLegalName || so.sellerTradingName || "Seller"}</p>
          <p className="font-mono text-xs text-muted-foreground">{so.subOrderNumber}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <SubStatusBadge value={so.status} />
          {showFulfilmentBadge(so.status, so.fulfillmentStatus) && <SubStatusBadge value={so.fulfillmentStatus!} />}
          {so.isEscalated && <Badge tone="warning">Escalated</Badge>}
          {so.isPartiallyConfirmed && <Badge tone="warning">Partly accepted</Badge>}
        </div>
      </div>
      <ul className="divide-y divide-border">
        {so.items.map((it) => (
          <li key={it.orderLineId} className="flex items-center gap-3 px-4 py-3 text-sm">
            <ItemThumb path={it.thumbnailUrlSnapshot} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-foreground">{it.titleSnapshot || "Item"}</p>
              <p className="text-xs text-muted-foreground">
                {it.isWholeLot ? "Whole lot" : `Qty ${formatNumber(it.quantity)}`} · {formatMoney(it.unitPrice, it.currency)} each
              </p>
              {it.rejectedQuantity != null && it.rejectedQuantity > 0 && (
                <p className="text-xs text-warning-soft-foreground" data-testid="partial-line">
                  Seller accepted {formatNumber(it.acceptedQuantity ?? 0)} of {formatNumber(orderedQty(it))} · {formatNumber(it.rejectedQuantity)} not supplied
                  {it.partialRejectionReason ? ` — ${it.partialRejectionReason}` : ""}
                </p>
              )}
            </div>
            <span className="shrink-0 font-medium">{formatMoney(it.lineTotal, it.currency)}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-sm">
        <span className="text-muted-foreground">
          {so.sellerConfirmedAtUtc ? `Confirmed ${fmtUtc(so.sellerConfirmedAtUtc)}` : so.sellerRejectedAtUtc ? `Rejected ${fmtUtc(so.sellerRejectedAtUtc)}` : so.confirmationDeadlineUtc ? `Confirm by ${fmtUtc(so.confirmationDeadlineUtc)}` : ""}
          {deliveryModeLabel(so.deliveryMode, so.deliveryModeLabel) ? ` · ${deliveryModeLabel(so.deliveryMode, so.deliveryModeLabel)}` : so.fulfillmentMethod ? ` · ${humanize(so.fulfillmentMethod)}` : ""}
        </span>
        {timeLeft(so)}
        <span className="font-medium">Seller total {formatMoney(so.subOrderTotal, currency)}</span>
      </div>
      {(so.dispatchedAtUtc || so.carrierName || so.trackingNumber) && (
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground" data-testid="seller-dispatch">
          {[so.dispatchedAtUtc ? `Seller dispatched ${fmtUtc(so.dispatchedAtUtc)}` : "Seller dispatched", so.carrierName, so.trackingNumber ? `Tracking ${so.trackingNumber}` : null].filter(Boolean).join(" · ")}
        </p>
      )}
      {so.sellerRejectionReason && <p className="border-t border-border px-4 py-2 text-sm text-danger">Reason: {so.sellerRejectionReason}</p>}
      {so.status === "PENDING_CONFIRMATION" && <ActForSeller so={so} />}
      <DeliveryUpdate orderId={orderId} so={so} />
      <DeliveryProof so={so} />
    </div>
  );
}

const VIA = [
  { value: "PHONE", label: "Phone call" },
  { value: "EMAIL", label: "Email" },
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "IN_PERSON", label: "In person" },
];

function SellerContact({ so }: { so: AdminSubOrderDto }) {
  const c = so.sellerContact;
  if (!c) return null;
  const rows = [
    c.contactPersonName && { k: "Contact", v: c.contactPersonName },
    c.phoneNumber && { k: "Phone", v: <a className="text-primary underline" href={`tel:${c.phoneNumber}`}>{c.phoneNumber}</a> },
    c.emailAddress && { k: "Email", v: <a className="text-primary underline" href={`mailto:${c.emailAddress}`}>{c.emailAddress}</a> },
  ].filter(Boolean) as { k: string; v: React.ReactNode }[];
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm" aria-label="Seller contact">
      {rows.length ? (
        rows.map((r) => (
          <React.Fragment key={r.k}>
            <dt className="text-muted-foreground">{r.k}</dt>
            <dd className="min-w-0 break-words">{r.v}</dd>
          </React.Fragment>
        ))
      ) : (
        <dd className="col-span-2 text-muted-foreground">No phone or email on file for {c.organizationName || "this seller"}.</dd>
      )}
    </dl>
  );
}

/**
 * E5: while a part waits for the seller, an admin can call the seller and accept or reject it for them. Buttons show
 * only when the server lists CONFIRM_FOR_SELLER / REJECT_FOR_SELLER for this part (closed escalation, cancelled or
 * expired order → none). Each attempt keeps one idempotency key for retries and sends the part's rowVersion.
 */
function ActForSeller({ so }: { so: AdminSubOrderDto }) {
  const qc = useQueryClient();
  const ops = so.allowedOperations ?? [];
  const canConfirm = ops.includes("CONFIRM_FOR_SELLER");
  const canReject = ops.includes("REJECT_FOR_SELLER");
  const [mode, setMode] = React.useState<"confirm" | "reject" | null>(null);
  const [via, setVia] = React.useState("PHONE");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const [partial, setPartial] = React.useState(false);
  const [drafts, setDrafts] = React.useState<Record<string, LineDraft>>({});
  const key = React.useRef("");
  const partialAllowed = canPartiallyConfirm(so);
  const decision = partial ? buildConfirmLines(so.items, drafts) : null;
  const partialInvalid = !!decision && (Object.keys(decision.errors).length > 0 || decision.allZero);

  const open = (m: "confirm" | "reject") => {
    key.current = `admin_so_${m}_${newId()}`;
    setPartial(false);
    setDrafts({});
    setReason("");
    setError(null);
    setMode(m);
  };

  const submit = async () => {
    if (!mode) return;
    setBusy(true);
    setError(null);
    try {
      const r = reason.trim();
      if (mode === "confirm") {
        const lines = decision?.lines;
        await adminOrdersService.confirmForSeller(so.subOrderId, { reason: r, contactedSellerVia: via, rowVersion: so.rowVersion, idempotencyKey: key.current, ...(lines ? { lines } : {}) });
        setDone(
          lines
            ? "Part accepted for the seller. The buyer pays only for the accepted quantities; the rest is released."
            : "Accepted for the seller. The seller and buyer are notified and the order moves on as if the seller accepted it.",
        );
      } else {
        await adminOrdersService.rejectForSeller(so.subOrderId, { reasonCode: "", reason: r, note: null, rowVersion: so.rowVersion, idempotencyKey: key.current });
        setDone("Rejected for the seller. The buyer is notified and is not charged for this part.");
      }
      setMode(null);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
      await qc.invalidateQueries({ queryKey: adminOrderKeys.all });
    }
  };

  if (done) {
    return (
      <div className="border-t border-border px-4 py-3">
        <Notice title="Done">{done}</Notice>
      </div>
    );
  }

  return (
    <div className="space-y-3 border-t border-border px-4 py-3">
      <Notice tone="warning" title="Waiting for the seller to accept">
        {canConfirm || canReject
          ? "Call the seller. If they agree, accept or reject the order for them here."
          : "Ask the seller to accept or reject it in their Orders page."}
        {so.confirmationDeadlineUtc ? ` Deadline: ${fmtUtc(so.confirmationDeadlineUtc)}.` : ""}
        <SellerContact so={so} />
      </Notice>
      {(canConfirm || canReject) && !mode && (
        <div className="flex flex-wrap gap-2">
          {canConfirm && (
            <Button variant="action" size="sm" onClick={() => open("confirm")}>
              Accept for seller
            </Button>
          )}
          {canReject && (
            <Button variant="danger" size="sm" onClick={() => open("reject")}>
              Reject for seller
            </Button>
          )}
        </div>
      )}
      {mode && (
        <form
          className="space-y-3"
          aria-label={mode === "confirm" ? "Accept for seller" : "Reject for seller"}
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim() && !partialInvalid) void submit();
          }}
        >
          {error ? <Notice tone="danger">{adminMessage(error)}</Notice> : null}
          {mode === "confirm" && partialAllowed && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={partial}
                onChange={(e) => {
                  key.current = `admin_so_confirm_${newId()}`;
                  setPartial(e.target.checked);
                }}
              />
              The seller can supply only part of the order
            </label>
          )}
          {mode === "confirm" && partial && (
            <PartialLines items={so.items} drafts={drafts} errors={decision?.errors ?? {}} onChange={(id, d) => {
              key.current = `admin_so_confirm_${newId()}`;
              setDrafts((prev) => ({ ...prev, [id]: d }));
            }} />
          )}
          {mode === "confirm" && decision?.allZero && <Notice tone="warning">Nothing is accepted. Use “Reject for seller” instead.</Notice>}
          {mode === "confirm" && (
            <FormField label="How did you reach the seller?" htmlFor={`via-${so.subOrderId}`} required>
              <NativeSelect id={`via-${so.subOrderId}`} value={via} onChange={(e) => setVia(e.target.value)}>
                {VIA.map((v) => (
                  <option key={v.value} value={v.value}>
                    {v.label}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          )}
          <FormField
            label={mode === "confirm" ? "What did the seller say?" : "Why is it rejected?"}
            htmlFor={`act-reason-${so.subOrderId}`}
            required
            hint={mode === "confirm" ? "Recorded in the order history with your name." : "Shown to the buyer and recorded with your name."}
          >
            <Textarea id={`act-reason-${so.subOrderId}`} rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" variant={mode === "confirm" ? "action" : "danger"} loading={busy} disabled={!reason.trim() || partialInvalid}>
              {mode === "confirm" ? (decision?.lines ? "Accept part for seller" : "Accept for seller") : "Reject for seller"}
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setMode(null)}>
              Back
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

/** FE18-08C: accepted quantity per item, with a reason wherever less than ordered is accepted. */
function PartialLines({ items, drafts, errors, onChange }: { items: AdminSubOrderDto["items"]; drafts: Record<string, LineDraft>; errors: Record<string, string>; onChange: (id: string, d: LineDraft) => void }) {
  return (
    <ul className="space-y-3" aria-label="Accepted quantities">
      {items.map((it) => {
        const ordered = orderedQty(it);
        const d = drafts[it.orderLineId] ?? { qty: String(ordered), reason: "" };
        const reduced = Number(d.qty) < ordered;
        return (
          <li key={it.orderLineId} className="rounded-md border border-border p-3 text-sm">
            <p className="font-medium text-foreground">{it.titleSnapshot || "Item"}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label htmlFor={`acc-${it.orderLineId}`} className="text-muted-foreground">
                Accepted
              </label>
              <Input
                id={`acc-${it.orderLineId}`}
                inputMode="decimal"
                className="h-9 w-28 text-right"
                value={d.qty}
                aria-invalid={!!errors[it.orderLineId]}
                onChange={(e) => onChange(it.orderLineId, { ...d, qty: e.target.value })}
              />
              <span className="text-muted-foreground">of {formatNumber(ordered)} ordered{it.isWholeLot ? " (whole lot)" : ""}</span>
            </div>
            {reduced && (
              <Input
                aria-label={`Why less of ${it.titleSnapshot || "this item"}`}
                placeholder="Why less? (shown to the buyer)"
                maxLength={500}
                className="mt-2 h-9"
                value={d.reason}
                onChange={(e) => onChange(it.orderLineId, { ...d, reason: e.target.value })}
              />
            )}
            {errors[it.orderLineId] && <p className="mt-1 text-xs text-danger-soft-foreground">{errors[it.orderLineId]}</p>}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Bank transfer / cheque orders: the obligation lives in the Payments page (Finance reviews buyer proof and records the
 * receipt there). Found by the order's payment reference; shown only when one exists.
 */
function BankPayment({ reference, orderCancelled = false }: { reference: string; orderCancelled?: boolean }) {
  const query = { page: 1, pageSize: 1, paymentReference: reference };
  const q = useQuery({ queryKey: nonCardPaymentKeys.list(query), queryFn: ({ signal }) => nonCardPaymentsService.list(query, signal), retry: false });
  const ob = q.data?.items?.[0];
  if (!ob) return null;
  const proof = ob.obligationStatus === "EVIDENCE_SUBMITTED" || ob.evidenceStatus === "SUBMITTED";
  const method = ob.paymentMethod === "CHEQUE" ? "Cheque" : "Bank transfer";
  const cleared = !!ob.clearedAtUtc || ob.obligationStatus === "CLEARED";
  // Cancelled order whose payment the server still shows as open: say so, and never invite recording a receipt.
  const openOnCancelled = orderCancelled && !cleared && !(ob.confirmedReceivedAmount > 0);
  return (
    <SectionCard>
      <PanelTitle title={`${method} payment`} />
      {openOnCancelled && (
        <Notice tone="danger" className="mb-3" title="Order cancelled: don't record a receipt">
          This order is cancelled, but the server still shows its payment as {humanize(ob.obligationStatus).toLowerCase()}. Nothing is due from the buyer. Don&apos;t record a bank
          receipt for it. If the buyer pays anyway, it needs a refund.
        </Notice>
      )}
      {proof && !openOnCancelled && (
        <Notice tone="warning" className="mb-3" title="Buyer sent payment proof">
          Check the bank statement, then review the proof and record the receipt.
        </Notice>
      )}
      <DetailList
        columns={1}
        items={[
          { label: "Status", value: humanize(ob.obligationStatus) },
          { label: "Reference", value: <span className="font-mono text-xs">{ob.paymentReference}</span> },
          { label: "Expected", value: formatMoney(ob.expectedAmount, ob.currency) },
          { label: "Received (confirmed)", value: formatMoney(ob.confirmedReceivedAmount, ob.currency) },
          { label: "Pay by", value: fmtUtc(ob.reservationDeadlineUtc) },
        ]}
      />
      <Button asChild variant={proof && !openOnCancelled ? "action" : "secondary"} className="mt-3 w-full">
        <Link to={`/payments?view=noncard&obligation=${ob.obligationId}`}>{openOnCancelled ? "View payment record" : proof ? "Review proof & record payment" : "Open payment"}</Link>
      </Button>
    </SectionCard>
  );
}

const ACTOR: Record<string, string> = { STRIPE_PROVIDER_OR_SYSTEM: "Stripe / system", SYSTEM: "System" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The server sends a raw user id for people: show "User" rather than the id. */
const actorLabel = (a: string) => ACTOR[a] ?? (UUID.test(a.trim()) ? "User" : a);
/** System bookkeeping ("Hydrated order state", → Draft) means nothing to an admin reading the order. */
const isInternal = (ev: AdminTimelineEventDto) => /^hydrated\b/i.test((ev.description ?? "").trim()) || (ev.toStatus ?? "").toUpperCase() === "DRAFT";

function Timeline({ events }: { events: AdminTimelineEventDto[] }) {
  if (!events.length) return <p className="text-sm text-muted-foreground">No events recorded yet.</p>;
  return (
    <ol className="space-y-3 text-sm" aria-label="Order timeline">
      {events.filter((ev) => !isInternal(ev)).map((ev) => (
        <li key={ev.eventId} className="border-l-2 border-border pl-3">
          <p className="font-medium text-foreground">
            {humanize(ev.eventType)}
            {ev.subOrderNumber && <span className="ml-1.5 font-mono text-xs font-normal text-muted-foreground">{ev.subOrderNumber}</span>}
          </p>
          <p className="text-xs text-muted-foreground">
            {fmtUtc(ev.occurredAtUtc)}
            {ev.actor ? ` · ${actorLabel(ev.actor)}` : ""}
            {ev.fromStatus && ev.toStatus && ev.fromStatus !== ev.toStatus ? ` · ${humanize(ev.fromStatus)} → ${humanize(ev.toStatus)}` : ""}
          </p>
          {ev.description && <p className="mt-1 text-body">{ev.description}</p>}
        </li>
      ))}
    </ol>
  );
}

/** Cancel the whole order: reasoned, confirmed, same idempotency key for retries of this attempt, with the order's rowVersion. */
function CancelOrder({ d }: { d: AdminOrderDetailDto }) {
  const qc = useQueryClient();
  const o = d.order;
  const [reason, setReason] = React.useState("");
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const key = React.useRef(`admin_ord_cancel_${newId()}`);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminOrdersService.cancelOrder(o.orderId, { reason: reason.trim(), idempotencyKey: key.current, expectedRowVersion: o.rowVersion });
      setDone(res.message || "Order cancelled.");
    } catch (err) {
      setError(err);
    } finally {
      setConfirm(false);
      setBusy(false);
      await qc.invalidateQueries({ queryKey: adminOrderKeys.all });
    }
  };

  if (done) return <Notice title="Order cancelled">{done}</Notice>;
  return (
    <div className="space-y-3">
      {error ? <Notice tone="danger">{adminMessage(error)}</Notice> : null}
      <FormField label="Reason for cancelling" htmlFor="ord-reason" required hint="Recorded in the order history.">
        <Textarea id="ord-reason" rows={3} value={reason} maxLength={1000} onChange={(ev) => setReason(ev.target.value)} />
      </FormField>
      <Button variant="danger" className="w-full" disabled={!reason.trim() || busy} onClick={() => setConfirm(true)}>
        Cancel order
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Cancel order ${o.orderNumber}?`}
        description="Every seller's part is cancelled, the card hold is released without charging the buyer, and the items go back on sale. This can't be undone."
        confirmLabel="Cancel order"
        loading={busy}
        onConfirm={() => void submit()}
      />
    </div>
  );
}

/**
 * Item photo from the order snapshot. The snapshot holds the gateway-relative file route
 * ("/api/v1/files/{id}/download"), so it must be resolved against the API host, not this site; a photo that can't be
 * loaded (e.g. the listing is no longer public) falls back to the placeholder.
 */
export const orderAssetUrl = (path: string | null | undefined) => (!path ? null : /^https?:\/\//.test(path) ? path : `${env.apiBaseUrl}${path.startsWith("/") ? path : `/${path}`}`);

export function ItemThumb({ path }: { path: string | null | undefined }) {
  const [failed, setFailed] = React.useState(false);
  const src = orderAssetUrl(path);
  if (!src || failed)
    return (
      <span className="grid size-11 shrink-0 place-items-center rounded-md bg-surface-muted text-muted-foreground">
        <ImageIcon className="size-5" aria-hidden />
      </span>
    );
  return <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className="size-11 shrink-0 rounded-md object-cover" />;
}

export default function OrderDetailPage() {
  const { orderId = "" } = useParams();
  const q = useQuery({ queryKey: adminOrderKeys.detail(orderId), queryFn: ({ signal }) => adminOrdersService.detail(orderId, signal) });
  const tl = useQuery({ queryKey: adminOrderKeys.timeline(orderId), queryFn: ({ signal }) => adminOrdersService.timeline(orderId, signal), enabled: !!q.data });

  if (q.isLoading) return <PageSkeleton />;
  if (q.error || !q.data) {
    const notFound = isApiError(q.error) && q.error.status === 404 && q.error.code !== "unmatched_gateway_route";
    return notFound ? (
      <Notice tone="warning" title="Order not found">
        The link may be wrong.{" "}
        <Link to="/orders" className="underline underline-offset-4">
          Back to orders
        </Link>
      </Notice>
    ) : (
      <ErrorState error={q.error} onRetry={() => void q.refetch()} />
    );
  }
  const d = q.data;
  const o = d.order;
  const p = d.payment;
  const cur = o.currency || "AED";
  const captured = p?.isPaymentCaptured ?? false;
  const stage = effectiveOrderStatus(o);
  const cancellable = canCancelOrder(stage, captured, p?.capturedAmount ?? 0);
  const nonCard = isNonCardMethod(p?.paymentMethod);
  // Only meaningful for cards: a bank receipt sets capturedAmount without the card-style captured flag.
  const recordsDisagree = !nonCard && !captured && (p?.capturedAmount ?? 0) > 0;

  return (
    <>
      <Link to="/orders" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Orders
      </Link>
      <PageHeader
        eyebrow="Order"
        title={o.orderNumber}
        description={`Placed ${fmtUtc(o.orderDateUtc)} · ${o.subOrders.length} seller${o.subOrders.length === 1 ? "" : "s"} · ${formatMoney(o.totalPayableAmount, cur)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge value={stage} />
            <PaymentBadge status={p?.requiresReconciliation ? "RECONCILIATION_REQUIRED" : o.paymentStatus} captured={captured} capturedAmount={p?.capturedAmount} nonCard={nonCard} orderCancelled={stage === "CANCELLED"} />
            <RefreshButton onClick={() => (void q.refetch(), void tl.refetch())} spinning={q.isFetching} />
          </div>
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="space-y-4">
          <SectionCard>
            <PanelTitle title="Sellers and items" />
            <div className="mb-4 space-y-3">
              {o.subOrders.map((so) => (
                <SellerPart key={so.subOrderId} so={so} currency={cur} orderId={o.orderId} />
              ))}
            </div>
            <DetailList
              columns={3}
              items={[
                { label: "Materials", value: formatMoney(o.aggregateMaterialAmount, cur) },
                ...(showVat(o.applicableMaterialVat + o.deliveryVatAmount) ? [{ label: "VAT", value: formatMoney(o.applicableMaterialVat + o.deliveryVatAmount, cur) }] : []),
                { label: "Delivery", value: formatMoney(o.deliveryAmount, cur) },
                { label: "Total", value: <span className="font-bold">{formatMoney(o.totalPayableAmount, cur)}</span> },
              ]}
            />
            {d.deliveryPricingBreakdown && <DeliveryPricing b={d.deliveryPricingBreakdown} />}
          </SectionCard>
          {!!d.deliveryBookings?.length && (
            <SectionCard>
              <DeliveryBookingsPanel orderId={o.orderId} bookings={d.deliveryBookings} />
            </SectionCard>
          )}
          <SectionCard>
            <InvoiceRecovery orderId={o.orderId} orderNumber={o.orderNumber} captured={captured || o.paymentStatus === "CAPTURED" || o.paymentStatus === "PAID"} />
          </SectionCard>
          <SectionCard>
            <PanelTitle title="Timeline" description="Only events the system recorded, oldest first." />
            {tl.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : tl.error ? <ErrorState error={tl.error} onRetry={() => void tl.refetch()} /> : <Timeline events={tl.data?.events ?? []} />}
          </SectionCard>
        </div>
        <div className="space-y-4 lg:sticky lg:top-4">
          {nonCard && <BankPayment reference={(o.paymentReference || p?.paymentIntentId)!} orderCancelled={stage === "CANCELLED"} />}
          {!nonCard && (
          <SectionCard>
            <PanelTitle title="Payment" />
            {p ? (
              <>
                {recordsDisagree && (
                  <Notice tone="warning" className="mb-3" title="Payment records disagree">
                    A captured amount of {formatMoney(p.capturedAmount, p.currency)} is recorded, but the order isn&apos;t marked as captured. Check this payment in Stripe before telling the buyer anything.
                  </Notice>
                )}
                {!captured && !recordsDisagree && p.authorizedAmount > 0 && o.paymentStatus === "AUTHORIZED" && (
                  <Notice className="mb-3">The buyer&apos;s card is on hold for {formatMoney(p.authorizedAmount, p.currency)}. Nothing has been charged yet.</Notice>
                )}
                {p.requiresReconciliation && <Notice tone="danger" className="mb-3" title="Needs reconciliation">{p.failureMessage || p.failureCode || "Check this payment in Stripe."}</Notice>}
                <DetailList
                  columns={1}
                  items={[
                    { label: "On hold (authorised)", value: formatMoney(p.authorizedAmount, p.currency) },
                    { label: "Captured", value: formatMoney(p.capturedAmount, p.currency) },
                    ...(p.refundedAmount ? [{ label: "Refunded", value: formatMoney(p.refundedAmount, p.currency) }] : []),
                    { label: "Hold expires", value: fmtUtc(p.authorizationExpiresAtUtc) },
                    { label: "Stripe status", value: p.providerStatus ? humanize(p.providerStatus) : "—" },
                    { label: "Items reserved", value: p.reservationStatus ? humanize(p.reservationStatus) : "—" },
                    {
                      label: "Stripe payment",
                      value: p.paymentIntentId ? (
                        <span className="inline-flex items-center gap-1 font-mono text-xs">
                          {p.paymentIntentId} <CopyButton value={p.paymentIntentId} label="Copy payment ID" />
                        </span>
                      ) : (
                        "—"
                      ),
                    },
                  ]}
                />
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No payment record.</p>
            )}
          </SectionCard>
          )}
          <SectionCard>
            <PanelTitle title="Buyer" />
            <DetailList
              columns={1}
              items={[
                { label: "Company", value: <BuyerCompany orgId={d.buyer?.buyerOrganizationId ?? o.buyerOrganizationId} fallback={d.buyer?.displayName || "—"} /> },
                { label: "Email", value: d.buyer?.email || "—" },
                { label: "Account", value: d.buyer?.buyerAccountType ? humanize(d.buyer.buyerAccountType) : "—" },
                { label: "User ID", value: <span className="font-mono text-xs">{o.buyerUserId}</span> },
              ]}
            />
          </SectionCard>
          <SectionCard>
            <PanelTitle title="Cancel order" description={cancellable ? "Only before any seller starts fulfilment and before the payment is captured." : undefined} />
            {cancellable ? (
              <CancelOrder key={o.rowVersion} d={d} />
            ) : (
              <p className="text-sm text-muted-foreground">
                {stage === "CANCELLED" ? "This order is cancelled." : captured ? "The payment is captured, so this order can't be cancelled here." : "Fulfilment has started, so this order can't be cancelled here."}
              </p>
            )}
          </SectionCard>
        </div>
      </div>
    </>
  );
}

/** Admin-only delivery breakdown (delivery pricing handoff 30 Nov): what the provider charges, StockOut's markup, what the buyer pays. */
export function DeliveryPricing({ b }: { b: AdminDeliveryPricingBreakdownDto }) {
  const cur = b.currency || "AED";
  const money = (v: number | null | undefined) => (v == null ? "—" : formatMoney(v, cur));
  if (b.providerDeliveryCharge == null && b.customerDeliveryCharge == null) return null;
  return (
    <section aria-label="Delivery pricing" className="mt-4 rounded-lg border border-border p-3">
      <p className="text-sm font-medium text-foreground">
        Delivery pricing{b.deliveryProvider && b.deliveryProvider !== "NONE" ? ` · ${b.deliveryProvider}` : ""}
        {b.selectedVehicleType ? ` · ${b.selectedVehicleType}` : ""}
        {b.providerQuoteReference ? <span className="font-normal text-muted-foreground"> · quote {b.providerQuoteReference}</span> : null}
      </p>
      <DetailList
        columns={2}
        items={[
          { label: b.providerFareFils != null ? `Provider charge (${formatNumber(b.providerFareFils)} fils)` : "Provider charge", value: money(b.providerDeliveryCharge) },
          { label: `StockOut markup${b.stockoutMarkupPercent != null ? ` (${formatNumber(b.stockoutMarkupPercent)}%)` : ""}`, value: money(b.stockoutMarkupAmount) },
          { label: showVat(b.deliveryVatAmount) ? "Buyer pays (incl. VAT)" : "Buyer pays", value: <span className="font-bold">{money(b.customerDeliveryCharge ?? b.totalDeliveryGrossAmount)}</span> },
          ...(showVat(b.deliveryVatAmount) ? [{ label: "Of which VAT", value: money(b.deliveryVatAmount) }] : []),
        ]}
      />
      {b.subOrders.length > 1 && (
        <table className="mt-3 w-full text-left text-xs">
          <caption className="sr-only">Delivery per seller shipment</caption>
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 font-medium">Shipment</th>
              <th className="py-1 font-medium">Vehicle</th>
              <th className="py-1 text-right font-medium">Provider</th>
              <th className="py-1 text-right font-medium">Markup</th>
              <th className="py-1 text-right font-medium">Buyer pays</th>
            </tr>
          </thead>
          <tbody>
            {b.subOrders.map((s) => (
              <tr key={s.subOrderId} className="border-t border-border">
                <td className="py-1 font-mono">{s.subOrderNumber}</td>
                <td className="py-1">{s.selectedVehicleType ?? (s.deliveryMode === "SELF_COLLECTION" ? "Self-pickup" : "—")}</td>
                <td className="py-1 text-right">{money(s.providerDeliveryCharge)}</td>
                <td className="py-1 text-right">{money(s.stockoutMarkupAmount)}</td>
                <td className="py-1 text-right font-medium">{money(s.customerDeliveryCharge ?? s.deliveryFeeSubtotal + s.deliveryVatAmount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-2 text-xs text-muted-foreground">Admin only. Buyers and sellers see just the delivery charge.</p>
    </section>
  );
}
