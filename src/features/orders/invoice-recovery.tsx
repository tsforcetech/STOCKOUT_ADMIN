import * as React from "react";
import { Link } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ReceiptIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Badge, type BadgeTone } from "@/components/ui/misc";
import { ConfirmDialog } from "@/components/ui/dialog";
import { isApiError } from "@/lib/api/errors";
import { humanize } from "@/lib/utils/format";
import type { InvoiceObligationDto } from "@/api/types/invoices";
import { adminInvoiceKeys, adminInvoicesService } from "@/services/invoices.service";
import { Notice, PanelTitle } from "@/features/listings/shared";

const RECOVER_MESSAGES: Record<string, string> = {
  FORBIDDEN: "Only a platform admin can recover invoices.",
  ORDER_NOT_FOUND: "This order wasn't found.",
  INVALID_ORDER_ID: "This order ID isn't valid.",
  PAYMENT_NOT_CAPTURED: "The payment isn't recorded as captured or cleared, so no invoice can be issued. Finance must confirm the payment first.",
};

const DOC_LABELS: Record<string, string> = {
  SELLER_MATERIALS_TAX_INVOICE: "Seller tax invoice (to buyer)",
  SELLER_MATERIALS_COMMERCIAL_INVOICE: "Seller commercial invoice (to buyer)",
  STOCKOUT_SERVICE_CHARGE_INVOICE: "Stockout service charge (to seller)",
  STOCKOUT_DELIVERY_TAX_INVOICE: "Stockout delivery invoice (to buyer)",
};

function tone(o: InvoiceObligationDto): BadgeTone {
  if (o.issuedDocumentId) return "success";
  if (o.blockerCode) return "danger";
  return "warning";
}

/**
 * R34 invoice recovery for one order. A manual, confirmed admin action — never run on page load. The server only checks
 * its own captured state, so Finance confirms the payment first. Repeating it is safe (same obligations, no duplicates).
 * Issued, pending and blocked documents are shown separately.
 */
export function InvoiceRecovery({ orderId, orderNumber, captured }: { orderId: string; orderNumber: string; captured: boolean }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [rows, setRows] = React.useState<InvoiceObligationDto[] | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminInvoicesService.recoverOrder(orderId);
      setRows(res ?? []);
      setConfirm(false);
      await qc.invalidateQueries({ queryKey: adminInvoiceKeys.all });
    } catch (e) {
      setError(isApiError(e) ? (e.code && RECOVER_MESSAGES[e.code]) || e.message : "Something went wrong.");
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  };

  const issued = rows?.filter((r) => r.issuedDocumentId) ?? [];
  const blocked = rows?.filter((r) => !r.issuedDocumentId && r.blockerCode) ?? [];
  const pending = rows?.filter((r) => !r.issuedDocumentId && !r.blockerCode) ?? [];

  return (
    <div className="space-y-3">
      <PanelTitle
        title="Invoices"
        description="Rebuild this order's invoices from its captured payment, for example when they weren't issued at the time."
        actions={
          <Button size="sm" variant="secondary" onClick={() => setConfirm(true)} disabled={busy}>
            <ReceiptIcon /> Recover invoices
          </Button>
        }
      />
      {!captured && !rows && <p className="text-xs text-muted-foreground">The payment isn&apos;t captured yet; recovery will be refused until it is.</p>}
      {error && <Notice tone="danger">{error}</Notice>}
      {rows && (
        rows.length === 0 ? (
          <Notice>No invoice obligations for this order.</Notice>
        ) : (
          <>
            <p className="text-sm">
              {issued.length} issued · {pending.length} waiting to be issued · {blocked.length} blocked
            </p>
            <ul className="divide-y divide-border rounded-lg border border-border text-sm" aria-label="Invoice obligations">
              {rows.map((r) => (
                <li key={r.obligationId} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <p className="font-medium">{DOC_LABELS[r.documentType] ?? humanize(r.documentType)}</p>
                    {r.blockerCode && <p className="text-xs text-danger-soft-foreground">{r.blockerReason || humanize(r.blockerCode)}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={tone(r)}>{r.issuedDocumentId ? "Issued" : r.blockerCode ? "Blocked" : humanize(r.eligibilityStatus || "Pending")}</Badge>
                    {r.issuedDocumentId && (
                      <Link to={`/invoices?orderId=${orderId}`} className="text-xs underline">
                        Open
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {pending.length > 0 && <p className="text-xs text-muted-foreground">Waiting documents are issued by the invoice worker shortly; refresh the Invoices page to see them.</p>}
          </>
        )
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={(o) => !busy && setConfirm(o)}
        title={`Recover invoices for ${orderNumber}?`}
        description="Only do this after Finance has confirmed the payment was really captured or cleared. The server checks its own records, not Stripe or the bank. Running it again is safe: nothing is issued twice."
        confirmLabel="Recover invoices"
        tone="primary"
        loading={busy}
        onConfirm={() => void run()}
      />
    </div>
  );
}
