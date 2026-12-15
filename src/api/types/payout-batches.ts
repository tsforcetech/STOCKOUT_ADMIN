/**
 * Rev.01 seller bank payouts (BiddingDeal AdminFinancialSettlementController, backend 03c541b).
 * Domain.Payments.SellerPayoutBatchRecord and Rev01RefundAdjustmentResult; responses are not enveloped.
 */
export interface SellerPayoutBatchRecord {
  batchId: string;
  batchNumber: string;
  runDateUtc: string;
  scheduledDubaiRunAtUtc: string;
  /** PREPARED → APPROVED (separate checker) → SUBMITTED → PAID_OUT; FAILED on a failed transfer. */
  status: string;
  currency: string;
  totalGrossPayable: number;
  totalSetOffsApplied: number;
  totalNetPayable: number;
  itemCount: number;
  preparedByUserId: string | null;
  preparedByActor: string;
  preparedAtUtc: string;
  checkedByUserId: string | null;
  checkedAtUtc: string | null;
  bankBatchReference: string | null;
  confirmedByUserId: string | null;
  confirmedAtUtc: string | null;
  failureReason: string | null;
  notes: string | null;
}

export interface ConfirmPayoutBatchPaidRequest {
  bankBatchReference: string;
  paidAtUtc?: string | null;
}

export interface MarkPayoutFailedRequest {
  subOrderId: string | null;
  failureReason: string;
}

/** C1–C12 (Domain.Payments.Rev01RefundMatrixCase). The server also accepts the enum names. */
export type Rev01MatrixCase = "C1" | "C2" | "C3" | "C4" | "C5" | "C6" | "C7" | "C8" | "C9" | "C10" | "C11" | "C12";

export interface EvaluateRev01RefundRequest {
  matrixCase: Rev01MatrixCase;
  refundedMaterialAmount?: number | null;
  incurredDeliveryCost?: number | null;
  sellerAtFault: boolean;
  carrierAtFault: boolean;
}

export interface Rev01RefundAdjustmentResult {
  matrixCase: string | number;
  buyerMaterialRefund: number;
  buyerMaterialVatRefund: number;
  buyerDeliveryRefund: number;
  buyerDeliveryVatRefund: number;
  restockingFeeChargedToBuyer: number;
  buyerTotalRefund: number;
  sellerMaterialCreditAdjustment: number;
  sellerVatCreditAdjustment: number;
  serviceChargeCreditAdjustment: number;
  serviceChargeVatCreditAdjustment: number;
  preserveSellerPayout: boolean;
  restockingFeeCreditedToSeller?: number;
  sellerCarrierSetOffAmount?: number;
}
