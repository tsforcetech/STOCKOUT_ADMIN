import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BankIcon, DownloadSimpleIcon, PlusIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Badge, type BadgeTone } from "@/components/ui/misc";
import { FormField } from "@/components/forms/form-field";
import { RefreshButton, SectionCard, Toolbar } from "@/components/common/section-card";
import { DataTable } from "@/components/tables/data-table";
import { useAuth } from "@/lib/auth/auth-context";
import { getErrorMessage, isApiError } from "@/lib/api/errors";
import { formatMoney } from "@/lib/utils/format";
import { Notice, fmtUtc } from "@/features/listings/shared";
import type { SellerPayoutBatchRecord } from "@/api/types/payout-batches";
import { payoutBatchKeys, payoutBatchesService } from "@/services/payout-batches.service";

/**
 * Rev.01 seller bank payouts (maker-checker). A daily job (06:00 Asia/Dubai) or an admin prepares a batch of payouts
 * that are due; a different Finance/Owner user approves it, exports the bank file, makes the transfer in the bank, then
 * records the bank's reference here. None of these buttons moves money; every rule is checked by the server.
 */

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  PREPARED: { label: "Waiting for checker", tone: "warning" },
  APPROVED: { label: "Approved — pay in bank", tone: "info" },
  SUBMITTED: { label: "Sent to bank", tone: "info" },
  PAID_OUT: { label: "Paid", tone: "success" },
  FAILED: { label: "Failed", tone: "danger" },
};
export const batchStatus = (s: string) => STATUS[s?.toUpperCase()] ?? { label: s || "Unknown", tone: "neutral" as BadgeTone };

const MESSAGES: Record<string, string> = {
  FINANCE_AUTHORIZATION_REQUIRED: "Only a Finance/Risk or Owner approver can do this.",
  FORBIDDEN: "Your role can't manage payouts.",
  MAKER_CHECKER_VIOLATION: "The person who prepared a batch can't approve it. Ask another approver.",
  SAME_MAKER_CHECKER: "The person who prepared a batch can't approve it. Ask another approver.",
  INVALID_REQUEST: "Fill in the required fields.",
};
const message = (e: unknown) => (isApiError(e) && e.code && MESSAGES[e.code]) || getErrorMessage(e);

const isOpenForBank = (s: string) => ["APPROVED", "SUBMITTED"].includes(s?.toUpperCase());

function useReload() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: payoutBatchKeys.all });
}

/** One confirm dialog per action: busy state, server message, and a reload after success. */
function ActionDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  tone = "primary",
  canSubmit = true,
  run,
  children,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  tone?: "primary" | "danger";
  canSubmit?: boolean;
  run: () => Promise<unknown>;
  children?: React.ReactNode;
}) {
  const reload = useReload();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!open) setError(null);
  }, [open]);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      tone={tone}
      loading={busy}
      onConfirm={async () => {
        if (!canSubmit) {
          setError("Fill in the required fields.");
          return;
        }
        setBusy(true);
        setError(null);
        try {
          await run();
          onOpenChange(false);
          reload();
        } catch (e) {
          setError(message(e));
          if (isApiError(e) && e.status === 409) reload();
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="space-y-3">
        {children}
        {error && (
          <p role="alert" className="rounded-md bg-danger-soft p-2 text-sm text-danger-soft-foreground">
            {error}
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
}

async function downloadCsv(b: SellerPayoutBatchRecord) {
  const blob = await payoutBatchesService.exportCsv(b.batchId);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `payout-batch-${b.batchNumber || b.batchId}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function BatchActions({ b }: { b: SellerPayoutBatchRecord }) {
  const { user } = useAuth();
  const [dialog, setDialog] = React.useState<"approve" | "paid" | "failed" | null>(null);
  const [ref, setRef] = React.useState("");
  const [paidAt, setPaidAt] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [subOrderId, setSubOrderId] = React.useState("");
  const [csvBusy, setCsvBusy] = React.useState(false);
  const [csvError, setCsvError] = React.useState<string | null>(null);
  const status = b.status?.toUpperCase();
  const iPrepared = !!user?.userId && !!b.preparedByUserId && user.userId === b.preparedByUserId;
  const open = (d: typeof dialog) => {
    setRef("");
    setPaidAt("");
    setReason("");
    setSubOrderId("");
    setDialog(d);
  };
  const net = formatMoney(b.totalNetPayable, b.currency);
  const subOk = !subOrderId.trim() || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(subOrderId.trim());

  return (
    <div className="flex flex-wrap justify-end gap-2">
      {status === "PREPARED" &&
        (iPrepared ? (
          <span className="text-xs text-muted-foreground">You prepared this; another approver must check it.</span>
        ) : (
          <Button size="sm" onClick={() => open("approve")}>
            Approve
          </Button>
        ))}
      {status !== "PREPARED" && (
        <Button
          size="sm"
          variant="secondary"
          loading={csvBusy}
          onClick={async () => {
            setCsvBusy(true);
            setCsvError(null);
            try {
              await downloadCsv(b);
            } catch (e) {
              setCsvError(message(e));
            } finally {
              setCsvBusy(false);
            }
          }}
        >
          <DownloadSimpleIcon /> Bank file
        </Button>
      )}
      {isOpenForBank(status) && (
        <>
          <Button size="sm" onClick={() => open("paid")}>
            Record bank payment
          </Button>
          <Button size="sm" variant="danger-ghost" onClick={() => open("failed")}>
            Mark failed
          </Button>
        </>
      )}
      {csvError && <p className="w-full text-right text-xs text-danger">{csvError}</p>}

      <ActionDialog
        open={dialog === "approve"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Approve batch ${b.batchNumber}?`}
        description={`${b.itemCount} payout${b.itemCount === 1 ? "" : "s"}, ${net} net. Approving lets Finance export the bank file. It doesn't send money.`}
        confirmLabel="Approve batch"
        run={() => payoutBatchesService.approve(b.batchId)}
      />
      <ActionDialog
        open={dialog === "paid"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Record bank payment for ${b.batchNumber}`}
        description={`Only after the bank has confirmed the transfer of ${net}. Sellers' payout statements and service charge invoices follow from this.`}
        confirmLabel="Record payment"
        canSubmit={!!ref.trim()}
        run={() => payoutBatchesService.confirmPaid(b.batchId, { bankBatchReference: ref.trim(), paidAtUtc: paidAt ? new Date(paidAt).toISOString() : null })}
      >
        <FormField label="Bank batch reference" htmlFor={`ref-${b.batchId}`} required>
          <Input id={`ref-${b.batchId}`} value={ref} maxLength={100} onChange={(e) => setRef(e.target.value)} />
        </FormField>
        <FormField label="Paid at (optional)" htmlFor={`at-${b.batchId}`} hint="Leave empty to use now.">
          <Input id={`at-${b.batchId}`} type="datetime-local" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
        </FormField>
      </ActionDialog>
      <ActionDialog
        open={dialog === "failed"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Mark ${b.batchNumber} as failed`}
        description="Use this when the bank rejected the transfer. Failed payouts go back for preparation after the cause (for example the IBAN) is fixed."
        confirmLabel="Mark failed"
        tone="danger"
        canSubmit={!!reason.trim() && subOk}
        run={() => payoutBatchesService.markFailed(b.batchId, { subOrderId: subOrderId.trim() || null, failureReason: reason.trim() })}
      >
        <FormField label="Reason" htmlFor={`why-${b.batchId}`} required>
          <Textarea id={`why-${b.batchId}`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        </FormField>
        <FormField label="Only one sub-order failed? Its ID (optional)" htmlFor={`sub-${b.batchId}`} error={subOk ? undefined : "Enter a valid sub-order ID or leave it empty."}>
          <Input id={`sub-${b.batchId}`} value={subOrderId} onChange={(e) => setSubOrderId(e.target.value)} placeholder="Whole batch when empty" />
        </FormField>
      </ActionDialog>
    </div>
  );
}

export function PayoutBatches() {
  const [status, setStatus] = React.useState("");
  const [prepareOpen, setPrepareOpen] = React.useState(false);
  const q = useQuery({
    queryKey: payoutBatchKeys.list(status),
    queryFn: ({ signal }) => payoutBatchesService.list(status, signal),
    retry: false,
  });
  const rows = Array.isArray(q.data) ? q.data : [];
  const denied = isApiError(q.error) && (q.error.status === 403 || q.error.code === "FINANCE_AUTHORIZATION_REQUIRED");

  const columns = React.useMemo<ColumnDef<SellerPayoutBatchRecord>[]>(
    () => [
      {
        header: "Batch",
        accessorKey: "batchNumber",
        cell: ({ row: { original: b } }) => (
          <div>
            <p className="font-medium text-foreground">{b.batchNumber}</p>
            <p className="text-[11px] text-muted-foreground">Prepared {fmtUtc(b.preparedAtUtc)}</p>
          </div>
        ),
      },
      {
        header: "Status",
        id: "status",
        cell: ({ row: { original: b } }) => {
          const s = batchStatus(b.status);
          return (
            <div>
              <Badge tone={s.tone}>{s.label}</Badge>
              {b.failureReason && <p className="mt-1 max-w-56 text-[11px] text-danger">{b.failureReason}</p>}
            </div>
          );
        },
      },
      { header: "Payouts", accessorKey: "itemCount", cell: ({ row }) => <span className="tabular-nums">{row.original.itemCount}</span> },
      {
        header: "Net to sellers",
        id: "net",
        cell: ({ row: { original: b } }) => (
          <div className="tabular-nums">
            <p className="font-medium text-foreground">{formatMoney(b.totalNetPayable, b.currency)}</p>
            <p className="text-[11px] text-muted-foreground">
              Gross {formatMoney(b.totalGrossPayable, b.currency)}
              {b.totalSetOffsApplied ? ` · set-offs ${formatMoney(b.totalSetOffsApplied, b.currency)}` : ""}
            </p>
          </div>
        ),
      },
      {
        header: "Bank",
        id: "bank",
        cell: ({ row: { original: b } }) =>
          b.bankBatchReference ? (
            <div className="text-xs">
              <p className="font-mono text-foreground">{b.bankBatchReference}</p>
              {b.confirmedAtUtc && <p className="text-muted-foreground">Paid {fmtUtc(b.confirmedAtUtc)}</p>}
            </div>
          ) : b.checkedAtUtc ? (
            <span className="text-xs text-muted-foreground">Approved {fmtUtc(b.checkedAtUtc)}</span>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          ),
      },
      { id: "actions", header: "", cell: ({ row }) => <BatchActions b={row.original} /> },
    ],
    [],
  );

  return (
    <SectionCard>
      <div className="mb-4 flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-muted">
          <BankIcon className="size-5 text-foreground" aria-hidden />
        </span>
        <div className="min-w-0 text-sm">
          <h2 className="font-heading text-lg font-bold text-foreground">Seller bank payouts</h2>
          <p className="text-muted-foreground">
            Batches are prepared every day at 06:00 Dubai time from payouts that are due. A second approver checks each batch, Finance pays it in the bank, then records the bank&apos;s reference here.
          </p>
        </div>
      </div>
      <Toolbar
        left={
          <NativeSelect aria-label="Batch status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-52">
            <option value="">All batches</option>
            <option value="PREPARED">Waiting for checker</option>
            <option value="APPROVED">Approved</option>
            <option value="SUBMITTED">Sent to bank</option>
            <option value="PAID_OUT">Paid</option>
            <option value="FAILED">Failed</option>
          </NativeSelect>
        }
        right={
          <>
            <RefreshButton onClick={() => void q.refetch()} spinning={q.isFetching} />
            <Button size="sm" variant="secondary" onClick={() => setPrepareOpen(true)}>
              <PlusIcon /> Prepare batch now
            </Button>
          </>
        }
      />
      {denied ? (
        <Notice tone="warning">Your role can&apos;t see seller payouts.</Notice>
      ) : (
        <DataTable caption="Seller payout batches" columns={columns} data={rows} getRowId={(b) => b.batchId} isLoading={q.isLoading} isFetching={q.isFetching} error={q.error} onRetry={() => void q.refetch()} emptyTitle="No payout batches yet" emptyDescription="The first batch appears after a seller payout falls due." />
      )}
      <ActionDialog
        open={prepareOpen}
        onOpenChange={setPrepareOpen}
        title="Prepare a payout batch now?"
        description="Collects every seller payout that is due and not on hold into a new batch, the same as the daily 06:00 run. It doesn't send money; another approver still has to check it."
        confirmLabel="Prepare batch"
        run={() => payoutBatchesService.prepare()}
      />
    </SectionCard>
  );
}
