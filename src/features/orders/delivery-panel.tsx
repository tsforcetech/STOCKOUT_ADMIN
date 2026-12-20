import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircleIcon, TruckIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { FormField } from "@/components/forms/form-field";
import { ReasonDialog } from "@/components/forms/reason-dialog";
import { isApiError } from "@/lib/api/errors";
import type { FulfillmentTarget } from "@/api/types/admin-delivery";
import type { AdminSubOrderDto } from "@/api/types/admin-orders";
import { adminDeliveryKeys, adminDeliveryService } from "@/services/admin-delivery.service";
import { adminOrderKeys } from "@/services/admin-orders.service";
import { fmtUtc } from "@/features/listings/shared";
import { ADMIN_ORDER_MESSAGES } from "./order-labels";

const norm = (v: string | null | undefined) => (v ?? "").toUpperCase().replace(/[^A-Z]/g, "");
const is = (v: string | null | undefined, name: string) => norm(v) === norm(name);

const MESSAGES: Record<string, string> = {
  CONCURRENCY_CONFLICT: "This part of the order changed since the page loaded. It has been reloaded; check it and try again.",
  INVALID_SUB_ORDER_STATE: "Delivery can be updated only after the seller confirms, and not after the order is finished or cancelled.",
  INVALID_STATUS: "That delivery step isn't accepted for this order.",
  INVALID_ROW_VERSION: "This order needs reloading. It has been refreshed; try again.",
  INVALID_EVIDENCE: "Enter the proof reference (for example the delivery note or waybill number).",
  INVALID_REASON: "Enter why this proof is being rejected.",
  FORBIDDEN: "Updating deliveries needs Platform Admin authority.",
  LIFECYCLE_ERROR: "The delivery update was refused. Reload the order and check its current step.",
  // Non-card fulfilment guard (bidding-deal NonCardFulfillmentPrerequisiteGuard): delivery waits for cleared funds AND committed stock.
  INVENTORY_COMMITMENT_INCOMPLETE:
    "Delivery can't start yet: the payment is cleared, but the stock for this order was not locked when it cleared. A Finance or Platform admin can fix it: click \"Open payment\" and use the button in the Stock lock section. Nothing was changed.",
  PAYMENT_OBLIGATION_NOT_CLEARED: "Delivery can start only after the bank transfer or cheque is confirmed as received.",
  PAYMENT_OBLIGATION_MISSING: "This order has no payment record, so delivery can't start. The backend team must check it. Nothing was changed.",
  PAYMENT_RECONCILIATION_INCOMPLETE: "The payment received doesn't match (amount, currency or account). Resolve it in Payments before starting delivery.",
};
const message = (e: unknown) => (isApiError(e) && e.code && (MESSAGES[e.code] ?? ADMIN_ORDER_MESSAGES[e.code])) || (isApiError(e) ? e.message : "Something went wrong.");

const STEP: Record<FulfillmentTarget, { label: string; text: string; proof: "required" | "optional" }> = {
  PREPARING: { label: "Mark preparing", text: "The seller is getting the goods ready for collection by the freight team.", proof: "optional" },
  IN_TRANSIT: { label: "Mark in transit", text: "The freight has collected the goods and is on the way to the buyer's site.", proof: "optional" },
  DELIVERED: { label: "Mark delivered", text: "The goods reached the buyer's site. The buyer's 5-day window to accept or report a problem starts now.", proof: "required" },
};

/** Freight steps StockOut records (PREPARING → IN_TRANSIT → DELIVERED); the server validates every transition. */
export function nextDeliverySteps(so: Pick<AdminSubOrderDto, "status" | "fulfillmentStatus" | "fulfillmentMethod"> & Partial<Pick<AdminSubOrderDto, "deliveryMode">>): FulfillmentTarget[] {
  if (!(is(so.status, "CONFIRMED") || is(so.status, "IN_FULFILLMENT"))) return [];
  // BE-3: the seller records dispatch and delivery for seller-managed delivery; StockOut verifies the proof instead.
  if (is(so.deliveryMode, "SELLER_DELIVERY") || is(so.deliveryMode, "SELF_COLLECTION")) return [];
  // Collection orders (older, before freight-only) are not moved by StockOut freight.
  if (["BUYER_PICKUP", "SELF_COLLECTION", "PICKUP"].some((m) => is(so.fulfillmentMethod, m))) return [];
  const f = so.fulfillmentStatus;
  if (!f || is(f, "NOT_STARTED")) return ["PREPARING", "IN_TRANSIT"];
  if (is(f, "PREPARING")) return ["IN_TRANSIT"];
  if (is(f, "IN_TRANSIT")) return ["DELIVERED"];
  return [];
}

/**
 * StockOut operations: move a seller's part of an order along the freight steps, with a proof reference (recorded by
 * the server as verified delivery proof) and remarks. Sends the sub-order rowVersion; a conflict reloads the order.
 */
export function DeliveryUpdate({ orderId, so }: { orderId: string; so: AdminSubOrderDto }) {
  const qc = useQueryClient();
  const steps = nextDeliverySteps(so);
  const [target, setTarget] = React.useState<FulfillmentTarget | null>(null);
  const [proof, setProof] = React.useState("");
  const [remarks, setRemarks] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);

  if (!steps.length) return null;
  const step = target ? STEP[target] : null;
  const needsProof = step?.proof === "required";
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: adminOrderKeys.detail(orderId) }),
      qc.invalidateQueries({ queryKey: adminOrderKeys.timeline(orderId) }),
      qc.invalidateQueries({ queryKey: adminDeliveryKeys.evidence(so.subOrderId) }),
      // The delivery dashboard (list, summary, shipment detail) shows the same sub-order.
      qc.invalidateQueries({ queryKey: adminDeliveryKeys.deliveries }),
    ]);

  const submit = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await adminDeliveryService.updateFulfillment(so.subOrderId, { status: target, proofReference: proof.trim() || null, remarks: remarks.trim() || null, expectedRowVersion: so.rowVersion, timestampUtc: null });
      setDone(`${STEP[target].label.replace("Mark ", "Marked ")}.`);
      setTarget(null);
      setProof("");
      setRemarks("");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
      <TruckIcon className="size-4 text-muted-foreground" aria-hidden />
      <span className="mr-auto text-sm text-muted-foreground">Freight by StockOut</span>
      {done && (
        <span className="flex items-center gap-1 text-sm text-success" role="status">
          <CheckCircleIcon weight="fill" className="size-4" aria-hidden /> {done}
        </span>
      )}
      {steps.map((s) => (
        <Button key={s} size="sm" variant={s === steps.at(-1) ? "primary" : "secondary"} onClick={() => (setError(null), setDone(null), setTarget(s))}>
          {STEP[s].label}
        </Button>
      ))}
      <Dialog open={!!target} onOpenChange={(o) => !busy && !o && setTarget(null)}>
        {step && (
          <DialogContent
            title={`${step.label}: ${so.subOrderNumber}`}
            description={step.text}
            footer={
              <>
                <Button variant="secondary" onClick={() => setTarget(null)} disabled={busy}>
                  Cancel
                </Button>
                <Button onClick={() => void submit()} loading={busy} disabled={needsProof && !proof.trim()}>
                  {step.label}
                </Button>
              </>
            }
          >
            <div className="space-y-3">
              {error && (
                <p role="alert" className="rounded-sm bg-danger-soft p-3 text-sm text-danger-soft-foreground">
                  {error}
                </p>
              )}
              <FormField label="Proof reference" htmlFor="dl-proof" required={needsProof} hint="Delivery note, waybill or POD number. Saved as verified delivery proof.">
                <Input id="dl-proof" value={proof} maxLength={200} onChange={(e) => setProof(e.target.value)} />
              </FormField>
              <FormField label="Remarks" htmlFor="dl-remarks" hint="Staff only.">
                <Textarea id="dl-remarks" rows={2} value={remarks} maxLength={1000} onChange={(e) => setRemarks(e.target.value)} />
              </FormField>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

/** Delivery proof recorded for a seller's part, and adding a proof reference after the fact. */
export function DeliveryProof({ so }: { so: AdminSubOrderDto }) {
  const qc = useQueryClient();
  const show = !(is(so.status, "PENDING_CONFIRMATION") || is(so.status, "REJECTED") || is(so.status, "CANCELLED"));
  const q = useQuery({ queryKey: adminDeliveryKeys.evidence(so.subOrderId), queryFn: ({ signal }) => adminDeliveryService.evidence(so.subOrderId, signal), enabled: show, retry: false });
  const [ref, setRef] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [verifying, setVerifying] = React.useState<string | null>(null);
  const [confirmVerify, setConfirmVerify] = React.useState<string | null>(null);
  const [rejecting, setRejecting] = React.useState<{ evidenceId: string; reference: string } | null>(null);
  const [rejectBusy, setRejectBusy] = React.useState(false);
  if (!show) return null;

  // E2: the sub-order's own flag is what opens buyer acceptance; an evidence row marked VERIFIED alone isn't enough.
  const proofVerified = so.isDeliveryProofVerified === true;
  const canVerify = is(so.status, "DELIVERED") && !proofVerified;
  const verify = async (evidenceId: string) => {
    setVerifying(evidenceId);
    setError(null);
    try {
      await adminDeliveryService.verifyEvidence(so.subOrderId, evidenceId, so.rowVersion);
      await Promise.all([qc.invalidateQueries({ queryKey: adminDeliveryKeys.evidence(so.subOrderId) }), qc.invalidateQueries({ queryKey: adminOrderKeys.all })]);
    } catch (e) {
      setError(message(e));
    } finally {
      setVerifying(null);
    }
  };

  // B3: an unsuitable proof (placeholder reference, no file) is rejected with a reason; the server keeps the record,
  // recalculates the sub-order's verified flag from what's left, and answers 409 if the part changed meanwhile.
  const reject = async (reason: string) => {
    if (!rejecting) return;
    setRejectBusy(true);
    setError(null);
    try {
      await adminDeliveryService.rejectEvidence(so.subOrderId, rejecting.evidenceId, so.rowVersion, reason);
      setRejecting(null);
    } catch (e) {
      setError(message(e));
      setRejecting(null);
    } finally {
      setRejectBusy(false);
      await Promise.all([qc.invalidateQueries({ queryKey: adminDeliveryKeys.evidence(so.subOrderId) }), qc.invalidateQueries({ queryKey: adminOrderKeys.all })]);
    }
  };

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await adminDeliveryService.recordEvidence(so.subOrderId, { evidenceType: "STOCKOUT_DELIVERY_PROOF", fileAssetId: null, documentReference: ref.trim(), notes: notes.trim() || null });
      setRef("");
      setNotes("");
      await qc.invalidateQueries({ queryKey: adminDeliveryKeys.evidence(so.subOrderId) });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  const items = q.data ?? [];
  return (
    <div className="space-y-2 border-t border-border px-4 py-3 text-sm">
      <ConfirmDialog
        open={confirmVerify !== null}
        onOpenChange={(o) => !o && setConfirmVerify(null)}
        title="Verify this delivery proof?"
        description={`You confirm the proof for ${so.subOrderNumber} is genuine. The buyer's acceptance window starts now and can't be undone from here.`}
        confirmLabel="Verify proof"
        tone="primary"
        loading={verifying !== null}
        onConfirm={() => {
          const id = confirmVerify;
          if (id) void verify(id).finally(() => setConfirmVerify(null));
        }}
      />
      <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
        Delivery proof
        {proofVerified && (
          <span className="inline-flex items-center gap-1 text-success">
            <CheckCircleIcon aria-hidden /> Verified · buyer can accept
          </span>
        )}
      </p>
      {q.isLoading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : q.error ? (
        <p className="text-danger">{message(q.error)}</p>
      ) : items.length ? (
        <ul className="space-y-1" aria-label={`Delivery proof for ${so.subOrderNumber}`}>
          {items.map((e) => (
            <li key={e.evidenceId} className="flex flex-wrap gap-x-2">
              <span className="font-mono text-xs">{e.documentReference}</span>
              <span className="text-xs text-muted-foreground">
                {e.evidenceType.replace(/_/g, " ").toLowerCase()} · {e.verificationStatus.toLowerCase()} · {fmtUtc(e.recordedAtUtc)}
              </span>
              {canVerify && !["REJECTED", "INVALID", "VOIDED"].includes(e.verificationStatus.toUpperCase()) && (
                <Button size="sm" variant="secondary" className="h-6 px-2 text-xs" loading={verifying === e.evidenceId} disabled={!!verifying} onClick={() => setConfirmVerify(e.evidenceId)}>
                  Verify proof
                </Button>
              )}
              {!e.fileAssetId && <span className="text-xs text-warning-soft-foreground">no file attached</span>}
              {!["REJECTED", "INVALID", "VOIDED"].includes(e.verificationStatus.toUpperCase()) && (
                <Button size="sm" variant="ghost" className="h-6 px-2 text-xs text-danger" disabled={!!verifying || rejectBusy} onClick={() => setRejecting({ evidenceId: e.evidenceId, reference: e.documentReference ?? "" })}>
                  Reject proof
                </Button>
              )}
              {e.notes && <span className="w-full text-xs text-muted-foreground">{e.notes}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">No proof recorded yet.</p>
      )}
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (ref.trim()) void add();
        }}
      >
        <Input aria-label="New proof reference" placeholder="Proof reference (POD, waybill)" value={ref} maxLength={200} onChange={(e) => setRef(e.target.value)} />
        <Input aria-label="Proof notes" placeholder="Notes (optional)" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
        <Button type="submit" variant="secondary" size="sm" loading={busy} disabled={!ref.trim()}>
          Add proof
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <ReasonDialog
        open={!!rejecting}
        onOpenChange={(v) => !v && !rejectBusy && setRejecting(null)}
        title="Reject this proof?"
        description={
          <>
            Proof <span className="font-mono">{rejecting?.reference || "—"}</span> will be marked rejected and kept on record. If it was the only verified proof, the buyer can no longer accept until genuine proof is verified.
          </>
        }
        confirmLabel="Reject proof"
        reasonLabel="Why is this proof unsuitable?"
        loading={rejectBusy}
        onConfirm={(r) => void reject(r.trim())}
      />
    </div>
  );
}
