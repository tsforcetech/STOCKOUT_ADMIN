import { http } from "@/lib/api/client";
import type { AdminInvoiceDashboardSummaryDto, AdminInvoiceListQuery, AdminInvoiceListResponseDto, InvoiceDetailDto, InvoiceObligationDto } from "@/api/types/invoices";

/** /api/v1/admin/invoices (AdminInvoicesController, INVOICE-01-FINAL). Credit-note issuance is not wired (owner approval). */
const BASE = "/api/v1/admin/invoices";
const seg = encodeURIComponent;
const opt = (v?: string) => (v && v.trim() ? v.trim() : undefined);

export const adminInvoiceKeys = {
  all: ["admin-invoices"] as const,
  list: (q: AdminInvoiceListQuery) => ["admin-invoices", "list", q] as const,
  summary: ["admin-invoices", "summary"] as const,
  detail: (id: string) => ["admin-invoices", "detail", id] as const,
};

export const adminInvoicesService = {
  list: (q: AdminInvoiceListQuery, signal?: AbortSignal) =>
    http.get<AdminInvoiceListResponseDto>(BASE, {
      signal,
      query: { invoiceNumber: opt(q.invoiceNumber), documentType: opt(q.documentType), documentStatus: opt(q.documentStatus), pdfStatus: opt(q.pdfStatus), reconciliationStatus: opt(q.reconciliationStatus), orderId: opt(q.orderId), page: q.page, pageSize: q.pageSize },
    }),
  summary: (signal?: AbortSignal) => http.get<AdminInvoiceDashboardSummaryDto>(`${BASE}/summary`, { signal }),
  detail: (id: string, signal?: AbortSignal) => http.get<InvoiceDetailDto>(`${BASE}/${seg(id)}`, { signal }),
  pdf: (id: string, inline: boolean) => http.get<Blob>(`${BASE}/${seg(id)}/pdf`, { query: { inline }, responseType: "blob" }),
  /** Regenerates the PDF; never reissues the invoice number. */
  retryPdf: (id: string) => http.post<InvoiceDetailDto>(`${BASE}/${seg(id)}/retry-pdf`),
  /** Re-sends the "invoice ready" email (409 NOTIFICATION_ALREADY_SENT when it was delivered). */
  retryNotification: (id: string) => http.post<InvoiceDetailDto>(`${BASE}/${seg(id)}/retry-notification`),
  /**
   * R34: rebuilds the order's invoice obligations from its captured payment (platform admin only; no body). Safe to
   * repeat: the same obligations come back and nothing is issued twice. Not a Stripe/bank check.
   */
  recoverOrder: (orderId: string) => http.post<InvoiceObligationDto[]>(`${BASE}/orders/${seg(orderId)}/recover`),
};
