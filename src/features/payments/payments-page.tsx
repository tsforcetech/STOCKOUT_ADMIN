import { showVat } from "@/lib/tax";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { NavLink } from "react-router";
import {
  CaretRightIcon,
  CheckCircleIcon,
  ClockIcon,
  CreditCardIcon,
  WarningCircleIcon,
  WarningIcon,
  XCircleIcon,
  XIcon,
} from "@phosphor-icons/react";
import { PageHeader, DetailList } from "@/components/common/page-header";
import {
  RefreshButton,
  SectionCard,
  Toolbar,
} from "@/components/common/section-card";
import { StatCards } from "@/components/common/stat-cards";
import { FilterPills } from "@/components/common/filter-pills";
import { DataTable } from "@/components/tables/data-table";
import { SearchInput } from "@/components/tables/table-toolbar";
import { FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, SheetContent } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/misc";
import { Input } from "@/components/ui/input";
import { ErrorState } from "@/components/feedback/states";
import { useUrlState } from "@/hooks/use-url-state";
import { isApiError } from "@/lib/api/errors";
import { formatMoney, formatNumber } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import type { PaymentRefundEvaluationDto } from "@/api/types/financial";
import { Execution } from "./execution";
import { NonCardPayments } from "./non-card-payments";
import { PayoutBatches } from "./payout-batches";
import { Rev01RefundCheck } from "./rev01-refund";
import type { AdminOrderListItemDto } from "@/api/types/admin-orders";
import {
  adminOrderKeys,
  adminOrdersService,
} from "@/services/admin-orders.service";
import {
  friendlyDate,
  orderPayment,
} from "@/features/orders/order-list-helpers";
import { financialKeys, financialService } from "@/services/financial.service";
import { Notice, PanelTitle, fmtUtc, isGuid } from "@/features/listings/shared";
import { BuyerCompany } from "@/features/listings/shared";

const MESSAGES: Record<string, string> = {
  ORDER_NOT_FOUND: "No order with that ID.",
  SUBORDER_NOT_FOUND: "No seller sub-order with that ID.",
  ORDER_EMPTY: "This order has no seller sub-orders to evaluate.",
  INVALID_REFUND_REQUEST: "Enter a refund amount greater than zero.",
  FORBIDDEN: "Finance checks need Platform Admin authority.",
};
const message = (e: unknown) =>
  (isApiError(e) && e.code && MESSAGES[e.code]) || null;

function Failure({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const m = message(error);
  return m ? (
    <Notice tone="warning">{m}</Notice>
  ) : (
    <ErrorState error={error} onRetry={onRetry} />
  );
}

function OrderChecks({
  orderId,
  onPayout,
  payoutFor,
}: {
  orderId: string;
  onPayout: (subOrderId: string) => void;
  payoutFor: string;
}) {
  const commission = useQuery({
    queryKey: financialKeys.commission(orderId),
    queryFn: ({ signal }) => financialService.commission(orderId, signal),
    retry: false,
  });
  const capture = useQuery({
    queryKey: financialKeys.capture(orderId),
    queryFn: ({ signal }) => financialService.captureReadiness(orderId, signal),
    retry: false,
  });
  const c = commission.data;
  const cur = c?.currency ?? "AED";
  const money = (n: number) => formatMoney(n, cur);

  return (
    <div className="space-y-4">
      <SectionCard>
        <PanelTitle
          title={`Commission breakdown${c ? ` · ${c.orderNumber}` : ""}`}
          description="What the buyer pays, what StockOut keeps and what each seller is allocated."
        />
        {commission.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : commission.error || !c ? (
          <Failure
            error={commission.error}
            onRetry={() => void commission.refetch()}
          />
        ) : (
          <>
            <DetailList
              columns={3}
              items={[
                { label: "Buyer pays", value: money(c.totalBuyerPayable) },
                {
                  label: showVat(c.aggregateMaterialVat) ? "Materials (excl. VAT)" : "Materials",
                  value: money(c.aggregateMaterialAmount),
                },
                ...(showVat(c.aggregateMaterialVat)
                  ? [{ label: "Materials VAT", value: money(c.aggregateMaterialVat) }]
                  : []),
                {
                  label: "Delivery",
                  value: showVat(c.aggregateDeliveryVat) ? `${money(c.aggregateDeliveryAmount)} + VAT ${money(c.aggregateDeliveryVat)}` : money(c.aggregateDeliveryAmount),
                },
                {
                  label: "Platform service charge",
                  value: showVat(c.totalCommissionVat) ? `${money(c.totalPlatformServiceCharge)} + VAT ${money(c.totalCommissionVat)}` : money(c.totalPlatformServiceCharge),
                },
                {
                  label: "Platform keeps",
                  value: money(c.totalPlatformRetainedRevenue),
                },
                {
                  label: "Sellers allocated",
                  value: money(c.totalSellerPayoutAllocation),
                },
                ...(c.roundingResidual
                  ? [
                      {
                        label: "Rounding residual",
                        value: money(c.roundingResidual),
                      },
                    ]
                  : []),
              ]}
            />
            <div className="mt-4 overflow-x-auto">
              <table
                className="w-full min-w-[760px] text-sm"
                aria-label="Sub-order commission"
              >
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-2 pr-3 font-medium">Sub-order</th>
                    <th className="py-2 pr-3 text-right font-medium">Total</th>
                    <th className="py-2 pr-3 text-right font-medium">
                      Seller discount
                    </th>
                    <th className="py-2 pr-3 text-right font-medium">
                      Service charge
                    </th>
                    <th className="py-2 pr-3 text-right font-medium">
                      Charge VAT
                    </th>
                    <th className="py-2 pr-3 text-right font-medium">
                      Seller gets
                    </th>
                    <th className="py-2 text-right font-medium">
                      <span className="sr-only">Payout check</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {c.subOrders.map((s) => (
                    <tr
                      key={s.subOrderId}
                      className="border-b border-border last:border-0"
                    >
                      <td className="py-2 pr-3 font-mono text-xs">
                        {s.subOrderNumber}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {money(s.subOrderTotal)}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {money(s.sellerFundedDiscount)}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {money(s.platformServiceCharge)}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {money(s.commissionVatAmount)}
                      </td>
                      <td className="py-2 pr-3 text-right font-medium tabular-nums">
                        {money(s.netSellerPayoutAllocation)}
                      </td>
                      <td className="py-2 text-right">
                        <Button
                          size="sm"
                          variant={
                            payoutFor === s.subOrderId ? "primary" : "secondary"
                          }
                          onClick={() => onPayout(s.subOrderId)}
                          aria-label={`Payout check for ${s.subOrderNumber}`}
                        >
                          Payout check
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </SectionCard>

      <SectionCard>
        <PanelTitle
          title="Payment capture readiness"
          description="Whether the held card payment could be captured now."
          actions={capture.data ? <Execution r={capture.data} /> : undefined}
        />
        {capture.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : capture.error || !capture.data ? (
          <Failure
            error={capture.error}
            onRetry={() => void capture.refetch()}
          />
        ) : (
          <div className="space-y-2 text-sm">
            <p
              className={cn(
                "flex items-center gap-2 font-medium",
                capture.data.canCapture ? "text-success" : "text-foreground",
              )}
            >
              {capture.data.canCapture ? (
                <CheckCircleIcon weight="fill" className="size-5" />
              ) : (
                <XCircleIcon
                  weight="fill"
                  className="size-5 text-muted-foreground"
                />
              )}
              {capture.data.canCapture
                ? "Ready to capture"
                : "Not ready to capture"}
              {capture.data.requiresReconciliation && (
                <Badge tone="warning">Needs reconciliation</Badge>
              )}
            </p>
            <p className="text-body">{capture.data.description}</p>
            <p className="text-xs text-muted-foreground">
              Payment status {capture.data.currentPaymentStatus} ·{" "}
              {capture.data.code} · checked{" "}
              {fmtUtc(capture.data.evaluatedAtUtc)}
            </p>
          </div>
        )}
      </SectionCard>

      <RefundCheck orderId={orderId} currency={cur} />
    </div>
  );
}

function RefundCheck({
  orderId,
  currency,
}: {
  orderId: string;
  currency: string;
}) {
  const [amount, setAmount] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<PaymentRefundEvaluationDto | null>(
    null,
  );
  const [error, setError] = React.useState<unknown>(null);
  const value = Number(amount);
  const valid =
    Number.isFinite(value) &&
    value > 0 &&
    /^\d+(\.\d{1,2})?$/.test(amount.trim());
  React.useEffect(() => {
    setResult(null);
    setError(null);
  }, [orderId]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(
        await financialService.evaluateRefund(orderId, {
          orderId,
          requestedRefundAmount: value,
          reason: reason.trim(),
          subOrderId: null,
        }),
      );
    } catch (e) {
      setResult(null);
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard>
      <PanelTitle
        title="Refund check"
        description="Evaluates a refund: eligibility, whether it would be a pre-capture cancellation, and the commission that would be reversed. No refund is made."
      />
      <form
        className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) void run();
        }}
      >
        <FormField label={`Amount (${currency})`} htmlFor="ref-amount" required>
          <Input
            id="ref-amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
          />
        </FormField>
        <FormField label="Reason" htmlFor="ref-reason">
          <Input
            id="ref-reason"
            value={reason}
            maxLength={500}
            placeholder="Optional"
            onChange={(e) => setReason(e.target.value)}
          />
        </FormField>
        <Button
          type="submit"
          variant="secondary"
          disabled={!valid}
          loading={busy}
        >
          Evaluate
        </Button>
      </form>
      {!valid && (
        <p className="mt-2 text-xs text-muted-foreground">
          {amount.trim()
            ? "Enter an amount greater than zero, with up to 2 decimals."
            : "Enter the refund amount to evaluate."}
        </p>
      )}
      {error ? (
        <div className="mt-3">
          {message(error) ? (
            <Notice tone="warning">{message(error)}</Notice>
          ) : (
            <ErrorState error={error} onRetry={() => void run()} />
          )}
        </div>
      ) : null}
      {result && (
        <div
          className="mt-4 space-y-2 rounded-lg border border-border p-4 text-sm"
          role="status"
        >
          <p className="flex flex-wrap items-center gap-2 font-medium">
            {result.canRefund ? (
              <CheckCircleIcon weight="fill" className="size-5 text-success" />
            ) : (
              <WarningCircleIcon
                weight="fill"
                className="size-5 text-warning"
              />
            )}
            {result.canRefund
              ? `Refund possible: ${formatMoney(result.eligibleRefundAmount, currency)}`
              : "Refund not possible"}
            {result.isPreCaptureCancellation && (
              <Badge tone="info">Pre-capture cancellation (void)</Badge>
            )}
            <Execution r={result} />
          </p>
          <p className="text-body">{result.description}</p>
          <p className="text-xs text-muted-foreground">
            Commission reversed{" "}
            {formatMoney(result.commissionReversalAmount, currency)} + VAT{" "}
            {formatMoney(result.commissionVatReversalAmount, currency)} ·{" "}
            {result.code} · checked {fmtUtc(result.evaluatedAtUtc)}
          </p>
        </div>
      )}
    </SectionCard>
  );
}

function SettlementCheck({
  subOrderId,
  asOf,
}: {
  subOrderId: string;
  asOf: string;
}) {
  const asOfUtc = /^\d{4}-\d{2}-\d{2}$/.test(asOf)
    ? `${asOf}T23:59:59Z`
    : undefined;
  const q = useQuery({
    queryKey: financialKeys.settlement(subOrderId, asOf),
    queryFn: ({ signal }) =>
      financialService.settlement(subOrderId, asOfUtc, signal),
    retry: false,
  });
  const s = q.data;
  return (
    <SectionCard>
      <PanelTitle
        title={`Seller settlement eligibility${s ? ` · ${s.subOrderNumber}` : ""}`}
        description="The settlement checklist for one seller sub-order. No payout is made."
        actions={s ? <Execution r={s} /> : undefined}
      />
      {q.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : q.error || !s ? (
        <Failure error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="space-y-4 text-sm">
          <p
            className={cn(
              "flex items-center gap-2 font-medium",
              s.isEligible ? "text-success" : "text-foreground",
            )}
          >
            {s.isEligible ? (
              <CheckCircleIcon weight="fill" className="size-5" />
            ) : (
              <XCircleIcon
                weight="fill"
                className="size-5 text-muted-foreground"
              />
            )}
            {s.isEligible ? "Eligible for settlement" : "Not eligible yet"}{" "}
            <Badge tone="neutral">{s.payoutEligibilityStatus}</Badge>
          </p>
          <p className="text-body">{s.summary}</p>
          {s.blockedReason && (
            <p role="status" className="rounded-md bg-warning-soft px-3 py-2 text-sm text-foreground">
              Payout blocked: {s.blockedReason}
            </p>
          )}
          <DetailList
            columns={3}
            items={[
              {
                label: "Net payable to seller",
                value: formatMoney(s.netPayableAmount, s.settlementCurrency),
              },
              {
                label: "Commission deducted",
                value: formatMoney(s.deductedCommission, s.settlementCurrency),
              },
              ...(s.payoutDueDateUtc !== undefined
                ? [{ label: "Payout due", value: s.payoutDueDateUtc ? fmtUtc(s.payoutDueDateUtc) : "Not set yet" }]
                : []),
              ...(showVat(s.deductedCommissionVat)
                ? [{ label: "Commission VAT deducted", value: formatMoney(s.deductedCommissionVat, s.settlementCurrency) }]
                : []),
            ]}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                Not met ({s.failingChecks.length})
              </p>
              <ul className="space-y-1" aria-label="Failing checks">
                {s.failingChecks.map((c) => (
                  <li key={c} className="flex items-start gap-2">
                    <XCircleIcon
                      weight="fill"
                      className="mt-0.5 size-4 shrink-0 text-danger"
                      aria-hidden
                    />{" "}
                    {c}
                  </li>
                ))}
                {!s.failingChecks.length && (
                  <li className="text-muted-foreground">None</li>
                )}
              </ul>
            </div>
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                Met ({s.passingChecks.length})
              </p>
              <ul className="space-y-1" aria-label="Passing checks">
                {s.passingChecks.map((c) => (
                  <li key={c} className="flex items-start gap-2">
                    <CheckCircleIcon
                      weight="fill"
                      className="mt-0.5 size-4 shrink-0 text-success"
                      aria-hidden
                    />{" "}
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Checked {fmtUtc(s.evaluatedAtUtc)}
          </p>
        </div>
      )}
    </SectionCard>
  );
}

/** Buyer names are nullable (RDR-08): fall back to the account type and a short buyer reference, never blank. */
export function BuyerCell({
  o,
}: {
  o: Pick<
    AdminOrderListItemDto,
    | "buyerDisplayName"
    | "buyerEmail"
    | "buyerUserId"
    | "buyerAccountType"
    | "buyerOrganizationId"
  >;
}) {
  const name = o.buyerDisplayName || o.buyerEmail;
  return (
    <div className="min-w-0">
      <p className="truncate">
        <BuyerCompany
          orgId={o.buyerOrganizationId}
          fallback={
            name || (
              <span className="text-muted-foreground">Name unavailable</span>
            )
          }
        />
      </p>
      <p className="text-[11px] text-muted-foreground">
        {o.buyerAccountType === "BUSINESS"
          ? "Business"
          : o.buyerAccountType
            ? "Individual"
            : "Buyer"}{" "}
        ·{" "}
        <span className="font-mono">
          {o.buyerUserId.slice(0, 8).toUpperCase()}
        </span>
      </p>
    </div>
  );
}

const DEFAULTS = {
  view: "card",
  order: "",
  subOrder: "",
  asOf: "",
  q: "",
  page: 1,
  pageSize: 20,
  method: "",
  status: "",
  ref: "",
  npage: 1,
  npageSize: 20,
  obligation: "",
};

/** Tallies over the latest card payment attempts (the only payment list the backend has today). */
function usePaymentTotals() {
  const q = useQuery({
    queryKey: adminOrderKeys.payments({ page: 1, pageSize: 100 }),
    queryFn: ({ signal }) =>
      adminOrdersService.payments({ page: 1, pageSize: 100 }, signal),
    retry: false,
  });
  const items = q.data?.items ?? [];
  const held = items.filter(
    (p) =>
      p.orderId &&
      !p.capturedAmount &&
      !p.cancelledAtUtc &&
      p.authorizedAmount > 0 &&
      p.recoveryStatus === "NONE",
  );
  const captured = items.filter((p) => (p.capturedAmount ?? 0) > 0);
  const attention = items.filter(
    (p) =>
      p.operatorActionRequired ||
      p.isCapturedWithoutOrder ||
      (p.recoveryStatus && p.recoveryStatus !== "NONE"),
  );
  const noOrder = items.filter((p) => !p.orderId && !attention.includes(p));
  const sum = (xs: typeof items, f: (p: (typeof items)[number]) => number) =>
    xs.reduce((a, p) => a + (f(p) || 0), 0);
  return { q, held, captured, attention, noOrder, sum };
}

/**
 * /payments: pick an order from the list to see its money: what the buyer paid, what StockOut keeps, what each seller
 * gets, whether the card can be captured, a refund estimate and each seller's payout checklist. Evaluations only:
 * nothing is captured, refunded or paid out here.
 */
export default function PaymentsPage() {
  const [s, set] = useUrlState(DEFAULTS);
  const list = useQuery({
    queryKey: adminOrderKeys.list({
      page: s.page,
      pageSize: s.pageSize,
      q: s.q,
    }),
    queryFn: ({ signal }) =>
      adminOrdersService.list(
        { page: s.page, pageSize: s.pageSize, q: s.q },
        signal,
      ),
    retry: false,
  });
  const t = usePaymentTotals();
  const loading = t.q.isLoading;
  const unavailable = t.q.error ? "Payment list unavailable" : undefined;
  const selected = list.data?.items.find((o) => o.orderId === s.order) ?? null;

  const columns = React.useMemo<ColumnDef<AdminOrderListItemDto>[]>(
    () => [
      {
        header: "Order",
        accessorKey: "orderNumber",
        cell: ({ row }) => (
          <div>
            <p className="font-medium text-foreground">
              {row.original.orderNumber}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {friendlyDate(row.original.createdAtUtc)}
            </p>
          </div>
        ),
      },
      {
        header: "Buyer",
        id: "buyer",
        cell: ({ row }) => <BuyerCell o={row.original} />,
      },
      {
        header: "Sellers",
        id: "sellers",
        cell: ({ row }) => {
          const x = row.original.sellers;
          return x.length ? (
            <span>
              {x[0].sellerLegalName || x[0].sellerTradingName || "Seller"}
              {x.length > 1 && (
                <span className="text-muted-foreground"> +{x.length - 1}</span>
              )}
            </span>
          ) : (
            "—"
          );
        },
      },
      {
        header: "Buyer pays",
        accessorKey: "totalPayableAmount",
        cell: ({ row }) => (
          <span className="font-medium tabular-nums">
            {formatMoney(
              row.original.totalPayableAmount,
              row.original.currency,
            )}
          </span>
        ),
      },
      {
        header: "Payment",
        id: "payment",
        cell: ({ row }) => {
          const p = orderPayment(row.original);
          return (
            <div className="flex flex-col items-start gap-1">
              <Badge tone={p.tone} dot>
                {p.label}
              </Badge>
              {row.original.isPaymentCaptured && (
                <span className="text-[11px] text-muted-foreground">
                  {formatMoney(
                    row.original.capturedAmount,
                    row.original.currency,
                  )}{" "}
                  charged
                </span>
              )}
            </div>
          );
        },
      },
      {
        header: "",
        id: "open",
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
            {row.original.orderId === s.order ? "Viewing" : "View money"}{" "}
            <CaretRightIcon className="size-3.5" aria-hidden />
          </span>
        ),
      },
    ],
    [s.order],
  );

  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Payments & Payouts"
        description="Card payments and seller payouts for each order. Pick an order to see where its money goes."
        actions={
          <Button variant="secondary" size="sm" asChild>
            <NavLink to="/orders/payments">
              <WarningIcon /> Payment problems
              {t.attention.length ? ` (${t.attention.length})` : ""}
            </NavLink>
          </Button>
        }
      />
      <FilterPills
        className="mb-4"
        label="Payment type"
        items={[
          { value: "card", label: "Card payments" },
          { value: "noncard", label: "Bank transfer & cheque" },
          { value: "payouts", label: "Seller bank payouts" },
        ]}
        value={s.view}
        onChange={(view) => set({ view })}
      />
      {s.view === "payouts" ? (
        <PayoutBatches />
      ) : s.view === "noncard" ? (
        <NonCardPayments
          state={{
            method: s.method,
            status: s.status,
            ref: s.ref,
            page: s.npage,
            pageSize: s.npageSize,
            obligation: s.obligation,
          }}
          set={({ page, pageSize, ...rest }) =>
            set({
              ...rest,
              ...(page != null ? { npage: page } : {}),
              ...(pageSize != null ? { npageSize: pageSize } : {}),
            })
          }
        />
      ) : (
        <>
          <StatCards
            className="mb-4"
            items={[
              {
                to: "/orders/payments?status=AUTHORIZED",
                label: "Card holds waiting",
                value: formatNumber(t.held.length),
                icon: <CreditCardIcon />,
                loading,
                unavailable,
                hint: `${formatMoney(
                  t.sum(t.held, (p) => p.authorizedAmount),
                  "AED",
                )} held, not charged yet`,
              },
              {
                to: "/orders?payment=CAPTURED&range=",
                label: "Charged",
                value: formatNumber(t.captured.length),
                icon: <CheckCircleIcon />,
                loading,
                unavailable,
                hint: `${formatMoney(
                  t.sum(t.captured, (p) => p.capturedAmount ?? 0),
                  "AED",
                )} captured`,
              },
              {
                to: "/orders/payments?status=RECONCILIATION_REQUIRED",
                label: "Need attention",
                value: formatNumber(t.attention.length),
                icon: <WarningIcon />,
                loading,
                unavailable,
                hint: t.attention.length
                  ? "Open Payment problems"
                  : "Nothing to fix",
                hintTone: t.attention.length ? "danger" : "muted",
              },
              {
                to: "/orders/payments?status=",
                label: "Checkouts not completed",
                value: formatNumber(t.noOrder.length),
                icon: <ClockIcon />,
                loading,
                unavailable,
                hint: "Card authorised but no order placed",
              },
            ]}
          />
          <Notice className="mb-4">
            Nothing on this page moves money. Every check is a preview of what
            would happen.
          </Notice>
          <SectionCard>
            <Toolbar
              left={
                <SearchInput
                  value={s.q}
                  onChange={(q) => set({ q, page: 1 })}
                  placeholder="Order number, e.g. SO-10000001"
                  label="Search orders"
                />
              }
              right={
                <RefreshButton
                  onClick={() => (void list.refetch(), void t.q.refetch())}
                  spinning={list.isFetching}
                />
              }
            />
            <DataTable
              caption="Orders"
              columns={columns}
              data={list.data?.items}
              getRowId={(o) => o.orderId}
              isLoading={list.isLoading}
              isFetching={list.isFetching && !list.isLoading}
              error={list.error}
              onRetry={() => list.refetch()}
              onRowClick={(o) => set({ order: o.orderId, subOrder: "" })}
              pagination={{
                page: s.page,
                pageSize: s.pageSize,
                totalCount: list.data?.totalCount ?? 0,
                onPageChange: (page) => set({ page }),
                onPageSizeChange: (pageSize) => set({ pageSize, page: 1 }),
              }}
              emptyTitle={s.q ? "No orders match" : "No orders yet"}
              emptyDescription="Orders appear here as soon as a buyer places one."
            />
          </SectionCard>

          {/* The breakdown opens as a side drawer over the list, so the admin doesn't have to scroll down to it. */}
          <Dialog
            open={isGuid(s.order)}
            onOpenChange={(open) => {
              if (!open) set({ order: "", subOrder: "" });
            }}
          >
            {isGuid(s.order) && (
              <SheetContent
                side="right"
                title={
                  selected
                    ? `${selected.orderNumber} money breakdown`
                    : "Order money breakdown"
                }
                className="w-[min(64rem,100vw)] max-w-none overflow-y-auto bg-background"
              >
                <section
                  aria-label="Order money"
                  className="space-y-4 p-4 sm:p-6"
                >
                  <div className="sticky top-0 z-10 -mx-4 -mt-4 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-4 py-3 sm:-mx-6 sm:-mt-6 sm:px-6">
                    <h2 className="font-heading text-xl font-bold text-foreground">
                      {selected
                        ? `${selected.orderNumber} · money breakdown`
                        : "Order money breakdown"}
                    </h2>
                    <div className="flex gap-2">
                      <Button variant="ghost" size="sm" asChild>
                        <NavLink to={`/orders/${s.order}`}>Open order</NavLink>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => set({ order: "", subOrder: "" })}
                      >
                        <XIcon /> Close
                      </Button>
                    </div>
                  </div>
                  <OrderChecks
                    key={s.order}
                    orderId={s.order}
                    payoutFor={s.subOrder}
                    onPayout={(subOrder) => set({ subOrder })}
                  />
                  {isGuid(s.subOrder) && (
                    <>
                      <label className="flex items-center gap-2 text-sm">
                        <span className="text-muted-foreground">
                          Payout check as of (optional)
                        </span>
                        <Input
                          type="date"
                          className="h-9 w-44"
                          value={s.asOf}
                          onChange={(e) => set({ asOf: e.target.value })}
                          aria-label="Evaluate as of date"
                        />
                      </label>
                      <SettlementCheck
                        key={`${s.subOrder}-${s.asOf}`}
                        subOrderId={s.subOrder}
                        asOf={s.asOf}
                      />
                      <Rev01RefundCheck
                        orderId={s.order}
                        subOrderId={s.subOrder}
                      />
                    </>
                  )}
                </section>
              </SheetContent>
            )}
          </Dialog>
        </>
      )}
    </>
  );
}
