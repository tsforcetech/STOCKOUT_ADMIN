import { http } from "@/lib/api/client";
import type { AdminPaymentDashboardSummary, AdminPaymentDetailDto, AdminPaymentQueueQuery, AdminPaymentQueueResponse, ClearedPaymentReceiptDto } from "@/api/types/non-card-payments";

/** /api/v1/admin/payments (PAYMENT-METHODS-01). Read-only here: no evidence, receipt, cheque or refund actions. */
const base = "/api/v1/admin/payments";
const seg = encodeURIComponent;

export const nonCardPaymentsService = {
  summary: (signal?: AbortSignal) => http.get<AdminPaymentDashboardSummary>(`${base}/summary`, { signal }),
  list: (q: AdminPaymentQueueQuery, signal?: AbortSignal) =>
    http.get<AdminPaymentQueueResponse>(base, {
      signal,
      query: { page: q.page, pageSize: q.pageSize, paymentMethod: q.paymentMethod || undefined, obligationStatus: q.obligationStatus || undefined, paymentReference: q.paymentReference || undefined, onlyPartialOrExcess: q.onlyPartialOrExcess || undefined },
    }),
  detail: (obligationId: string, signal?: AbortSignal) => http.get<AdminPaymentDetailDto>(`${base}/${seg(obligationId)}`, { signal }),
  unmatched: (signal?: AbortSignal) => http.get<ClearedPaymentReceiptDto[]>(`${base}/unmatched-receipts`, { signal, query: { page: 1, pageSize: 50 } }),
};

export const nonCardPaymentKeys = {
  summary: ["non-card-payments", "summary"] as const,
  list: (q: AdminPaymentQueueQuery) => ["non-card-payments", "list", q] as const,
  detail: (id: string) => ["non-card-payments", "detail", id] as const,
};
