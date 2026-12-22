import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { FormField } from "@/components/forms/form-field";
import { Badge, type BadgeTone } from "@/components/ui/misc";
import { getErrorMessage, isApiError } from "@/lib/api/errors";
import { formatNumber, humanize } from "@/lib/utils/format";
import { fmtUtc } from "@/features/listings/shared";
import type { AdminPaymentDetailDto } from "@/api/types/non-card-payments";
import { nonCardPaymentKeys, nonCardPaymentsService } from "@/services/non-card-payments.service";

/**
 * FE19-11 stock lock for bank transfer and cheque payments. When such a payment clears, the server locks
 * (commits) the order's stock holds in a background job. If that job fails, the seller and delivery steps are
 * blocked with INVENTORY_COMMITMENT_INCOMPLETE. This panel shows the holds and the job, and offers the two
 * admin repair calls. Neither call moves money. The server decides eligibility and permission; we never retry on
 * our own, and a 409 reloads the payment instead.
 */

const LINK_TONE: Record<string, BadgeTone> = {
  COMMITTED: "success",
  HELD: "warning",
  COMMIT_FAILED: "danger",
  RELEASED: "neutral",
  RELEASE_FAILED: "danger",
};
const JOB_TONE: Record<string, BadgeTone> = {
  COMPLETED: "success",
  PENDING: "info",
  PROCESSING: "info",
  FAILED: "danger",
  FAILED_RECONCILIATION: "danger",
};
const RELEASE_TONE: Record<string, BadgeTone> = { COMPLETED: "success", PENDING: "info", FAILED: "danger", MANUAL_REVIEW_REQUIRED: "warning" };
const RELEASE_TEXT: Record<string, string> = {
  COMPLETED: "The server reports the held stock was released. Check the holds below; this doesn't mean every seller part was cancelled.",
  PENDING: "Stock release is pending. Reload in a few minutes.",
  FAILED: "Stock release failed and isn't complete. The server retries it; ask the backend team if it stays failed.",
  MANUAL_REVIEW_REQUIRED: "Stock release needs Finance or operations review.",
};
const LINK_PROBLEM = new Set(["HELD", "COMMIT_FAILED"]);
const JOB_PROBLEM = new Set(["FAILED", "FAILED_RECONCILIATION"]);
const NON_CARD = new Set(["BANK_TRANSFER", "CHEQUE"]);
/** Codes that mean the payment and its stock holds aren't linked correctly (older Rev02 orders). */
const LINKAGE_CODES = new Set(["RESERVATION_LINKS_NOT_FOUND", "ORIGINAL_OBLIGATION_MISSING", "ORIGINAL_OBLIGATION_MISMATCH", "RESERVATION_CORRELATION_MISMATCH", "NO_ELIGIBLE_RESERVATION_LINKS"]);

export const STOCK_REPAIR_MESSAGES: Record<string, string> = {
  UNAUTHORIZED: "Your session has ended. Sign in again.",
  FORBIDDEN: "Only a Finance or Platform admin can repair the stock lock.",
  INVALID_OBLIGATION_ID: "This payment ID isn't valid.",
  PAYMENT_OBLIGATION_NOT_FOUND: "This payment no longer exists.",
  ORDER_NOT_FOUND: "The order for this payment wasn't found.",
  INVALID_PAYMENT_METHOD: "Stock repair only applies to bank transfer and cheque payments.",
  OBLIGATION_NOT_CLEARED: "The payment hasn't cleared yet, so the stock can't be locked.",
  PAYMENT_CURRENCY_INVALID: "The payment currency isn't valid. Ask the backend team.",
  PAYMENT_RECONCILIATION_INCOMPLETE: "The payment still has an open reconciliation. Finish that first.",
  ORDER_POLICY_NOT_ELIGIBLE: "The link repair only applies to Rev02 orders (seller confirms before payment). Use \"Retry stock lock\".",
  ORDER_CORRELATION_MISMATCH: "The order doesn't match this payment. Nothing was changed; ask the backend team.",
  ORDER_NOT_ELIGIBLE_FOR_COMMITMENT: "The order's status doesn't allow locking stock (for example it's cancelled).",
  ORDER_PAYMENT_NOT_ELIGIBLE: "The order's payment is refunded, voided or failed, so stock can't be locked.",
  PAYMENT_ORDER_CORRELATION_MISMATCH: "The payment and order details don't match. Nothing was changed; ask the backend team.",
  RESERVATION_LINKS_NOT_FOUND: "No stock holds are linked to this payment. Try \"Repair link and lock stock\".",
  NO_CONFIRMED_SUBORDERS: "No seller has confirmed this order, so there's no stock to lock yet.",
  RESERVATION_CORRELATION_MISMATCH: "A stock hold doesn't match the order line. Nothing was changed; ask the backend team.",
  RESERVATION_QUANTITY_MISMATCH: "A stock hold's quantity doesn't match the accepted quantity. Nothing was changed; ask the backend team.",
  RESERVATION_STATUS_NOT_ELIGIBLE: "A stock hold is in a state that can't be locked (for example already released). Ask the backend team.",
  ORIGINAL_OBLIGATION_MISSING: "The original checkout payment record wasn't found. Ask the backend team.",
  ORIGINAL_OBLIGATION_MISMATCH: "The original checkout payment doesn't match. Nothing was changed; ask the backend team.",
  NO_ELIGIBLE_RESERVATION_LINKS: "There are no stock holds that need repair.",
  RECONCILIATION_IN_PROGRESS: "A stock lock is already running for this payment. Wait a few minutes, then reload and check again.",
  INVENTORY_COMMITMENT_INCOMPLETE: "Some stock is still not locked. Reload and check the holds below.",
  CATALOG_CLIENT_UNAVAILABLE: "The listings service didn't answer. Try again in a few minutes.",
};
export const stockRepairMessage = (e: unknown) => (isApiError(e) && e.code && STOCK_REPAIR_MESSAGES[e.code]) || getErrorMessage(e);

/** What the panel offers, from the payment as the server returned it. */
export function stockRepairState(d: AdminPaymentDetailDto) {
  const links = d.reservationLinks ?? [];
  const jobs = (d.sideEffects ?? []).filter((j) => j.effectType === "COMMIT_INVENTORY");
  const releaseJobs = (d.sideEffects ?? []).filter((j) => j.effectType === "RELEASE_INVENTORY");
  const release = d.inventoryReleaseStatus && d.inventoryReleaseStatus !== "NOT_APPLICABLE" ? d.inventoryReleaseStatus : null;
  const eligible = d.summary.obligationStatus === "CLEARED" && NON_CARD.has(d.summary.paymentMethod);
  const problem = links.some((l) => LINK_PROBLEM.has(l.status)) || jobs.some((j) => JOB_PROBLEM.has(j.status));
  const running = jobs.some((j) => j.status === "PROCESSING" || j.status === "PENDING");
  return {
    links,
    jobs,
    releaseJobs,
    release,
    known: d.reservationLinks != null || d.sideEffects != null || release != null,
    retry: eligible && problem,
    // No holds at all on a cleared payment means the link itself is missing (older Rev02 orders).
    relink: eligible && d.reservationLinks != null && links.length === 0,
    running,
  };
}

function useReload(obligationId: string) {
  const qc = useQueryClient();
  return React.useCallback(() => {
    void qc.invalidateQueries({ queryKey: nonCardPaymentKeys.all });
    void qc.invalidateQueries({ queryKey: nonCardPaymentKeys.detail(obligationId) });
  }, [qc, obligationId]);
}

function RepairAction({
  label,
  title,
  statement,
  confirmLabel,
  testId,
  submit,
  onLinkageProblem,
  onDone,
}: {
  label: string;
  title: string;
  statement: React.ReactNode;
  confirmLabel: string;
  testId: string;
  submit: (reason: string | null) => Promise<unknown>;
  onLinkageProblem?: () => void;
  onDone: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const id = React.useId();
  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await submit(reason.trim() || null);
      setOpen(false);
      onDone();
    } catch (e) {
      setError(stockRepairMessage(e));
      if (isApiError(e) && e.code && LINKAGE_CODES.has(e.code)) onLinkageProblem?.();
      // A conflict means the payment changed or a lock is running: show the latest state, never retry blindly.
      if (isApiError(e) && e.status === 409) onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button
        size="sm"
        variant="action"
        data-testid={testId}
        onClick={() => {
          setReason("");
          setError(null);
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={(o) => !o && setOpen(false)}
        title={title}
        description={
          <>
            {statement} <span className="font-medium text-foreground">This doesn&apos;t move or charge any money.</span>
          </>
        }
        confirmLabel={confirmLabel}
        tone="primary"
        loading={busy}
        onConfirm={() => void run()}
      >
        <FormField label="Reason" htmlFor={id} hint="Optional. Kept in the payment's history.">
          <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} />
        </FormField>
        {error && (
          <p role="alert" className="mt-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground">
            {error}
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}

/** Stock holds, the stock-lock job and the repair actions, for the payment detail dialog. */
export function StockCommitment({ d }: { d: AdminPaymentDetailDto }) {
  const s = d.summary;
  const reload = useReload(s.obligationId);
  const st = stockRepairState(d);
  const [linkageProblem, setLinkageProblem] = React.useState(false);
  if (!st.known) return null;
  const showRelink = st.relink || (linkageProblem && d.summary.obligationStatus === "CLEARED");
  return (
    <div data-testid="stock-commitment">
      <h3 className="mb-1 font-heading text-base font-bold">{st.release ? "Stock" : "Stock lock"}</h3>
      {st.release && (
        <div data-testid="stock-release" className="mb-2 rounded-md border border-border px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Stock release after cancellation</span>
            <Badge tone={RELEASE_TONE[st.release] ?? "neutral"}>{humanize(st.release)}</Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{RELEASE_TEXT[st.release] ?? "Status from the server."}</p>
          {d.inventoryReleaseFailureReason && <p className="mt-1 text-xs text-danger-soft-foreground">{d.inventoryReleaseFailureReason}</p>}
        </div>
      )}
      {st.retry || showRelink ? (
        <p className="mb-2 rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground">
          The payment is cleared but the stock for this order isn&apos;t fully locked, so the seller and delivery steps are blocked.
          {st.running ? " A lock is already running; wait a few minutes and reload before repairing." : ""}
        </p>
      ) : null}
      {st.links.length ? (
        <ul className="divide-y divide-border">
          {st.links.map((l) => (
            <li key={l.linkId} className="flex flex-wrap items-center gap-2 py-2">
              <span className="font-mono text-xs" title={l.listingId}>
                Listing {l.listingId.slice(0, 8)}
              </span>
              <span>Qty {formatNumber(l.quantity)}</span>
              <span className="text-xs text-muted-foreground">updated {fmtUtc(l.updatedAtUtc)}</span>
              <span className="ml-auto">
                <Badge tone={LINK_TONE[l.status] ?? "neutral"}>{humanize(l.status)}</Badge>
              </span>
              {l.lastError && <span className="w-full text-xs text-danger-soft-foreground">{l.lastError}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">No stock holds are linked to this payment.</p>
      )}
      {st.jobs.map((j) => (
        <div key={j.sideEffectId} className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium">Stock lock job</span>
          <Badge tone={JOB_TONE[j.status] ?? "neutral"}>{humanize(j.status)}</Badge>
          <span className="text-muted-foreground">
            {j.attemptCount} attempt{j.attemptCount === 1 ? "" : "s"}
            {j.nextRetryAtUtc ? ` · next try ${fmtUtc(j.nextRetryAtUtc)}` : ""}
          </span>
          {j.lastError && <span className="w-full text-danger-soft-foreground">{j.lastError}</span>}
        </div>
      ))}
      {st.releaseJobs.map((j) => (
        <div key={j.sideEffectId} className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium">Stock release job</span>
          <Badge tone={JOB_TONE[j.status] ?? "neutral"}>{humanize(j.status)}</Badge>
          <span className="text-muted-foreground">
            {j.attemptCount} attempt{j.attemptCount === 1 ? "" : "s"}
            {j.nextRetryAtUtc ? ` · next try ${fmtUtc(j.nextRetryAtUtc)}` : ""}
          </span>
          {j.lastError && <span className="w-full text-danger-soft-foreground">{j.lastError}</span>}
        </div>
      ))}
      {(st.retry || showRelink) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {st.retry && (
            <RepairAction
              label="Retry stock lock"
              title="Retry stock lock"
              testId="stock-retry"
              statement={`Locks the held stock for ${s.orderNumber} against this cleared payment, so the seller can prepare and deliver. Stock already locked isn't deducted twice.`}
              confirmLabel="Retry stock lock"
              submit={(reason) => nonCardPaymentsService.reconcileInventoryCommit(s.obligationId, { reason })}
              onLinkageProblem={() => setLinkageProblem(true)}
              onDone={reload}
            />
          )}
          {showRelink && (
            <RepairAction
              label="Repair link and lock stock"
              title="Repair link and lock stock"
              testId="stock-relink"
              statement={`Links ${s.orderNumber}'s stock holds to this cleared payment (older Rev02 orders), then locks the stock. The server checks every line before changing anything.`}
              confirmLabel="Repair and lock"
              submit={(reason) =>
                nonCardPaymentsService.reconcileReservationLinkage(s.obligationId, { orderNumber: s.orderNumber, triggerInventoryCommit: true, reason })
              }
              onDone={reload}
            />
          )}
        </div>
      )}
    </div>
  );
}
