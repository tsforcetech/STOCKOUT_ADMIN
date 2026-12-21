/**
 * Admin financial evaluations (BiddingDeal, /api/v1/admin/financial). Read-only checks: nothing captures, refunds
 * or transfers money. Platform Admin only. No envelope; errors are ProblemDetails with `code`.
 * Mirrors Contracts/Payments/FinancialSettlementDtos.cs (main 2373993).
 */
import type { Guid } from "./catalog-moderation";

export interface SubOrderCommissionDto {
  subOrderId: Guid;
  sellerOrganizationId: Guid;
  subOrderNumber: string;
  materialSubtotal: number;
  applicableMaterialVat: number;
  subOrderTotal: number;
  sellerFundedDiscount: number;
  netMaterialValueBase: number;
  platformServiceCharge: number;
  commissionVatAmount: number;
  totalPlatformDeduction: number;
  netSellerPayoutAllocation: number;
}

export interface OrderCommissionBreakdownDto {
  orderId: Guid;
  orderNumber: string;
  currency: string;
  aggregateMaterialAmount: number;
  aggregateMaterialVat: number;
  aggregateDeliveryAmount: number;
  aggregateDeliveryVat: number;
  totalBuyerPayable: number;
  totalPlatformServiceCharge: number;
  totalCommissionVat: number;
  totalPlatformRetainedRevenue: number;
  totalSellerPayoutAllocation: number;
  subOrders: SubOrderCommissionDto[];
  roundingResidual: number;
}

export interface PaymentCaptureEvaluationDto extends FinancialExecutionCapabilityFields {
  orderId: Guid;
  orderNumber: string;
  currentPaymentStatus: string;
  canCapture: boolean;
  requiresReconciliation: boolean;
  code: string;
  description: string;
  /** Legacy: kept for compatibility, not a global switch (handoff 5 Dec §12). */
  isProviderExecutionGated: boolean;
  evaluatedAtUtc: string;
}

export interface PaymentRefundEvaluationDto extends FinancialExecutionCapabilityFields {
  orderId: Guid;
  orderNumber: string;
  canRefund: boolean;
  isPreCaptureCancellation: boolean;
  code: string;
  description: string;
  eligibleRefundAmount: number;
  commissionReversalAmount: number;
  commissionVatReversalAmount: number;
  isProviderExecutionGated: boolean;
  evaluatedAtUtc: string;
}

export interface EvaluateRefundRequest {
  orderId: Guid;
  /** Must be > 0 (400 INVALID_REFUND_REQUEST). */
  requestedRefundAmount: number;
  reason: string;
  subOrderId: string | null;
}

export interface SellerSettlementEligibilityDto extends FinancialExecutionCapabilityFields {
  subOrderId: Guid;
  subOrderNumber: string;
  sellerOrganizationId: Guid;
  isEligible: boolean;
  payoutEligibilityStatus: string;
  netPayableAmount: number;
  deductedCommission: number;
  deductedCommissionVat: number;
  settlementCurrency: string;
  isTransferExecutionGated: boolean;
  passingChecks: string[];
  failingChecks: string[];
  /** FE19-20: when the payout falls due (policy-aware), and why it can't be paid yet. Absent on older deployments. */
  payoutDueDateUtc?: string | null;
  blockedReason?: string | null;
  summary: string;
  evaluatedAtUtc: string;
}

/**
 * RDR-07 (5 Dec): per-operation execution capability, added to capture-readiness, evaluate-refund and
 * settlement-eligibility. Optional so older deployments show "status unavailable" instead of a false result.
 */
export interface FinancialExecutionCapabilityFields {
  isOperationEligible?: boolean;
  isOperationReady?: boolean;
  isExecutionConfigured?: boolean;
  isExecutionApproved?: boolean;
  canExecuteOperation?: boolean;
  executionStatus?: string | null;
  executionBlockedReason?: string | null;
}
