import { isVatEnabled, showVat } from "@/lib/tax";
import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowClockwiseIcon, DownloadSimpleIcon, EnvelopeSimpleIcon, EyeIcon, ReceiptIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Notice } from "@/features/listings/shared";
import { PageHeader, DetailList } from "@/components/common/page-header";
import { SectionCard, Toolbar, RefreshButton } from "@/components/common/section-card";
import { StatCards } from "@/components/common/stat-cards";
import { EntityCell } from "@/components/common/entity-cell";
import { DataTable } from "@/components/tables/data-table";
import { SearchInput } from "@/components/tables/table-toolbar";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/input";
import { Badge, type BadgeTone } from "@/components/ui/misc";
import { ErrorState, TableSkeleton } from "@/components/feedback/states";
import { useUrlState } from "@/hooks/use-url-state";
import { getErrorMessage, isApiError } from "@/lib/api/errors";
import { formatMoney, formatNumber, humanize } from "@/lib/utils/format";
import type { AdminInvoiceListQuery, InvoiceSummaryDto } from "@/api/types/invoices";
import { adminInvoiceKeys, adminInvoicesService } from "@/services/invoices.service";
import { formatUtcDateTime } from "@/features/team/utc";

/**
 * Invoices (INVOICE-01-FINAL). StockOut is a disclosed agent: sellers invoice their materials, StockOut invoices
 * delivery (to buyers) and its service charge (to sellers). The summary keeps seller VAT apart from StockOut's own VAT.
 * Issuing credit notes is not offered here: it creates legal tax documents and needs the owner's approval.
 */

export const DOC_TYPES: Array<[string, string]> = [
  ["SELLER_MATERIALS_TAX_INVOICE", "Seller tax invoice"],
  ["SELLER_MATERIALS_COMMERCIAL_INVOICE", isVatEnabled() ? "Seller commercial invoice (no VAT)" : "Seller commercial invoice"],
  ["STOCKOUT_DELIVERY_TAX_INVOICE", "StockOut delivery invoice"],
  ["STOCKOUT_SERVICE_CHARGE_INVOICE", "StockOut service charge invoice"],
  ["MATERIALS_CREDIT_NOTE", "Materials credit note"],
  ["DELIVERY_CREDIT_NOTE", "Delivery credit note"],
  ["SERVICE_CHARGE_CREDIT_NOTE", "Service charge credit note"],
  // Rev.01 (StockOut buys from the seller and resells): buyer PO, StockOut's tax invoice to the buyer, seller payout statement.
  ["PURCHASE_ORDER", "Buyer purchase order"],
  ["STOCKOUT_BUYER_TAX_INVOICE", "StockOut tax invoice (to buyer)"],
  ["PAYOUT_STATEMENT", "Seller payout statement"],
];
const DOC_LABEL = Object.fromEntries(DOC_TYPES);
const STATUSES = ["ISSUED", "PARTIALLY_CREDITED", "FULLY_CREDITED", "UNDER_RECONCILIATION", "DRAFT"];
const TONE: Record<string, BadgeTone> = { ISSUED: "success", AVAILABLE: "success", SENT: "success", RECONCILED: "success", FAILED: "danger", EXCEPTION: "danger", RECONCILIATION_REQUIRED: "danger", PARTIALLY_CREDITED: "warning", FULLY_CREDITED: "neutral", UNDER_RECONCILIATION: "warning" };
const tone = (s: string) => TONE[s] ?? "neutral";

const MESSAGES: Record<string, string> = {
  NOTIFICATION_ALREADY_SENT: "The invoice email was already delivered.",
  PDF_NOT_AVAILABLE: "The PDF isn't ready yet.",
  MISSING_ISSUER_CONFIG: "StockOut's tax details (TRN) aren't configured on the server.",
};
const message = (e: unknown) => (isApiError(e) && e.code && MESSAGES[e.code]) || getErrorMessage(e);

async function openPdf(id: string, number: string, mode: "view" | "download") {
  const blob = await adminInvoicesService.pdf(id, mode === "view");
  const url = URL.createObjectURL(blob);
  if (mode === "view") window.open(url, "_blank", "noopener");
  else {
    const a = document.createElement("a");
    a.href = url;
    a.download = `${number}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function Summary({ type, status, pick }: { type: string; status: string; pick: (patch: { documentType?: string; documentStatus?: string }) => void }) {
  const card = (documentType: string) => ({ onClick: () => pick({ documentType, documentStatus: "" }), active: type === documentType });
  const q = useQuery({ queryKey: adminInvoiceKeys.summary, queryFn: ({ signal }) => adminInvoicesService.summary(signal) });
  const s = q.data;
  const aed = (v: number | undefined) => (v == null ? "—" : formatMoney(v, "AED"));
  const n = (v: number | undefined) => (v == null ? "—" : formatNumber(v));
  const blocked = (s?.blockedMissingIssuerIdentity ?? 0) + (s?.blockedMissingRecipientData ?? 0);
  const nothingYet =
    !!s &&
    [s.materialTaxInvoicesIssued, s.commercialInvoicesIssued, s.serviceChargeInvoicesIssued, s.deliveryInvoicesIssued, s.creditNotesIssued, s.pendingObligations].every((v) => !v);
  return (
    <div className="space-y-3">
      {nothingYet && (
        <Notice tone="warning" title="No invoices have been created yet">
          The server only starts an invoice once an order&apos;s payment is captured (card charged, or bank transfer / cheque cleared). No order has reached
          that point yet, so there is nothing here. Issuing also needs StockOut&apos;s TRN and the approved tax-point rules in the server settings.
        </Notice>
      )}
      <StatCards
        items={[
          { ...card("SELLER_MATERIALS_TAX_INVOICE"), label: "Seller materials (net)", value: aed(s?.sellerMaterialNetTotal), hint: `Seller VAT ${aed(s?.sellerMaterialVatTotal)}`, loading: q.isLoading, icon: <ReceiptIcon /> },
          { ...card("STOCKOUT_DELIVERY_TAX_INVOICE"), label: "StockOut delivery revenue", value: aed(s?.stockoutDeliveryRevenueTotal), hint: `VAT ${aed(s?.stockoutDeliveryVatTotal)}`, loading: q.isLoading, icon: <ReceiptIcon /> },
          { ...card("STOCKOUT_SERVICE_CHARGE_INVOICE"), label: "StockOut service charges", value: aed(s?.stockoutServiceRevenueTotal), hint: `VAT ${aed(s?.stockoutServiceVatTotal)}`, loading: q.isLoading, icon: <ReceiptIcon /> },
          {
            onClick: () => pick({ documentType: "", documentStatus: "UNDER_RECONCILIATION" }),
            active: status === "UNDER_RECONCILIATION",
            label: "Needs attention",
            value: n(blocked + (s?.pdfGenerationPendingOrFailed ?? 0) + (s?.reconciliationExceptions ?? 0)),
            hint: `${n(s?.pendingObligations)} waiting to be issued`,
            hintTone: blocked ? "danger" : "muted",
            loading: q.isLoading,
            icon: <WarningCircleIcon />,
          },
        ]}
      />
      {s && (
        <p className="text-xs text-muted-foreground">
          Issued:{" "}
          {(
            [
              [s.materialTaxInvoicesIssued, "seller tax", "SELLER_MATERIALS_TAX_INVOICE"],
              [s.commercialInvoicesIssued, "seller commercial", "SELLER_MATERIALS_COMMERCIAL_INVOICE"],
              [s.deliveryInvoicesIssued, "delivery", "STOCKOUT_DELIVERY_TAX_INVOICE"],
              [s.serviceChargeInvoicesIssued, "service charge", "STOCKOUT_SERVICE_CHARGE_INVOICE"],
              [s.creditNotesIssued, "credit notes", "MATERIALS_CREDIT_NOTE"],
            ] as const
          ).map(([count, label, documentType], i) => (
            <React.Fragment key={documentType}>
              {i > 0 && " · "}
              <button type="button" className="underline-offset-2 hover:text-foreground hover:underline" onClick={() => pick({ documentType, documentStatus: "" })}>
                {n(count)} {label}
              </button>
            </React.Fragment>
          ))}
          {blocked > 0 && <span className="text-danger"> · {n(s.blockedMissingIssuerIdentity)} blocked by missing StockOut tax details, {n(s.blockedMissingRecipientData)} by missing buyer/seller details</span>}
        </p>
      )}
    </div>
  );
}

function InvoiceDetail({ id, onOpenChange }: { id: string | null; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: adminInvoiceKeys.detail(id ?? ""), queryFn: ({ signal }) => adminInvoicesService.detail(id!, signal), enabled: !!id });
  const [busy, setBusy] = React.useState<string | null>(null);
  const d = q.data;
  const vatCol = !!d && (showVat(d.totalVat) || d.lines.some((l) => showVat(l.vatAmount)));
  const run = async (kind: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(kind);
    try {
      await fn();
      if (ok) toast.success(ok);
      void qc.invalidateQueries({ queryKey: adminInvoiceKeys.all });
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(null);
    }
  };
  const cur = d?.currency ?? "AED";
  return (
    <Dialog open={!!id} onOpenChange={onOpenChange}>
      <DialogContent size="xl" title={d ? `${DOC_LABEL[d.documentType] ?? humanize(d.documentType)} ${d.invoiceNumber}` : "Invoice"} description={d ? `Order ${d.orderNumber}${d.subOrderNumber ? ` · ${d.subOrderNumber}` : ""}` : undefined}>
        {q.isLoading ? (
          <TableSkeleton rows={4} columns={3} />
        ) : q.error || !d ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge tone={tone(d.documentStatus)}>{humanize(d.documentStatus)}</Badge>
              <Badge tone={tone(d.pdfStatus)}>PDF {humanize(d.pdfStatus).toLowerCase()}</Badge>
              <Badge tone={tone(d.notificationStatus)}>Email {humanize(d.notificationStatus).toLowerCase()}</Badge>
              <Badge tone={tone(d.reconciliationStatus)}>{humanize(d.reconciliationStatus)}</Badge>
              <span className="ml-auto flex flex-wrap gap-1">
                {d.pdfStatus === "AVAILABLE" && (
                  <>
                    <Button size="sm" variant="ghost" loading={busy === "view"} onClick={() => void run("view", () => openPdf(d.invoiceId, d.invoiceNumber, "view"), "")}>
                      <EyeIcon /> View PDF
                    </Button>
                    <Button size="sm" variant="secondary" loading={busy === "dl"} onClick={() => void run("dl", () => openPdf(d.invoiceId, d.invoiceNumber, "download"), "")}>
                      <DownloadSimpleIcon /> Download
                    </Button>
                  </>
                )}
                {d.pdfStatus !== "AVAILABLE" && (
                  <Button size="sm" variant="secondary" loading={busy === "pdf"} onClick={() => void run("pdf", () => adminInvoicesService.retryPdf(d.invoiceId), "PDF is being regenerated.")}>
                    <ArrowClockwiseIcon /> Regenerate PDF
                  </Button>
                )}
                {["FAILED", "RECONCILIATION_REQUIRED"].includes(d.notificationStatus) && (
                  <Button size="sm" variant="secondary" loading={busy === "mail"} onClick={() => void run("mail", () => adminInvoicesService.retryNotification(d.invoiceId), "Invoice email queued again.")}>
                    <EnvelopeSimpleIcon /> Resend email
                  </Button>
                )}
              </span>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">Issued by</p>
                <p className="font-medium">{d.issuerLegalName}</p>
                <p className="text-xs text-muted-foreground">{[d.issuerTrn ? `TRN ${d.issuerTrn}` : humanize(d.issuerVatStatus), d.issuerTradeLicenceRef, d.issuerAddress].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">Issued to</p>
                <p className="font-medium">{d.recipientLegalName}</p>
                <p className="text-xs text-muted-foreground">{[d.recipientTrn ? `TRN ${d.recipientTrn}` : humanize(d.recipientVatStatus), d.recipientBillingAddress].filter(Boolean).join(" · ")}</p>
              </div>
            </div>
            {d.agencyStatement && <p className="rounded-md bg-surface-muted p-2 text-xs text-body">{d.agencyStatement}</p>}
            {d.originalInvoiceNumber && (
              <p className="text-xs text-muted-foreground">
                Credit note for {d.originalInvoiceNumber}
                {d.adjustmentReason ? ` · ${d.adjustmentReason}` : ""}
              </p>
            )}
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Invoice lines</caption>
                <thead className="bg-surface-muted text-muted-foreground">
                  <tr>
                    <th className="px-2 py-1.5 font-medium">#</th>
                    <th className="px-2 py-1.5 font-medium">Description</th>
                    <th className="px-2 py-1.5 text-right font-medium">Qty</th>
                    <th className="px-2 py-1.5 text-right font-medium">Net</th>
                    {vatCol && <th className="px-2 py-1.5 text-right font-medium">VAT</th>}
                    <th className="px-2 py-1.5 text-right font-medium">Gross</th>
                    <th className="px-2 py-1.5 text-right font-medium">Credited</th>
                  </tr>
                </thead>
                <tbody>
                  {d.lines.map((l) => (
                    <tr key={l.invoiceLineId} className="border-t border-border">
                      <td className="px-2 py-1.5">{l.lineNumber}</td>
                      <td className="px-2 py-1.5">{l.description}</td>
                      <td className="px-2 py-1.5 text-right">
                        {formatNumber(l.quantity)} {l.unitOfMeasure}
                      </td>
                      <td className="px-2 py-1.5 text-right">{formatMoney(l.netAmount, cur)}</td>
                      {vatCol && (
                        <td className="px-2 py-1.5 text-right">
                          {formatMoney(l.vatAmount, cur)} ({formatNumber(l.vatRatePercent)}%)
                        </td>
                      )}
                      <td className="px-2 py-1.5 text-right">{formatMoney(l.grossAmount, cur)}</td>
                      <td className="px-2 py-1.5 text-right">{l.creditedGrossAmount ? formatMoney(l.creditedGrossAmount, cur) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <DetailList
              columns={3}
              items={[
                { label: "Net", value: formatMoney(d.netSubtotal, cur) },
                ...(vatCol ? [{ label: "VAT", value: formatMoney(d.totalVat, cur) }] : []),
                { label: "Total", value: <span className="font-bold">{formatMoney(d.grossTotal, cur)}</span> },
                { label: "Credited", value: formatMoney(d.creditedGrossTotal, cur) },
                { label: "Remaining", value: formatMoney(d.remainingGrossBalance, cur) },
                { label: "E-invoicing", value: humanize(d.eInvoicingStatus) },
                { label: "Issue date", value: formatUtcDateTime(d.issueDateUtc) },
                { label: "Date of supply", value: formatUtcDateTime(d.dateOfSupplyUtc) },
                { label: "Snapshot", value: <span className="font-mono text-[11px]">{d.snapshotSha256.slice(0, 16)}…</span> },
              ]}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function InvoicesPage() {
  const [state, setState] = useUrlState({ page: 1, pageSize: 20, invoiceNumber: "", documentType: "", documentStatus: "", orderId: "", open: "" });
  // ?open=<invoiceId> (from a notification) opens that invoice.
  const [openId, setOpenId] = React.useState<string | null>(() => (state.open ? String(state.open) : null));
  const query = React.useMemo<AdminInvoiceListQuery>(
    () => ({ page: state.page, pageSize: state.pageSize, invoiceNumber: state.invoiceNumber, documentType: state.documentType, documentStatus: state.documentStatus, orderId: state.orderId }),
    [state.page, state.pageSize, state.invoiceNumber, state.documentType, state.documentStatus, state.orderId],
  );
  const q = useQuery({ queryKey: adminInvoiceKeys.list(query), queryFn: ({ signal }) => adminInvoicesService.list(query, signal), placeholderData: keepPreviousData });
  const columns = React.useMemo<ColumnDef<InvoiceSummaryDto, unknown>[]>(
    () => [
      { id: "number", header: "Invoice", cell: ({ row }) => <EntityCell icon={<ReceiptIcon />} title={<span className="font-mono">{row.original.invoiceNumber}</span>} subtitle={DOC_LABEL[row.original.documentType] ?? humanize(row.original.documentType)} /> },
      { id: "order", header: "Order", cell: ({ row }) => row.original.subOrderNumber ?? row.original.orderNumber },
      { id: "issuer", header: "Issuer → recipient", cell: ({ row }) => <span className="text-xs">{row.original.issuerLegalName} → {row.original.recipientLegalName}</span> },
      { id: "total", header: "Total", cell: ({ row }) => formatMoney(row.original.grossTotal, row.original.currency) },
      { id: "status", header: "Status", cell: ({ row }) => <Badge tone={tone(row.original.documentStatus)}>{humanize(row.original.documentStatus)}</Badge> },
      { id: "pdf", header: "PDF / email", cell: ({ row }) => <span className="text-xs">{humanize(row.original.pdfStatus)} · {humanize(row.original.notificationStatus)}</span> },
      { id: "issued", header: "Issued", cell: ({ row }) => formatUtcDateTime(row.original.issueDateUtc) },
    ],
    [],
  );
  const filtered = !!(query.invoiceNumber || query.documentType || query.documentStatus || query.orderId);
  return (
    <>
      <PageHeader eyebrow="StockOut administration" title="Invoices" description="Seller invoices, StockOut delivery and service charge invoices, and credit notes. Seller VAT and StockOut VAT are kept apart." />
      <div className="space-y-4">
        <Summary type={state.documentType} status={state.documentStatus} pick={(patch) => setState(patch, { resetPage: true })} />
        <SectionCard>
          <Toolbar
            left={<SearchInput value={state.invoiceNumber} onChange={(invoiceNumber) => setState({ invoiceNumber }, { resetPage: true })} placeholder="Invoice number…" />}
            right={
              <>
                <NativeSelect className="h-[38px] w-56" aria-label="Document type" value={state.documentType} onChange={(e) => setState({ documentType: e.target.value }, { resetPage: true })}>
                  <option value="">All documents</option>
                  {DOC_TYPES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </NativeSelect>
                <NativeSelect className="h-[38px] w-44" aria-label="Status" value={state.documentStatus} onChange={(e) => setState({ documentStatus: e.target.value }, { resetPage: true })}>
                  <option value="">Any status</option>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {humanize(s)}
                    </option>
                  ))}
                </NativeSelect>
                <RefreshButton onClick={() => void q.refetch()} spinning={q.isFetching} />
              </>
            }
          />
          <DataTable
            caption="Invoices"
            columns={columns}
            data={q.data?.items}
            getRowId={(r) => r.invoiceId}
            isLoading={q.isLoading}
            isFetching={q.isFetching && !q.isLoading}
            error={q.error}
            onRetry={() => void q.refetch()}
            onRowClick={(r) => setOpenId(r.invoiceId)}
            pagination={{
              page: q.data?.page ?? state.page,
              pageSize: q.data?.pageSize ?? state.pageSize,
              totalCount: q.data?.totalCount ?? 0,
              onPageChange: (page) => setState({ page }),
              onPageSizeChange: (pageSize) => setState({ pageSize, page: 1 }),
            }}
            emptyTitle={filtered ? "No invoices match these filters" : "No invoices yet"}
            emptyDescription={filtered ? undefined : "Invoices are issued automatically once orders are paid and confirmed."}
          />
          <p className="mt-3 text-xs text-muted-foreground">Credit notes are issued from approved cancellations, claims or refunds. Issuing them by hand isn&apos;t available in the console yet.</p>
        </SectionCard>
      </div>
      <InvoiceDetail id={openId} onOpenChange={(o) => !o && setOpenId(null)} />
    </>
  );
}
