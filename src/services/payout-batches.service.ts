import { http } from "@/lib/api/client";
import type {
  ConfirmPayoutBatchPaidRequest,
  EvaluateRev01RefundRequest,
  MarkPayoutFailedRequest,
  Rev01RefundAdjustmentResult,
  SellerPayoutBatchRecord,
} from "@/api/types/payout-batches";

/**
 * /api/v1/admin/financial/payout-batches (Rev.01). List and prepare need Platform Admin; approve, export, confirm-paid
 * and mark-failed need Finance/Risk or Owner approval authority, and the server blocks the preparer from approving.
 * Nothing here sends money: Finance transfers through the bank, then records the bank's reference here.
 */
const seg = encodeURIComponent;
const base = "/api/v1/admin/financial";

export const payoutBatchesService = {
  list: (status?: string, signal?: AbortSignal) => http.get<SellerPayoutBatchRecord[]>(`${base}/payout-batches`, { signal, query: { status: status || undefined } }),
  prepare: () => http.post<SellerPayoutBatchRecord>(`${base}/payout-batches/prepare`),
  approve: (batchId: string) => http.post<SellerPayoutBatchRecord>(`${base}/payout-batches/${seg(batchId)}/approve`),
  exportCsv: (batchId: string) => http.get<Blob>(`${base}/payout-batches/${seg(batchId)}/export-csv`, { responseType: "blob" }),
  confirmPaid: (batchId: string, body: ConfirmPayoutBatchPaidRequest) => http.post<SellerPayoutBatchRecord>(`${base}/payout-batches/${seg(batchId)}/confirm-paid`, body),
  markFailed: (batchId: string, body: MarkPayoutFailedRequest) => http.post<SellerPayoutBatchRecord>(`${base}/payout-batches/${seg(batchId)}/mark-failed`, body),
  /** Evaluation only: works out the C1–C12 refund split. It issues no refund and no credit note. */
  evaluateRev01Refund: (orderId: string, subOrderId: string, body: EvaluateRev01RefundRequest) =>
    http.post<Rev01RefundAdjustmentResult>(`${base}/orders/${seg(orderId)}/suborders/${seg(subOrderId)}/evaluate-rev01-refund`, body),
};

export const payoutBatchKeys = {
  all: ["payout-batches"] as const,
  list: (status: string) => ["payout-batches", "list", status] as const,
};
