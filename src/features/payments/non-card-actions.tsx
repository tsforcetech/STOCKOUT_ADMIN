import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { FormField } from "@/components/forms/form-field";
import { SectionCard, Toolbar, RefreshButton } from "@/components/common/section-card";
import { DataTable } from "@/components/tables/data-table";
import { getErrorMessage, isApiError } from "@/lib/api/errors";
import { formatMoney, humanize } from "@/lib/utils/format";
import { newId } from "@/lib/utils/id";
import { Notice, fmtUtc } from "@/features/listings/shared";
import type { AdminPaymentDetailDto, ClearedPaymentReceiptDto, FinanceOperation, PaymentEvidenceDto } from "@/api/types/non-card-payments";
import { nonCardPaymentKeys, nonCardPaymentsService } from "@/services/non-card-payments.service";

/**
 * Finance actions for bank transfer and cheque payments (PAYMENT-METHODS-01, AdminPaymentOperationsController).
 * Every action records something Finance has already confirmed outside StockOut; none of them moves money. Each dialog
 * makes one idempotency key when it opens and reuses it on every retry, so a lost answer can't record twice.
 * Which actions are offered follows the service rules in PaymentMethodsService (backend 842bba4); the server still
 * decides, and its refusal is shown in plain words.
 */

export const FINANCE_ACTION_MESSAGES: Record<string, string> = {
  MANUAL_FINANCE_VERIFICATION_DISABLED: "Finance verification is switched off on the server.",
  FORBIDDEN: "Your role can't record payment decisions. Ask a Finance or Platform admin.",
  DUPLICATE_BANK_RECEIPT: "This bank transaction is already recorded on that account.",
  AUTHORITATIVE_EVIDENCE_REQUIRED: "Transaction reference, receiving account and reason are all required.",
  AUTHORITATIVE_REFUND_EVIDENCE_REQUIRED: "Refund reference and reason are required.",
  INVALID_AMOUNT: "Enter an amount greater than zero.",
  INVALID_REFUND_AMOUNT: "Enter a refund amount greater than zero.",
  INVALID_DECISION: "Choose a decision.",
  INVALID_PAYMENT_METHOD_FOR_BANK_RECEIPT: "Bank receipts only apply to bank transfer payments.",
  OBLIGATION_TERMINAL_STATE: "This payment is already closed, so it can't be changed.",
  OBLIGATION_NOT_ELIGIBLE_FOR_ALLOCATION: "This payment can't take a receipt in its current status.",
  ORDER_CANCELLED_RECEIPT_BLOCKED: "This order is cancelled, so a receipt can't be recorded on it. Record unexpected money as an unmatched receipt and send it to Finance review.",
  ORDER_CANCELLED_ALLOCATION_BLOCKED: "This order is cancelled, so the receipt can't be allocated to it. The receipt stays unmatched for Finance review.",
  OBLIGATION_NOT_ELIGIBLE_FOR_CHEQUE_RECEIPT: "A cheque can't be recorded for this payment in its current status.",
  NOT_A_CHEQUE_OBLIGATION: "This step only applies to cheque payments.",
  CHEQUE_NOT_RECEIVED: "Record the cheque as received before depositing it.",
  CHEQUE_NOT_DEPOSITED: "Record the deposit before confirming clearance.",
  CHEQUE_NOT_FOUND: "No cheque is recorded for this payment yet.",
  DUPLICATE_CHEQUE_CLEARANCE: "This cheque is already recorded as cleared.",
  DUPLICATE_CHEQUE_CLEARANCE_REFERENCE: "That clearance reference is already recorded.",
  CHEQUE_AMOUNT_OR_CURRENCY_MISMATCH: "The cheque amount or currency doesn't match what the buyer owes.",
  POST_DATED_CHEQUE_NOT_ALLOWED: "Post-dated cheques aren't accepted. Use a cheque dated today or earlier.",
  INVALID_RETURN_OUTCOME: "Choose why the cheque came back.",
  INCORRECT_RECEIVING_ACCOUNT: "That receiving account isn't the one approved for this payment.",
  CURRENCY_MISMATCH: "The currency doesn't match this payment.",
  PAYMENT_METHOD_MISMATCH: "The receipt's method doesn't match this payment's method.",
  LATE_PAYMENT_RECONCILIATION_REQUIRED: "The money arrived after the pay-by date; it needs late-payment review instead.",
  RECEIPT_ALREADY_ALLOCATED: "This receipt has no unallocated balance left.",
  UNMATCHED_RECEIPT_NOT_FOUND: "This receipt was already allocated or no longer exists.",
  EXCESS_RECEIPT_AUTO_ALLOCATION_DISABLED: "The receipt is more than what's owed; route it through overpayment review.",
  NO_FUNDS_TO_REFUND: "No money was received on this payment, so there's nothing to refund.",
  REFUND_SCOPE_CONFLICT: "The refund doesn't match this payment's items.",
  REFUND_SCOPE_NOT_FOUND: "The refund doesn't match this payment's items.",
  INVALID_REFUND_SCOPE: "The refund doesn't match this payment's items.",
  IDEMPOTENCY_CONFLICT: "This request was already sent with different details. Close the dialog and start again.",
  CONCURRENCY_CONFLICT: "This payment changed while you were working. We've reloaded it; check it and try again.",
  OBLIGATION_CONCURRENCY_CONFLICT: "This payment changed while you were working. We've reloaded it; check it and try again.",
  PAYMENT_OBLIGATION_NOT_FOUND: "This payment no longer exists.",
  EVIDENCE_NOT_FOUND: "This evidence no longer exists.",
};
export const financeActionMessage = (e: unknown) => (isApiError(e) && e.code && FINANCE_ACTION_MESSAGES[e.code]) || getErrorMessage(e);
const RELOAD_CODES = new Set(["CONCURRENCY_CONFLICT", "OBLIGATION_CONCURRENCY_CONFLICT", "OBLIGATION_TERMINAL_STATE", "ORDER_CANCELLED_RECEIPT_BLOCKED", "ORDER_CANCELLED_ALLOCATION_BLOCKED", "UNMATCHED_RECEIPT_NOT_FOUND", "RECEIPT_ALREADY_ALLOCATED"]);

const RECORDS_ONLY = "This records what Finance confirmed. It doesn't move money.";

/** Asia/Dubai has no daylight saving, so a value date is that day's midnight in Dubai. */
const dubaiDate = (v: string) => `${v}T00:00:00+04:00`;
const localDateTime = (v: string) => new Date(v).toISOString();
const today = () => new Date().toISOString().slice(0, 10);

type Kind = "text" | "money" | "date" | "datetime" | "textarea" | "select";
interface Field {
  name: string;
  label: string;
  kind: Kind;
  required?: boolean;
  initial?: string;
  hint?: string;
  maxLength?: number;
  options?: Array<{ value: string; label: string }>;
}
type Values = Record<string, string>;

/**
 * One Finance action: a button, then a confirm dialog with its form. The idempotency key is made when the dialog opens
 * and kept for retries; closing it (or success) drops the key.
 */
function FinanceAction({
  label,
  title,
  statement,
  fields,
  confirmLabel,
  tone = "primary",
  variant = "secondary",
  submit,
  onDone,
}: {
  label: string;
  title: string;
  /** Restates what's being recorded: amount and reference. */
  statement: (v: Values) => React.ReactNode;
  fields: Field[];
  confirmLabel: string;
  tone?: "primary" | "danger";
  variant?: "secondary" | "action" | "danger-ghost";
  submit: (v: Values, idempotencyKey: string) => Promise<unknown>;
  onDone: (reload: boolean) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [values, setValues] = React.useState<Values>({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [touched, setTouched] = React.useState(false);
  const key = React.useRef<string>("");
  const idBase = React.useId();

  const begin = () => {
    key.current = newId();
    setValues(Object.fromEntries(fields.map((f) => [f.name, f.initial ?? ""])));
    setError(null);
    setTouched(false);
    setOpen(true);
  };
  const missing = (f: Field) => {
    const v = (values[f.name] ?? "").trim();
    if (f.required && !v) return "Required";
    if (f.kind === "money" && v && !(Number(v) > 0)) return "Enter an amount greater than zero";
    return undefined;
  };
  const invalid = fields.some((f) => missing(f));
  const missingLabels = fields.filter((f) => missing(f)).map((f) => f.label);
  const run = async () => {
    setTouched(true);
    if (busy) return;
    if (invalid) {
      // Bring the first empty field into view: the form scrolls, so its note can be out of sight.
      const first = fields.find((f) => missing(f));
      const el = first ? document.getElementById(`${idBase}-${first.name}`) : null;
      el?.scrollIntoView?.({ block: "center" });
      el?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await submit(values, key.current);
      setOpen(false);
      onDone(true);
    } catch (e) {
      setError(financeActionMessage(e));
      if (isApiError(e) && e.code && RELOAD_CODES.has(e.code)) onDone(true);
    } finally {
      setBusy(false);
    }
  };
  const set = (name: string, v: string) => setValues((x) => ({ ...x, [name]: v }));

  return (
    <>
      <Button size="sm" variant={variant} onClick={begin}>
        {label}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={(o) => !o && setOpen(false)}
        title={title}
        description={
          <>
            {statement(values)} <span className="font-medium text-foreground">{RECORDS_ONLY}</span>
          </>
        }
        confirmLabel={confirmLabel}
        tone={tone}
        loading={busy}
        onConfirm={() => void run()}
      >
        <div className="max-h-[45dvh] space-y-3 overflow-y-auto pr-1">
          {fields.map((f) => {
            const id = `${idBase}-${f.name}`;
            const err = touched ? missing(f) : undefined;
            const common = { value: values[f.name] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set(f.name, e.target.value) };
            const control =
              f.kind === "textarea" ? (
                <Textarea {...common} maxLength={f.maxLength ?? 500} rows={2} />
              ) : f.kind === "select" ? (
                <NativeSelect {...common} aria-label={f.label}>
                  {f.options!.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              ) : (
                <Input
                  {...common}
                  type={f.kind === "money" ? "number" : f.kind === "date" ? "date" : f.kind === "datetime" ? "datetime-local" : "text"}
                  inputMode={f.kind === "money" ? "decimal" : undefined}
                  step={f.kind === "money" ? "0.01" : undefined}
                  min={f.kind === "money" ? "0" : undefined}
                  maxLength={f.kind === "text" ? (f.maxLength ?? 200) : undefined}
                />
              );
            return (
              <FormField key={f.name} label={f.label} htmlFor={id} required={f.required} hint={f.hint} error={err}>
                {control}
              </FormField>
            );
          })}
        </div>
        {/* Outside the scroll area, right above the buttons, so it is always visible after a click. */}
        {touched && missingLabels.length > 0 && (
          <p role="alert" className="mt-3 rounded-md bg-warning-soft px-3 py-2 text-sm text-foreground">
            Fill in: {missingLabels.join(", ")}.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground">
            {error}
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}

const REASON: Field = { name: "reason", label: "Reason", kind: "textarea", required: true, hint: "Kept in the payment's history." };

/**
 * v1.2 §35 strict, fail-closed gating: an operation is offered only when the server lists it in allowedOperations
 * AND its capability says canExecute and isReady. Missing capability is not permission, and nothing is inferred
 * from the payment status. This is UI gating only; the server still authorises every call.
 */
export function canRunOperation(d: AdminPaymentDetailDto, op: FinanceOperation): boolean {
  const capability = d.operationCapabilities?.[op];
  return d.allowedOperations?.includes(op) === true && capability?.canExecute === true && capability?.isReady === true;
}

/** Which Finance steps the server allows on this payment right now. */
export function availableSteps(d: AdminPaymentDetailDto) {
  return {
    bankReceipt: canRunOperation(d, "RECORD_BANK_RECEIPT"),
    chequeReceipt: canRunOperation(d, "RECORD_CHEQUE_RECEIPT"),
    chequeDeposit: canRunOperation(d, "MARK_CHEQUE_DEPOSITED"),
    chequeClearance: canRunOperation(d, "CONFIRM_CHEQUE_CLEARANCE"),
    chequeReturn: canRunOperation(d, "MARK_CHEQUE_RETURNED"),
    refund: canRunOperation(d, "CONFIRM_REFUND"),
  };
}

/** True when the server allows at least one Finance step on this payment. */
export const financeActionsAllowed = (d: AdminPaymentDetailDto) => Object.values(availableSteps(d)).some(Boolean) || canRunOperation(d, "ACKNOWLEDGE_EVIDENCE") || canRunOperation(d, "VOID_RECEIPT");

function useReload(obligationId: string) {
  const qc = useQueryClient();
  return React.useCallback(() => {
    void qc.invalidateQueries({ queryKey: nonCardPaymentKeys.all });
    void qc.invalidateQueries({ queryKey: nonCardPaymentKeys.detail(obligationId) });
  }, [qc, obligationId]);
}

/** The receiving account and bank the buyer was told to pay into (the order's instruction snapshot). */
export function snapshotAccount(d: Pick<AdminPaymentDetailDto, "instructionSnapshotJson">): { accountId: string | null; bank: string | null } {
  try {
    const j = JSON.parse(d.instructionSnapshotJson || "{}") as { receivingAccountId?: unknown; bankName?: unknown };
    return { accountId: typeof j.receivingAccountId === "string" && j.receivingAccountId ? j.receivingAccountId : null, bank: typeof j.bankName === "string" && j.bankName ? j.bankName : null };
  } catch {
    return { accountId: null, bank: null };
  }
}

/** Obligation-level Finance steps for the detail dialog. */
export function ObligationActions({ d }: { d: AdminPaymentDetailDto }) {
  const s = d.summary;
  const reload = useReload(s.obligationId);
  const steps = availableSteps(d);
  const acct = snapshotAccount(d);
  const money = (v: string | number) => formatMoney(Number(v) || 0, s.currency);
  const evidenceOptions = [{ value: "", label: "Not linked to buyer evidence" }, ...d.evidence.map((e) => ({ value: e.evidenceId, label: `${humanize(e.evidenceType)} · ${formatMoney(e.claimedAmount, e.currency)} · ${fmtUtc(e.submittedAtUtc)}` }))];

  if (!financeActionsAllowed(d)) return null;
  const any = Object.values(steps).some(Boolean);
  if (!any) return null;
  return (
    <div className="flex flex-wrap gap-2" aria-label="Finance actions">
      {steps.bankReceipt && (
        <FinanceAction
          label="Record bank receipt"
          title="Record bank receipt"
          statement={(v) => `Records ${money(v.amount)} received on the bank statement against ${s.paymentReference} (${s.orderNumber}).`}
          confirmLabel="Record receipt"
          variant="action"
          fields={[
            { name: "ref", label: "Bank transaction reference", kind: "text", required: true },
            // The receiving account is fixed by the buyer's payment instructions: a typed value that doesn't match makes
            // the server park the payment as "incorrect account", which can't be undone from here.
            acct.accountId
              ? { name: "account", label: "Receiving account ID", kind: "select", required: true, initial: acct.accountId, options: [{ value: acct.accountId, label: acct.accountId }], hint: "The StockOut account the buyer was told to pay into. If the money arrived in a different account, don't record it here: ask Finance and the backend team first." }
              : { name: "account", label: "Receiving account ID", kind: "text", required: true, hint: "The StockOut account ID exactly as in the buyer's payment instructions (not the bank reference)." },
            { name: "bank", label: "Bank", kind: "text", required: true, initial: acct.bank ?? "" },
            { name: "amount", label: "Amount received (AED)", kind: "money", required: true, initial: String(s.outstandingAmount || s.expectedAmount) },
            { name: "valueDate", label: "Value date", kind: "date", required: true, initial: today() },
            { name: "evidence", label: "Buyer evidence", kind: "select", options: evidenceOptions },
            REASON,
          ]}
          submit={(v, key) =>
            nonCardPaymentsService.recordBankReceipt(s.obligationId, {
              externalTransactionRef: v.ref.trim(),
              receivingAccountId: v.account.trim(),
              providerOrBankName: v.bank.trim(),
              receivedAmount: Number(v.amount),
              currency: "AED",
              valueDateUtc: dubaiDate(v.valueDate),
              verificationSource: "MANUAL_FINANCE",
              evidenceId: v.evidence || null,
              decisionReason: v.reason.trim(),
              idempotencyKey: key,
              expectedRowVersion: d.rowVersion || null,
            })
          }
          onDone={reload}
        />
      )}
      {steps.chequeReceipt && (
        <FinanceAction
          label="Record cheque received"
          title="Record cheque received"
          statement={(v) => `Records a cheque for ${money(v.amount)} received for ${s.paymentReference} (${s.orderNumber}). It isn't cleared money yet.`}
          confirmLabel="Record cheque"
          variant="action"
          fields={[
            { name: "number", label: "Cheque number", kind: "text", required: true },
            { name: "bank", label: "Issuing bank", kind: "text", required: true },
            { name: "date", label: "Cheque date", kind: "date", required: true, initial: today(), hint: "Post-dated cheques are refused unless the server allows them." },
            { name: "amount", label: "Face amount (AED)", kind: "money", required: true, initial: String(s.expectedAmount) },
            { name: "payee", label: "Payee on the cheque", kind: "text", required: true },
            { name: "evidence", label: "Buyer evidence", kind: "select", options: evidenceOptions },
            REASON,
          ]}
          submit={(v, key) =>
            nonCardPaymentsService.recordChequeReceipt(s.obligationId, {
              chequeNumber: v.number.trim(),
              issuingBank: v.bank.trim(),
              chequeDateUtc: dubaiDate(v.date),
              faceAmount: Number(v.amount),
              currency: "AED",
              beneficiaryLegalName: v.payee.trim(),
              evidenceId: v.evidence || null,
              reason: v.reason.trim(),
              idempotencyKey: key,
            })
          }
          onDone={reload}
        />
      )}
      {steps.chequeDeposit && (
        <FinanceAction
          label="Record deposit"
          title="Record cheque deposit"
          statement={() => `Records that cheque ${d.cheque?.chequeNumber ?? ""} for ${money(d.cheque?.faceAmount ?? 0)} was deposited at the bank. It isn't cleared money yet.`}
          confirmLabel="Record deposit"
          variant="action"
          fields={[{ name: "ref", label: "Deposit reference", kind: "text", required: true }, { name: "at", label: "Deposited at", kind: "datetime", required: true }, REASON]}
          submit={(v, key) => nonCardPaymentsService.recordChequeDeposit(s.obligationId, { depositReference: v.ref.trim(), depositedAtUtc: localDateTime(v.at), reason: v.reason.trim(), idempotencyKey: key })}
          onDone={reload}
        />
      )}
      {steps.chequeClearance && (
        <FinanceAction
          label="Confirm clearance"
          title="Confirm cheque cleared"
          statement={(v) => `Records ${money(v.amount)} from cheque ${d.cheque?.chequeNumber ?? ""} as cleared into StockOut's account for ${s.paymentReference}. Only do this once the bank statement shows the credit.`}
          confirmLabel="Confirm cleared"
          variant="action"
          fields={[
            { name: "ref", label: "Clearance reference", kind: "text", required: true },
            { name: "account", label: "Receiving account ID", kind: "text", required: true },
            { name: "amount", label: "Cleared amount (AED)", kind: "money", required: true, initial: String(d.cheque?.faceAmount ?? s.expectedAmount) },
            { name: "at", label: "Cleared at", kind: "datetime", required: true },
            REASON,
          ]}
          submit={(v, key) =>
            nonCardPaymentsService.confirmChequeClearance(s.obligationId, {
              clearanceReference: v.ref.trim(),
              receivingAccountId: v.account.trim(),
              clearedAmount: Number(v.amount),
              currency: "AED",
              clearedAtUtc: localDateTime(v.at),
              decisionReason: v.reason.trim(),
              idempotencyKey: key,
            })
          }
          onDone={reload}
        />
      )}
      {steps.chequeReturn && (
        <FinanceAction
          label="Record return"
          title="Record cheque returned"
          statement={() => `Records that cheque ${d.cheque?.chequeNumber ?? ""} for ${money(d.cheque?.faceAmount ?? 0)} won't be paid. The buyer's payment goes back to unpaid or into reconciliation.`}
          confirmLabel="Record return"
          tone="danger"
          variant="danger-ghost"
          fields={[
            {
              name: "outcome",
              label: "What happened",
              kind: "select",
              required: true,
              initial: "RETURNED",
              options: [
                { value: "RETURNED", label: "Returned by the bank" },
                { value: "REJECTED", label: "Rejected" },
                { value: "STOPPED_OR_CANCELLED", label: "Stopped or cancelled" },
              ],
            },
            { name: "reason", label: "Return reason", kind: "textarea", required: true },
            { name: "ref", label: "Bank reference", kind: "text" },
          ]}
          submit={(v, key) => nonCardPaymentsService.recordChequeReturn(s.obligationId, { returnOutcome: v.outcome as "RETURNED", returnReason: v.reason.trim(), externalReference: v.ref.trim() || null, idempotencyKey: key })}
          onDone={reload}
        />
      )}
      {steps.refund && (
        <FinanceAction
          label="Confirm refund paid"
          title="Confirm refund paid"
          statement={(v) => `Records that Finance has already paid ${money(v.amount)} back to the buyer for ${s.paymentReference} (${s.orderNumber}).`}
          confirmLabel="Confirm refund"
          variant="action"
          fields={[
            { name: "amount", label: "Refunded amount (AED)", kind: "money", required: true, initial: String(s.confirmedReceivedAmount) },
            { name: "ref", label: "Refund transfer reference", kind: "text", required: true },
            { name: "at", label: "Paid at", kind: "datetime", required: true },
            { name: "dest", label: "Paid to", kind: "text", required: true, hint: "e.g. buyer's account ending 4821" },
            REASON,
          ]}
          submit={(v, key) =>
            nonCardPaymentsService.confirmRefund(s.obligationId, {
              refundedAmount: Number(v.amount),
              currency: "AED",
              externalRefundRef: v.ref.trim(),
              executedAtUtc: localDateTime(v.at),
              returnDestinationSummary: v.dest.trim(),
              decisionReason: v.reason.trim(),
              idempotencyKey: key,
            })
          }
          onDone={reload}
        />
      )}
    </div>
  );
}

const EVIDENCE_DONE = new Set(["ACCEPTED", "REJECTED"]);

/** Review one piece of buyer evidence. Accepting evidence isn't clearance; the receipt or clearance step is. */
export function VerifyEvidence({ d, e }: { d: AdminPaymentDetailDto; e: PaymentEvidenceDto }) {
  const reload = useReload(d.summary.obligationId);
  if (!canRunOperation(d, "ACKNOWLEDGE_EVIDENCE") || EVIDENCE_DONE.has(e.verificationStatus)) return null;
  return (
    <FinanceAction
      label="Review"
      title="Review buyer evidence"
      statement={() => `Your decision on the ${humanize(e.evidenceType).toLowerCase()} for ${formatMoney(e.claimedAmount, e.currency)} (${d.summary.paymentReference}). Accepting evidence doesn't mark the payment as received; record the bank receipt or cheque for that.`}
      confirmLabel="Save decision"
      fields={[
        {
          name: "decision",
          label: "Decision",
          kind: "select",
          required: true,
          initial: "ACKNOWLEDGED",
          options: [
            { value: "ACKNOWLEDGED", label: "Acknowledged (seen, checking)" },
            { value: "ACCEPTED", label: "Accepted" },
            { value: "CORRECTION_REQUIRED", label: "Ask buyer to correct" },
            { value: "REJECTED", label: "Rejected" },
          ],
        },
        { name: "reason", label: "Reason", kind: "textarea", hint: "Required unless you accept. The buyer may see it." },
      ]}
      submit={(v) => {
        if (v.decision !== "ACCEPTED" && !v.reason.trim()) return Promise.reject(new Error("Add a reason for this decision."));
        return nonCardPaymentsService.verifyEvidence(d.summary.obligationId, e.evidenceId, { decision: v.decision as "ACCEPTED", reason: v.reason.trim() || null });
      }}
      onDone={reload}
    />
  );
}

/** E4: void a wrong receipt. Offered only when the receipt says canVoid AND the payment allows VOID_RECEIPT. */
export function VoidReceipt({ d, r }: { d: AdminPaymentDetailDto; r: ClearedPaymentReceiptDto }) {
  const reload = useReload(d.summary.obligationId);
  if (r.isVoided || r.canVoid !== true || !canRunOperation(d, "VOID_RECEIPT")) return null;
  return (
    <FinanceAction
      label="Void"
      title="Void this receipt"
      tone="danger"
      variant="danger-ghost"
      statement={() => `Voids the receipt of ${formatMoney(r.receivedAmount, r.currency)} (bank ref ${r.externalTransactionRef}, account ${r.receivingAccountId}). It stays in the history marked void, and the amount no longer counts towards this payment. Record the correct receipt afterwards.`}
      confirmLabel="Void receipt"
      fields={[{ ...REASON, hint: "Why it was wrong. Kept in the payment's history." }]}
      submit={(v, key) => nonCardPaymentsService.voidReceipt(r.receiptId, { reason: v.reason.trim(), idempotencyKey: key })}
      onDone={reload}
    />
  );
}

const ALLOCATABLE_EXCLUDED = ["EXPIRED", "CLEARED", "REFUNDED", "PAYMENT_REJECTED", "CANCELLED", "RETURNED", "STOPPED_OR_CANCELLED"];

/** Money on the bank statement that matched no payment reference: record it, then allocate it to a payment. */
export function UnmatchedReceipts() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: nonCardPaymentKeys.unmatched, queryFn: ({ signal }) => nonCardPaymentsService.unmatched(signal), retry: false });
  const reload = React.useCallback(() => void qc.invalidateQueries({ queryKey: nonCardPaymentKeys.all }), [qc]);
  const columns = React.useMemo<ColumnDef<ClearedPaymentReceiptDto>[]>(
    () => [
      {
        header: "Received",
        id: "amount",
        cell: ({ row }) => (
          <div className="tabular-nums">
            <p className="font-medium">{formatMoney(row.original.receivedAmount, row.original.currency)}</p>
            {row.original.allocatedAmount > 0 && <p className="text-[11px] text-muted-foreground">{formatMoney(row.original.allocatedAmount, row.original.currency)} allocated</p>}
          </div>
        ),
      },
      {
        header: "Bank reference",
        id: "ref",
        cell: ({ row }) => (
          <div>
            <p className="font-mono text-xs">{row.original.externalTransactionRef}</p>
            <p className="text-[11px] text-muted-foreground">{row.original.providerOrBankName}</p>
          </div>
        ),
      },
      { header: "Method", id: "method", cell: ({ row }) => humanize(row.original.paymentMethod) },
      { header: "Value date", id: "date", cell: ({ row }) => <span className="text-xs">{fmtUtc(row.original.valueDateUtc)}</span> },
      { header: "", id: "act", cell: ({ row }) => <AllocateReceipt r={row.original} onDone={reload} /> },
    ],
    [reload],
  );
  return (
    <SectionCard>
      <Toolbar
        left={<h3 className="font-heading text-base font-bold">Unmatched receipts</h3>}
        right={
          <>
            <RecordUnmatched onDone={reload} />
            <RefreshButton onClick={() => void q.refetch()} spinning={q.isFetching} />
          </>
        }
      />
      <DataTable
        caption="Unmatched receipts"
        columns={columns}
        data={q.data}
        getRowId={(r) => r.receiptId}
        isLoading={q.isLoading}
        isFetching={q.isFetching && !q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        emptyTitle="No unmatched receipts"
        emptyDescription="Money on the bank statement that matches no payment reference shows here."
      />
    </SectionCard>
  );
}

function RecordUnmatched({ onDone }: { onDone: () => void }) {
  return (
    <FinanceAction
      label="Record unmatched receipt"
      title="Record unmatched receipt"
      statement={(v) => `Records ${formatMoney(Number(v.amount) || 0, "AED")} seen on the bank statement (${v.ref || "no reference yet"}) that matches no payment reference. You can allocate it to a payment afterwards.`}
      confirmLabel="Record receipt"
      fields={[
        { name: "method", label: "Method", kind: "select", required: true, initial: "BANK_TRANSFER", options: [{ value: "BANK_TRANSFER", label: "Bank transfer" }, { value: "CHEQUE", label: "Cheque" }] },
        { name: "ref", label: "Bank transaction reference", kind: "text", required: true },
        { name: "account", label: "Receiving account ID", kind: "text", required: true },
        { name: "bank", label: "Bank", kind: "text", required: true },
        { name: "amount", label: "Amount received (AED)", kind: "money", required: true },
        { name: "valueDate", label: "Value date", kind: "date", required: true, initial: today() },
        REASON,
      ]}
      submit={(v, key) =>
        nonCardPaymentsService.recordUnmatchedReceipt({
          paymentMethod: v.method as "BANK_TRANSFER",
          externalTransactionRef: v.ref.trim(),
          receivingAccountId: v.account.trim(),
          providerOrBankName: v.bank.trim(),
          receivedAmount: Number(v.amount),
          currency: "AED",
          valueDateUtc: dubaiDate(v.valueDate),
          decisionReason: v.reason.trim(),
          idempotencyKey: key,
        })
      }
      onDone={onDone}
    />
  );
}

/** Allocate an unmatched receipt to a payment chosen by order number or payment reference (never a pasted ID). */
function AllocateReceipt({ r, onDone }: { r: ClearedPaymentReceiptDto; onDone: () => void }) {
  const candidates = useQuery({
    queryKey: ["non-card-payments", "allocation-candidates", r.paymentMethod],
    queryFn: ({ signal }) => nonCardPaymentsService.list({ page: 1, pageSize: 100, paymentMethod: r.paymentMethod }, signal),
    retry: false,
    staleTime: 30_000,
  });
  const items = (candidates.data?.items ?? []).filter((o) => !ALLOCATABLE_EXCLUDED.includes(o.obligationStatus));
  const options = [
    { value: "", label: candidates.isLoading ? "Loading payments…" : items.length ? "Choose a payment" : "No open payments for this method" },
    ...items.map((o) => ({ value: o.obligationId, label: `${o.orderNumber} · ${o.paymentReference} · ${formatMoney(o.outstandingAmount, o.currency)} outstanding` })),
  ];
  const remaining = r.receivedAmount - r.allocatedAmount;
  return (
    <FinanceAction
      label="Allocate"
      title="Allocate receipt to a payment"
      statement={(v) => {
        const o = items.find((x) => x.obligationId === v.obligation);
        return `Allocates ${formatMoney(remaining, r.currency)} (bank ref ${r.externalTransactionRef}) to ${o ? `${o.orderNumber}, ${o.paymentReference}` : "the payment you choose"}.`;
      }}
      confirmLabel="Allocate"
      fields={[{ name: "obligation", label: "Payment", kind: "select", required: true, options }, REASON]}
      submit={(v, key) => nonCardPaymentsService.allocateUnmatchedReceipt(r.receiptId, { obligationId: v.obligation, decisionReason: v.reason.trim(), idempotencyKey: key })}
      onDone={onDone}
    />
  );
}

export function ExecutionBlocked({ d }: { d: AdminPaymentDetailDto }) {
  if (d.summary.reconciliationStatus === "INCORRECT_ACCOUNT" || d.receipts?.some((r) => r.reconciliationStatus === "INCORRECT_ACCOUNT")) {
    const wrong = d.receipts?.find((r) => r.reconciliationStatus === "INCORRECT_ACCOUNT");
    const expected = snapshotAccount(d).accountId;
    return (
      <Notice tone="danger" title="Receipt recorded against the wrong account">
        A receipt{wrong ? ` (bank ref ${wrong.externalTransactionRef})` : ""} was recorded with receiving account &ldquo;{wrong?.receivingAccountId ?? "?"}&rdquo;
        {expected ? `, but this order's money goes to ${expected}` : ""}, so the server put the payment in reconciliation. The order won&apos;t go ahead until it&apos;s
        resolved. {canRunOperation(d, "VOID_RECEIPT") && wrong?.canVoid ? "Void the wrong receipt below, then record the correct one." : "Don't record another receipt; this one can't be voided here, so ask the backend team to correct it."}
      </Notice>
    );
  }
  if (financeActionsAllowed(d)) return null;
  // The payment-level reason, else the first per-operation reason the server gave.
  const opReason = Object.values(d.operationCapabilities ?? {}).find((c) => c?.blockedReason)?.blockedReason ?? null;
  const reason = d.executionBlockedReason ?? opReason;
  const text =
    d.executionStatus === "FEATURE_DISABLED" && reason && /verification/i.test(reason)
      ? "Finance verification is switched off on the server."
      : d.executionStatus === "ALREADY_COMPLETED"
        ? "Nothing left to do on this payment."
        : (reason ?? "The server doesn't allow any Finance step on this payment right now.");
  return <p className="rounded-md bg-surface-muted px-3 py-2 text-xs text-muted-foreground">Finance actions unavailable: {text}</p>;
}

