import { http } from "@/lib/api/client";
import type {
  VoidPaymentReceiptRequest,
  VoidPaymentReceiptResponse,
  AdminPaymentDashboardSummary,
  AdminPaymentDetailDto,
  AdminPaymentQueueQuery,
  AdminPaymentQueueResponse,
  AllocateUnmatchedReceiptRequest,
  ClearedPaymentReceiptDto,
  ConfirmChequeClearanceRequest,
  ConfirmNonCardRefundRequest,
  PaymentEvidenceDto,
  ReconcileInventoryCommitmentRequest,
  ReconcileReservationLinkageRequest,
  RecordBankReceiptRequest,
  RecordChequeDepositRequest,
  RecordChequeReceiptRequest,
  RecordChequeReturnRequest,
  RecordUnmatchedReceiptRequest,
  VerifyPaymentEvidenceRequest,
} from "@/api/types/non-card-payments";

/**
 * /api/v1/admin/payments (PAYMENT-METHODS-01, AdminPaymentOperationsController). The POSTs record Finance's confirmed
 * facts (evidence review, bank credit, cheque steps, refund paid); none of them transfers money.
 */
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

  verifyEvidence: (obligationId: string, evidenceId: string, body: VerifyPaymentEvidenceRequest) =>
    http.post<PaymentEvidenceDto>(`${base}/${seg(obligationId)}/evidence/${seg(evidenceId)}/verify`, body),
  recordBankReceipt: (obligationId: string, body: RecordBankReceiptRequest) => http.post<AdminPaymentDetailDto>(`${base}/${seg(obligationId)}/bank-receipts`, body),
  recordUnmatchedReceipt: (body: RecordUnmatchedReceiptRequest) => http.post<ClearedPaymentReceiptDto>(`${base}/unmatched-receipts`, body),
  allocateUnmatchedReceipt: (receiptId: string, body: AllocateUnmatchedReceiptRequest) =>
    http.post<AdminPaymentDetailDto>(`${base}/unmatched-receipts/${seg(receiptId)}/allocate`, body),
  recordChequeReceipt: (obligationId: string, body: RecordChequeReceiptRequest) => http.post<AdminPaymentDetailDto>(`${base}/${seg(obligationId)}/cheque/receipt`, body),
  recordChequeDeposit: (obligationId: string, body: RecordChequeDepositRequest) => http.post<AdminPaymentDetailDto>(`${base}/${seg(obligationId)}/cheque/deposit`, body),
  confirmChequeClearance: (obligationId: string, body: ConfirmChequeClearanceRequest) =>
    http.post<AdminPaymentDetailDto>(`${base}/${seg(obligationId)}/cheque/clearance`, body),
  recordChequeReturn: (obligationId: string, body: RecordChequeReturnRequest) => http.post<AdminPaymentDetailDto>(`${base}/${seg(obligationId)}/cheque/return`, body),
  /** E4: void a wrongly recorded receipt (kept in history, never deleted); then re-record the correct one. */
  voidReceipt: (receiptId: string, body: VoidPaymentReceiptRequest) => http.post<VoidPaymentReceiptResponse>(`${base}/non-card/receipts/${seg(receiptId)}/void`, body),
  confirmRefund: (obligationId: string, body: ConfirmNonCardRefundRequest) => http.post<AdminPaymentDetailDto>(`${base}/${seg(obligationId)}/refunds/confirm`, body),
  /** FE19-11: retry locking the stock for a cleared bank transfer / cheque payment. Moves no money. */
  reconcileInventoryCommit: (obligationId: string, body: ReconcileInventoryCommitmentRequest) =>
    http.post<AdminPaymentDetailDto>(`${base}/${seg(obligationId)}/reconcile-inventory-commit`, body),
  /** FE19-11C: repair the payment-to-stock-hold link on older Rev02 orders, then lock the stock. Moves no money. */
  reconcileReservationLinkage: (obligationId: string, body: ReconcileReservationLinkageRequest) =>
    http.post<AdminPaymentDetailDto>(`${base}/${seg(obligationId)}/reconcile-reservation-linkage`, body),
};

export const nonCardPaymentKeys = {
  summary: ["non-card-payments", "summary"] as const,
  list: (q: AdminPaymentQueueQuery) => ["non-card-payments", "list", q] as const,
  detail: (id: string) => ["non-card-payments", "detail", id] as const,
  unmatched: ["non-card-payments", "unmatched"] as const,
  /** Prefix that covers summary, every list page, details and unmatched receipts. */
  all: ["non-card-payments"] as const,
};
