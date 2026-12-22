/**
 * PAYMENT-METHODS-01 admin read models. Exact from Emcore.BiddingDeal.Contracts/Payments/PaymentMethodContracts.cs and
 * Domain/Payments/PaymentObligationModels.cs (backend main 842bba4, 5 Dec). Routes: /api/v1/admin/payments.
 * Finance actions below record what Finance confirmed outside StockOut (a bank credit, a cheque, a refund paid). They
 * never move money. Each carries its own idempotencyKey in the body (the controller reads no Idempotency-Key header).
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
  /** E4: voided receipts stay in history; canVoid = this receipt may be voided now (not consumed). */
  isVoided?: boolean;
  canVoid?: boolean;
  voidedAtUtc?: string | null;
  voidReason?: string | null;
}

/** E4 VoidPaymentReceiptRequestDto / ResponseDto. */
export interface VoidPaymentReceiptRequest {
  reason: string;
  idempotencyKey: string;
}
export interface VoidPaymentReceiptResponse {
  receiptId: string;
  obligationId: string | null;
  voided: boolean;
  isIdempotentReplay: boolean;
  outcome: string;
  obligation: AdminPaymentDetailDto | null;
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
  /** v1.2 §35: operations the server allows on this payment now. Missing = none. */
  allowedOperations?: FinanceOperation[] | null;
  /** v1.2 §35: per-operation capability, keyed by operation. */
  operationCapabilities?: Partial<Record<FinanceOperation, OperationCapability>> | null;
  /** FE19-11: stock holds linked to this payment. Missing on older servers. */
  reservationLinks?: PaymentReservationLinkDto[] | null;
  /** FE19-11: background jobs run after clearance (e.g. COMMIT_INVENTORY). */
  sideEffects?: PaymentSideEffectDto[] | null;
  /** Cancellation hotfix (22 Dec): NOT_APPLICABLE | PENDING | FAILED | MANUAL_REVIEW_REQUIRED | COMPLETED. */
  inventoryReleaseStatus?: string | null;
  inventoryReleaseFailureReason?: string | null;
}

/** FE19-11 (PaymentMethodContracts.cs PaymentReservationLinkDto). */
export interface PaymentReservationLinkDto {
  linkId: string;
  subOrderId: string | null;
  orderLineId: string | null;
  listingId: string;
  reservationId: string;
  quantity: number;
  /** HELD | COMMITTED | COMMIT_FAILED | RELEASED | RELEASE_FAILED */
  status: string;
  lastError: string | null;
  updatedAtUtc: string;
}

/** FE19-11 (PaymentMethodContracts.cs PaymentSideEffectDto). */
export interface PaymentSideEffectDto {
  sideEffectId: string;
  effectType: string;
  /** PENDING | PROCESSING | COMPLETED | FAILED | FAILED_RECONCILIATION */
  status: string;
  attemptCount: number;
  lastError: string | null;
  nextRetryAtUtc: string | null;
  leaseOwner: string | null;
  leaseExpiresAtUtc: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface ReconcileInventoryCommitmentRequest {
  reason: string | null;
}
export interface ReconcileReservationLinkageRequest {
  orderNumber: string | null;
  triggerInventoryCommit: boolean;
  reason: string | null;
}

export type FinanceOperation =
  | "RECORD_BANK_RECEIPT"
  | "ALLOCATE_UNMATCHED_RECEIPT"
  | "ACKNOWLEDGE_EVIDENCE"
  | "RECORD_CHEQUE_RECEIPT"
  | "MARK_CHEQUE_DEPOSITED"
  | "CONFIRM_CHEQUE_CLEARANCE"
  | "MARK_CHEQUE_RETURNED"
  | "VOID_RECEIPT"
  | "CONFIRM_REFUND";

export interface OperationCapability {
  isEligible?: boolean;
  isReady?: boolean;
  isConfigured?: boolean;
  isApproved?: boolean;
  canExecute?: boolean;
  /** READY_FOR_EXECUTION | EXECUTION_RESTRICTED | INELIGIBLE | ALREADY_COMPLETED | RECONCILIATION_REQUIRED | FEATURE_DISABLED | CONFIGURATION_UNAVAILABLE */
  executionStatus?: string | null;
  blockedReason?: string | null;
}

/** Write requests (PaymentMethodContracts.cs). DateTimeOffset fields are ISO strings. */
export type EvidenceDecision = "ACKNOWLEDGED" | "CORRECTION_REQUIRED" | "REJECTED" | "ACCEPTED";
export interface VerifyPaymentEvidenceRequest {
  decision: EvidenceDecision;
  reason: string | null;
}
export interface RecordBankReceiptRequest {
  externalTransactionRef: string;
  receivingAccountId: string;
  providerOrBankName: string;
  receivedAmount: number;
  currency: "AED";
  valueDateUtc: string;
  verificationSource: "MANUAL_FINANCE";
  evidenceId: string | null;
  decisionReason: string;
  idempotencyKey: string;
  expectedRowVersion: string | null;
}
export interface RecordUnmatchedReceiptRequest {
  paymentMethod: "BANK_TRANSFER" | "CHEQUE";
  externalTransactionRef: string;
  receivingAccountId: string;
  providerOrBankName: string;
  receivedAmount: number;
  currency: "AED";
  valueDateUtc: string;
  decisionReason: string;
  idempotencyKey: string;
}
export interface AllocateUnmatchedReceiptRequest {
  obligationId: string;
  decisionReason: string;
  idempotencyKey: string;
}
export interface RecordChequeReceiptRequest {
  chequeNumber: string;
  issuingBank: string;
  chequeDateUtc: string;
  faceAmount: number;
  currency: "AED";
  beneficiaryLegalName: string;
  evidenceId: string | null;
  reason: string | null;
  idempotencyKey: string;
}
export interface RecordChequeDepositRequest {
  depositReference: string;
  depositedAtUtc: string;
  reason: string | null;
  idempotencyKey: string;
}
export interface ConfirmChequeClearanceRequest {
  clearanceReference: string;
  receivingAccountId: string;
  clearedAmount: number;
  currency: "AED";
  clearedAtUtc: string;
  decisionReason: string;
  idempotencyKey: string;
}
export type ChequeReturnOutcome = "REJECTED" | "RETURNED" | "STOPPED_OR_CANCELLED";
export interface RecordChequeReturnRequest {
  returnOutcome: ChequeReturnOutcome;
  returnReason: string;
  externalReference: string | null;
  idempotencyKey: string;
}
export interface ConfirmNonCardRefundRequest {
  refundedAmount: number;
  currency: "AED";
  externalRefundRef: string;
  executedAtUtc: string;
  returnDestinationSummary: string;
  decisionReason: string;
  idempotencyKey: string;
}
