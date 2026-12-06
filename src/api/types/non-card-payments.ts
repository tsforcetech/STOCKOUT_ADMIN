/**
 * PAYMENT-METHODS-01 admin read models. Exact from Emcore.BiddingDeal.Contracts/Payments/PaymentMethodContracts.cs and
 * Domain/Payments/PaymentObligationModels.cs (backend main 842bba4, 5 Dec). Routes: /api/v1/admin/payments.
 * Bank transfer and cheque are disabled until DEC-008 and Finance approval; this console is read-only.
 */
export interface AdminPaymentQueueItemDto {
  obligationId: string;
  orderId: string;
  orderNumber: string;
  buyerOrganizationId: string | null;
  paymentMethod: string;
  expectedAmount: number;
  confirmedReceivedAmount: number;
  allocatedAmount: number;
  outstandingAmount: number;
  excessAmount: number;
  currency: string;
  obligationStatus: string;
  evidenceStatus: string | null;
  chequeStatus: string | null;
  reconciliationStatus: string | null;
  paymentReference: string;
  reservationDeadlineUtc: string;
  clearedAtUtc: string | null;
  createdAtUtc: string;
}

export interface AdminPaymentQueueQuery {
  paymentMethod?: string;
  obligationStatus?: string;
  paymentReference?: string;
  onlyPartialOrExcess?: boolean;
  page: number;
  pageSize: number;
}

export interface AdminPaymentQueueResponse {
  items: AdminPaymentQueueItemDto[];
  totalCount: number;
  page: number;
  pageSize: number;
}

export interface AdminPaymentDashboardSummary {
  awaitingBankTransferCount: number;
  awaitingBankTransferAmount: number;
  awaitingChequeCount: number;
  awaitingChequeAmount: number;
  evidenceSubmittedCount: number;
  financeReviewPendingCount: number;
  partialPaymentCount: number;
  partialPaymentReceivedAmount: number;
  clearedFundsCount: number;
  clearedFundsAmount: number;
  chequeDepositPendingCount: number;
  chequeClearancePendingCount: number;
  returnedChequesCount: number;
  expiredUnpaidOrdersCount: number;
  latePaymentsCount: number;
  unmatchedReceiptsCount: number;
  unmatchedReceiptsAmount: number;
  excessPaymentsCount: number;
  excessPaymentsAmount: number;
  refundExecutionPendingCount: number;
  reconciliationRequiredCount: number;
}

export interface PaymentEvidenceDto {
  evidenceId: string;
  obligationId: string;
  orderId: string;
  evidenceType: string;
  documentAssetId: string | null;
  fileName: string | null;
  contentType: string | null;
  claimedAmount: number;
  currency: string;
  claimedReference: string | null;
  transferDateUtc: string | null;
  senderName: string | null;
  bankTransactionRef: string | null;
  chequeNumber: string | null;
  issuingBank: string | null;
  chequeDateUtc: string | null;
  remarks: string | null;
  verificationStatus: string;
  rejectionReason: string | null;
  submittedAtUtc: string;
  verifiedAtUtc: string | null;
}

export interface ClearedPaymentReceiptDto {
  receiptId: string;
  obligationId: string | null;
  orderId: string | null;
  paymentMethod: string;
  providerOrBankName: string;
  receivingAccountId: string;
  externalTransactionRef: string;
  receivedAmount: number;
  allocatedAmount: number;
  excessAmount: number;
  currency: string;
  valueDateUtc: string;
  reconciliationStatus: string;
  decisionReason: string;
}

export interface ChequeInstrumentDto {
  chequeId: string;
  chequeNumber: string;
  issuingBank: string;
  chequeDateUtc: string;
  faceAmount: number;
  currency: string;
  beneficiaryLegalName: string;
  status: string;
  receivedAtUtc: string | null;
  depositReference: string | null;
  depositedAtUtc: string | null;
  clearanceReference: string | null;
  clearedAtUtc: string | null;
  returnReason: string | null;
}

export interface PaymentAuditDto {
  auditId: string;
  actionType: string;
  actorRole: string;
  previousStatus: string | null;
  newStatus: string | null;
  amount: number | null;
  externalReference: string | null;
  reason: string | null;
  createdAtUtc: string;
}

export interface AdminPaymentDetailDto {
  summary: AdminPaymentQueueItemDto;
  instructionSnapshotJson: string;
  rowVersion: string;
  evidence: PaymentEvidenceDto[];
  receipts: ClearedPaymentReceiptDto[];
  cheque: ChequeInstrumentDto | null;
  auditTrail: PaymentAuditDto[];
  isOperationEligible?: boolean;
  isOperationReady?: boolean;
  isExecutionConfigured?: boolean;
  isExecutionApproved?: boolean;
  canExecuteOperation?: boolean;
  executionStatus?: string | null;
  executionBlockedReason?: string | null;
}
