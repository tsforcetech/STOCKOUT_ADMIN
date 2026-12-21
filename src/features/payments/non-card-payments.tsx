import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useQuery } from "@tanstack/react-query";
import {
  BankIcon,
  ClockIcon,
  FileTextIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { DetailList } from "@/components/common/page-header";
import {
  RefreshButton,
  SectionCard,
  Toolbar,
} from "@/components/common/section-card";
import { StatCards } from "@/components/common/stat-cards";
import { DataTable } from "@/components/tables/data-table";
import { SearchInput } from "@/components/tables/table-toolbar";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/input";
import { Badge, type BadgeTone } from "@/components/ui/misc";
import { ErrorState } from "@/components/feedback/states";
import { formatMoney, formatNumber, humanize } from "@/lib/utils/format";
import type { AdminPaymentQueueItemDto } from "@/api/types/non-card-payments";
import {
  nonCardPaymentKeys,
  nonCardPaymentsService,
} from "@/services/non-card-payments.service";
import { Notice, fmtUtc } from "@/features/listings/shared";
import { Execution } from "./execution";
import { ExecutionBlocked, ObligationActions, UnmatchedReceipts, VerifyEvidence, VoidReceipt } from "./non-card-actions";
import { StockCommitment } from "./stock-commitment";
import { adminOrderKeys, adminOrdersService } from "@/services/admin-orders.service";
import { effectiveOrderStatus } from "@/features/orders/order-labels";

/**
 * Bank transfer and cheque payments (PAYMENT-METHODS-01). Finance records here what it confirmed outside StockOut:
 * evidence review, bank receipts, cheque received/deposited/cleared/returned, refunds paid. Nothing here transfers
 * money. Actions show only when the server reports the payment actionable (canExecuteOperation). Evidence or a cheque
 * receipt never means the money has cleared; only CLEARED does.
 */

const STATUS_TONE: Record<string, BadgeTone> = {
  CLEARED: "success",
  REFUNDED: "neutral",
  PARTIALLY_REFUNDED: "info",
  PAYMENT_REJECTED: "danger",
  REJECTED: "danger",
  RETURNED: "danger",
  STOPPED_OR_CANCELLED: "danger",
  EXPIRED: "neutral",
  RECONCILIATION_REQUIRED: "danger",
  LATE_PAYMENT_REVIEW: "warning",
  OVERPAYMENT_REVIEW: "warning",
  PARTIALLY_RECEIVED: "warning",
  UNDER_FINANCE_REVIEW: "warning",
  EVIDENCE_SUBMITTED: "info",
};
const StatusBadge = ({ v }: { v: string | null | undefined }) =>
  v ? (
    <Badge tone={STATUS_TONE[v] ?? "neutral"}>{humanize(v)}</Badge>
  ) : (
    <span className="text-muted-foreground">—</span>
  );
const METHOD: Record<string, string> = {
  BANK_TRANSFER: "Bank transfer",
  CHEQUE: "Cheque",
  CARD: "Card",
};

const STATUSES = [
  "AWAITING_TRANSFER",
  "AWAITING_CHEQUE",
  "EVIDENCE_SUBMITTED",
  "UNDER_FINANCE_REVIEW",
  "PARTIALLY_RECEIVED",
  "CHEQUE_RECEIVED",
  "DEPOSITED",
  "CLEARANCE_PENDING",
  "CLEARED",
  "LATE_PAYMENT_REVIEW",
  "OVERPAYMENT_REVIEW",
  "RECONCILIATION_REQUIRED",
  "REFUND_PENDING",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
  "EXPIRED",
  "PAYMENT_REJECTED",
  "RETURNED",
];

export function NonCardPayments({
  state,
  set,
}: {
  state: {
    method: string;
    status: string;
    ref: string;
    page: number;
    pageSize: number;
    obligation: string;
  };
  set: (
    p: Partial<{
      method: string;
      status: string;
      ref: string;
      page: number;
      pageSize: number;
      obligation: string;
    }>,
  ) => void;
}) {
  const summary = useQuery({
    queryKey: nonCardPaymentKeys.summary,
    queryFn: ({ signal }) => nonCardPaymentsService.summary(signal),
    retry: false,
  });
  const query = {
    page: state.page,
    pageSize: state.pageSize,
    paymentMethod: state.method,
    obligationStatus: state.status,
    paymentReference: state.ref.trim(),
  };
  const list = useQuery({
    queryKey: nonCardPaymentKeys.list(query),
    queryFn: ({ signal }) => nonCardPaymentsService.list(query, signal),
    retry: false,
    placeholderData: (p) => p,
  });
  const sm = summary.data;
  const loading = summary.isLoading;
  const unavailable = summary.error ? "Summary unavailable" : undefined;

  const columns = React.useMemo<ColumnDef<AdminPaymentQueueItemDto>[]>(
    () => [
      {
        header: "Order",
        accessorKey: "orderNumber",
        cell: ({ row }) => (
          <div>
            <p className="font-medium text-foreground">
              {row.original.orderNumber}
            </p>
            <p className="font-mono text-[11px] text-muted-foreground">
              {row.original.paymentReference}
            </p>
          </div>
        ),
      },
      {
        header: "Method",
        id: "method",
        cell: ({ row }) =>
          METHOD[row.original.paymentMethod] ??
          humanize(row.original.paymentMethod),
      },
      {
        header: "Expected",
        id: "expected",
        cell: ({ row }) => (
          <div className="tabular-nums">
            <p className="font-medium">
              {formatMoney(row.original.expectedAmount, row.original.currency)}
            </p>
            {row.original.confirmedReceivedAmount > 0 && (
              <p className="text-[11px] text-muted-foreground">
                {formatMoney(
                  row.original.confirmedReceivedAmount,
                  row.original.currency,
                )}{" "}
                received
              </p>
            )}
          </div>
        ),
      },
      {
        header: "Status",
        id: "status",
        cell: ({ row }) => <StatusBadge v={row.original.obligationStatus} />,
      },
      {
        header: "Pay by",
        id: "deadline",
        cell: ({ row }) => (
          <span className="text-xs">
            {fmtUtc(row.original.reservationDeadlineUtc)}
          </span>
        ),
      },
      {
        header: () => <span className="sr-only">Action</span>,
        id: "open",
        cell: ({ row }) => (
          <span className={row.original.obligationStatus === "EVIDENCE_SUBMITTED" ? "inline-flex rounded-md bg-action px-3 py-1.5 text-xs font-medium text-action-foreground" : "inline-flex rounded-md border border-border px-3 py-1.5 text-xs font-medium"}>
            {row.original.obligationStatus === "EVIDENCE_SUBMITTED" ? "Review proof" : "Open"}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-4">
      <Notice>
        Finance records bank and cheque payments here once they show on
        StockOut&apos;s bank statement. These actions record what Finance
        confirmed; they don&apos;t send, collect or refund money. Buyer evidence
        or a received cheque isn&apos;t cleared money: only a recorded receipt or
        clearance is.
      </Notice>
      <StatCards
        items={[
          {
            onClick: () => set({ method: "BANK_TRANSFER", status: "AWAITING_TRANSFER", page: 1 }),
            active: state.status === "AWAITING_TRANSFER",
            label: "Awaiting bank transfer",
            value: formatNumber(sm?.awaitingBankTransferCount),
            icon: <BankIcon />,
            loading,
            unavailable,
            hint: sm
              ? formatMoney(sm.awaitingBankTransferAmount, "AED")
              : undefined,
          },
          {
            onClick: () => set({ method: "CHEQUE", status: "AWAITING_CHEQUE", page: 1 }),
            active: state.status === "AWAITING_CHEQUE",
            label: "Awaiting cheque",
            value: formatNumber(sm?.awaitingChequeCount),
            icon: <FileTextIcon />,
            loading,
            unavailable,
            hint: sm ? formatMoney(sm.awaitingChequeAmount, "AED") : undefined,
          },
          {
            onClick: () => set({ method: "", status: "EVIDENCE_SUBMITTED", page: 1 }),
            active: state.status === "EVIDENCE_SUBMITTED",
            label: "Evidence to review",
            value: formatNumber(sm?.evidenceSubmittedCount),
            icon: <ClockIcon />,
            loading,
            unavailable,
            hint: sm
              ? `${formatNumber(sm.financeReviewPendingCount)} in Finance review`
              : undefined,
          },
          {
            onClick: () => set({ method: "", status: "RECONCILIATION_REQUIRED", page: 1 }),
            active: state.status === "RECONCILIATION_REQUIRED",
            label: "Need reconciliation",
            value: formatNumber(sm?.reconciliationRequiredCount),
            icon: <WarningIcon />,
            loading,
            unavailable,
            hint: sm
              ? `${formatNumber(sm.unmatchedReceiptsCount)} unmatched receipts · ${formatNumber(sm.latePaymentsCount)} late`
              : undefined,
            hintTone: sm?.reconciliationRequiredCount ? "danger" : "muted",
          },
        ]}
      />
      <SectionCard>
        <Toolbar
          left={
            <>
              <SearchInput
                value={state.ref}
                onChange={(ref) => set({ ref, page: 1 })}
                placeholder="Payment reference"
                label="Search payment reference"
              />
              <NativeSelect
                className="h-[38px] w-full sm:w-44"
                value={state.method}
                onChange={(e) => set({ method: e.target.value, page: 1 })}
                aria-label="Method"
              >
                <option value="">Any method</option>
                <option value="BANK_TRANSFER">Bank transfer</option>
                <option value="CHEQUE">Cheque</option>
              </NativeSelect>
              <NativeSelect
                className="h-[38px] w-full sm:w-56"
                value={state.status}
                onChange={(e) => set({ status: e.target.value, page: 1 })}
                aria-label="Status"
              >
                <option value="">Any status</option>
                {STATUSES.map((x) => (
                  <option key={x} value={x}>
                    {humanize(x)}
                  </option>
                ))}
              </NativeSelect>
            </>
          }
          right={
            <RefreshButton
              onClick={() => (void list.refetch(), void summary.refetch())}
              spinning={list.isFetching}
            />
          }
        />
        <DataTable
          caption="Bank transfer and cheque payments"
          columns={columns}
          data={list.data?.items}
          getRowId={(o) => o.obligationId}
          isLoading={list.isLoading}
          isFetching={list.isFetching && !list.isLoading}
          error={list.error}
          onRetry={() => list.refetch()}
          onRowClick={(o) => set({ obligation: o.obligationId })}
          mobileCard={(o) => (
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium">{o.orderNumber}</span>
                <span className="shrink-0 font-medium tabular-nums">{formatMoney(o.expectedAmount, o.currency)}</span>
              </div>
              <p className="truncate font-mono text-[11px] text-muted-foreground">{o.paymentReference}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge v={o.obligationStatus} />
                <span className="text-xs text-muted-foreground">{o.paymentMethod === "CHEQUE" ? "Cheque" : "Bank transfer"} · pay by {fmtUtc(o.reservationDeadlineUtc)}</span>
              </div>
              <p className="text-xs font-medium text-foreground underline underline-offset-4">{o.obligationStatus === "EVIDENCE_SUBMITTED" ? "Review proof & record payment" : "Open"}</p>
            </div>
          )}
          pagination={{
            page: state.page,
            pageSize: state.pageSize,
            totalCount: list.data?.totalCount ?? 0,
            onPageChange: (page) => set({ page }),
            onPageSizeChange: (pageSize) => set({ pageSize, page: 1 }),
          }}
          emptyTitle="No bank transfer or cheque payments"
          emptyDescription="They appear here once Finance switches these methods on and a buyer chooses one."
        />
      </SectionCard>
      <UnmatchedReceipts />
      <PaymentDetail
        id={state.obligation}
        onClose={() => set({ obligation: "" })}
      />
    </div>
  );
}

function PaymentDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({
    queryKey: nonCardPaymentKeys.detail(id),
    queryFn: ({ signal }) => nonCardPaymentsService.detail(id, signal),
    enabled: !!id,
    retry: false,
  });
  const d = q.data;
  const s = d?.summary;
  const cur = s?.currency ?? "AED";
  // The server can leave a payment open after its order is cancelled: read the order so Finance is warned before recording money.
  const order = useQuery({
    queryKey: adminOrderKeys.detail(s?.orderId ?? ""),
    queryFn: ({ signal }) => adminOrdersService.detail(s!.orderId, signal),
    enabled: !!s?.orderId,
    retry: false,
  });
  const o = order.data?.order ?? null;
  const cancelledOpen = !!o && effectiveOrderStatus(o) === "CANCELLED" && !!s && !s.clearedAtUtc && s.obligationStatus !== "CLEARED" && !(s.confirmedReceivedAmount > 0);
  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size="xl"
        title={
          s
            ? `${s.orderNumber} · ${METHOD[s.paymentMethod] ?? humanize(s.paymentMethod)}`
            : "Payment"
        }
        description={s ? `Reference ${s.paymentReference}` : undefined}
      >
        {q.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : q.error || !d || !s ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge v={s.obligationStatus} />
              {s.evidenceStatus && (
                <Badge tone="neutral">
                  Evidence: {humanize(s.evidenceStatus)}
                </Badge>
              )}
              {s.chequeStatus && (
                <Badge tone="neutral">Cheque: {humanize(s.chequeStatus)}</Badge>
              )}
              {s.reconciliationStatus && (
                <Badge tone="neutral">
                  Match: {humanize(s.reconciliationStatus)}
                </Badge>
              )}
              <span className="ml-auto">
                <Execution r={d} />
              </span>
            </div>
            <ExecutionBlocked d={d} />
            {cancelledOpen && (
              <Notice tone="danger" title="Order cancelled: don't record a receipt">
                {s.orderNumber} is cancelled, but this payment is still {humanize(s.obligationStatus).toLowerCase()} on the server. Nothing is due from the buyer. Don&apos;t record a bank
                receipt. If the buyer pays anyway, it needs a refund.
              </Notice>
            )}
            <ObligationActions d={d} />
            <DetailList
              columns={3}
              items={[
                {
                  label: "Expected",
                  value: formatMoney(s.expectedAmount, cur),
                },
                {
                  label: "Confirmed received",
                  value: formatMoney(s.confirmedReceivedAmount, cur),
                },
                {
                  label: "Outstanding",
                  value: formatMoney(s.outstandingAmount, cur),
                },
                { label: "Excess", value: formatMoney(s.excessAmount, cur) },
                { label: "Pay by", value: fmtUtc(s.reservationDeadlineUtc) },
                {
                  label: "Cleared",
                  value: s.clearedAtUtc
                    ? fmtUtc(s.clearedAtUtc)
                    : "Not cleared",
                },
              ]}
            />
            <Section
              title={`Buyer evidence (${d.evidence.length})`}
              empty="No evidence submitted."
            >
              {d.evidence.map((e) => (
                <li
                  key={e.evidenceId}
                  className="flex flex-wrap items-center gap-2 py-2"
                >
                  <span className="font-medium">
                    {humanize(e.evidenceType)}
                  </span>
                  <span className="text-muted-foreground">
                    {formatMoney(e.claimedAmount, e.currency)}
                  </span>
                  {e.fileName && (
                    <span className="text-xs text-muted-foreground">
                      {e.fileName}
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {fmtUtc(e.submittedAtUtc)}
                  </span>
                  <span className="ml-auto flex items-center gap-2">
                    <StatusBadge v={e.verificationStatus} />
                    <VerifyEvidence d={d} e={e} />
                  </span>
                </li>
              ))}
            </Section>
            <Section
              title={`Bank receipts (${d.receipts.length})`}
              empty="No receipt recorded."
            >
              {d.receipts.map((r) => (
                <li
                  key={r.receiptId}
                  className="flex flex-wrap items-center gap-2 py-2"
                >
                  <span className="font-medium">
                    {formatMoney(r.receivedAmount, r.currency)}
                  </span>
                  <span className="text-muted-foreground">
                    {r.providerOrBankName}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {r.externalTransactionRef}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    value {fmtUtc(r.valueDateUtc)}
                  </span>
                  <span className="ml-auto flex items-center gap-2">
                    {r.isVoided ? <StatusBadge v="VOIDED" /> : <StatusBadge v={r.reconciliationStatus} />}
                    <VoidReceipt d={d} r={r} />
                  </span>
                  {r.isVoided && (
                    <span className="w-full text-xs text-muted-foreground">
                      Voided {fmtUtc(r.voidedAtUtc ?? null)}
                      {r.voidReason ? ` · ${r.voidReason}` : ""}
                    </span>
                  )}
                </li>
              ))}
            </Section>
            <StockCommitment d={d} />
            {d.cheque && (
              <div>
                <h3 className="mb-2 font-heading text-base font-bold">
                  Cheque
                </h3>
                <DetailList
                  columns={3}
                  items={[
                    { label: "Number", value: d.cheque.chequeNumber },
                    { label: "Bank", value: d.cheque.issuingBank },
                    {
                      label: "Amount",
                      value: formatMoney(
                        d.cheque.faceAmount,
                        d.cheque.currency,
                      ),
                    },
                    {
                      label: "Status",
                      value: <StatusBadge v={d.cheque.status} />,
                    },
                    {
                      label: "Deposited",
                      value: d.cheque.depositedAtUtc
                        ? fmtUtc(d.cheque.depositedAtUtc)
                        : "—",
                    },
                    {
                      label: "Cleared",
                      value: d.cheque.clearedAtUtc
                        ? fmtUtc(d.cheque.clearedAtUtc)
                        : "—",
                    },
                  ]}
                />
              </div>
            )}
            <Section
              title={`History (${d.auditTrail.length})`}
              empty="No history yet."
            >
              {d.auditTrail.map((a) => (
                <li
                  key={a.auditId}
                  className="flex flex-wrap gap-x-2 py-1.5 text-xs"
                >
                  <span className="text-muted-foreground">
                    {fmtUtc(a.createdAtUtc)}
                  </span>
                  <span className="font-medium">{humanize(a.actionType)}</span>
                  {a.newStatus && (
                    <span>
                      {a.previousStatus && a.previousStatus !== a.newStatus
                        ? `${humanize(a.previousStatus)} → `
                        : ""}
                      {humanize(a.newStatus)}
                    </span>
                  )}
                  {a.amount != null && (
                    <span>{formatMoney(a.amount, cur)}</span>
                  )}
                  <span className="text-muted-foreground">
                    · {humanize(a.actorRole)}
                  </span>
                </li>
              ))}
            </Section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Section({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: React.ReactNode[];
}) {
  return (
    <div>
      <h3 className="mb-1 font-heading text-base font-bold">{title}</h3>
      {children.length ? (
        <ul className="divide-y divide-border">{children}</ul>
      ) : (
        <p className="text-muted-foreground">{empty}</p>
      )}
    </div>
  );
}
