import type { AdminShipmentBookingDto } from "./admin-orders";
/**
 * Admin delivery progression, proof and claims (BiddingDeal AdminOrdersDeliveryController, OrderLifecycleDtos.cs,
 * main 2f439f7). No envelope; ProblemDetails with `code`. Platform Admin only.
 */
export type FulfillmentTarget = "PREPARING" | "IN_TRANSIT" | "DELIVERED";

export interface UpdateFulfillmentStatusRequest {
  /** PREPARING, READY_FOR_COLLECTION, IN_TRANSIT, DELIVERED, COLLECTED (freight uses PREPARING → IN_TRANSIT → DELIVERED). */
  status: FulfillmentTarget;
  /** When given, the server also records it as verified STOCKOUT_DELIVERY_PROOF. */
  proofReference: string | null;
  remarks: string | null;
  expectedRowVersion: string;
  timestampUtc: string | null;
}

export interface OrderDeliveryEvidenceDto {
  evidenceId: string;
  subOrderId: string;
  orderId: string;
  evidenceType: string;
  fileAssetId: string | null;
  documentReference: string;
  recordedBy: string;
  recordedAtUtc: string;
  verificationStatus: string;
  verifiedBy: string | null;
  verifiedAtUtc: string | null;
  notes: string | null;
}

export interface RecordDeliveryEvidenceRequest {
  evidenceType: "STOCKOUT_DELIVERY_PROOF";
  fileAssetId: string | null;
  /** Required (400 INVALID_EVIDENCE when blank). */
  documentReference: string;
  notes: string | null;
}

export interface BuyerOrderClaimDto {
  claimId: string;
  subOrderId: string;
  orderId: string;
  buyerUserId: string;
  sellerOrganizationId: string;
  orderLineId: string | null;
  claimReason: string;
  affectedQuantity: number | null;
  evidenceReference: string | null;
  /** FILED, UNDER_REVIEW, APPROVED, REJECTED, ESCALATED */
  status: string;
  createdAtUtc: string;
  updatedAtUtc: string | null;
  resolvedAtUtc: string | null;
  resolvedBy: string | null;
  resolutionNotes: string | null;
}

// ---------------------------------------------------------------------------
// Delivery operations dashboard (BiddingDeal DeliveryManagementDtos.cs, main 762db7b; handoff v1.2 §19/§23/§24).
// /api/v1/admin/deliveries*: no envelope. Manual delivery while the external provider is disabled: provider/booking
// fields are null and must not be shown as a carrier booking.
// ---------------------------------------------------------------------------

export interface AdminDeliveryListQuery {
  page: number;
  pageSize: number;
  orderRef?: string;
  fulfillmentMode?: string;
  fulfillmentStatus?: string;
  sellerOrganizationId?: string;
  hasException?: boolean;
  requiresManualReconciliation?: boolean;
  sortBy?: string;
  sortDir?: "asc" | "desc";
}

export interface AdminDeliveryListItemDto {
  subOrderId: string;
  orderId: string;
  orderNumber: string;
  subOrderNumber: string;
  sellerOrganizationId: string;
  sellerTradingName: string | null;
  buyerUserId: string;
  buyerOrganizationId: string | null;
  subOrderStatus: string;
  fulfillmentStatus: string;
  fulfillmentMethod: string;
  scheduleConfirmationStatus: string;
  confirmedCollectionAppointmentUtc: string | null;
  confirmedDeliveryAppointmentUtc: string | null;
  bookingId: string | null;
  providerName: string | null;
  environmentName: string | null;
  providerRequestId: string | null;
  providerOrderId: string | null;
  bookingStatus: string | null;
  providerStatus: string | null;
  reconciliationStatus: string | null;
  fareReconciliationStatus: string | null;
  carrierCancellationStatus: string | null;
  requiresManualReconciliation: boolean;
  manualReconciliationStatus: string | null;
  manualReconciliationReason: string | null;
  openExceptionCount: number;
  estimatedPickupTimeUtc: string | null;
  physicalCollectionAtUtc: string | null;
  deliveryCompletedAtUtc: string | null;
  customerDeliveryCharge: number | null;
  finalActualProviderFare: number | null;
  createdAtUtc: string;
  updatedAtUtc: string | null;
}

export interface AdminDeliveryListResponseDto {
  items: AdminDeliveryListItemDto[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface AdminDeliverySummaryDto {
  pendingPreparation: number;
  readyForCollection: number;
  bookingPending: number;
  awaitingDriver: number;
  driverAssigned: number;
  inTransit: number;
  delivered: number;
  cancelled: number;
  deliveryExceptions: number;
  manualReconciliationRequired: number;
  fareReconciliationPending: number;
  evaluatedAtUtc: string;
}

export interface DeliveryScheduleDto {
  requestedCollectionWindowStartUtc: string | null;
  requestedCollectionWindowEndUtc: string | null;
  confirmedCollectionAppointmentUtc: string | null;
  requestedDeliveryWindowStartUtc: string | null;
  requestedDeliveryWindowEndUtc: string | null;
  confirmedDeliveryAppointmentUtc: string | null;
  scheduleSource: string | null;
  scheduleConfirmationStatus: string;
  scheduleUpdatedAtUtc: string | null;
  requiresCarrierReconciliation: boolean;
  carrierReconciliationNote: string | null;
}

/** PUT /api/v1/admin/orders/suborders/{id}/delivery-schedule. changeReason required; rowVersion = sub-order rowversion. */
export interface UpdateDeliveryScheduleRequest {
  requestedCollectionWindowStartUtc: string | null;
  requestedCollectionWindowEndUtc: string | null;
  confirmedCollectionAppointmentUtc: string | null;
  requestedDeliveryWindowStartUtc: string | null;
  requestedDeliveryWindowEndUtc: string | null;
  confirmedDeliveryAppointmentUtc: string | null;
  changeReason: string;
  expectedRowVersion: string | null;
}

export interface DeliveryScheduleAuditDto {
  scheduleAuditId: string;
  subOrderId: string;
  previousScheduleJson: string | null;
  newScheduleJson: string;
  changeReason: string;
  actorUserId: string;
  actorRole: string;
  confirmationSource: string;
  changedAtUtc: string;
}

export interface ShipmentDeliveryExceptionDto {
  exceptionId: string;
  subOrderId: string;
  orderId: string;
  bookingId: string | null;
  exceptionType: string;
  source: string;
  status: string;
  severity: string;
  summary: string;
  recommendedAction: string | null;
  resolutionEvidenceSource: string | null;
  resolutionEvidenceRef: string | null;
  resolutionNotes: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
  resolvedAtUtc: string | null;
  resolvedByUserId: string | null;
  rowVersion: string;
}

export interface AcknowledgeDeliveryExceptionRequest {
  notes: string | null;
  status: "ACKNOWLEDGED" | "UNDER_INVESTIGATION";
  expectedRowVersion: string;
}

/** Manual-delivery resolution only: no carrier-specific confirmations are offered from this console. */
export interface ResolveDeliveryExceptionRequest {
  action: "EVIDENCE_RECORDED" | "RESOLVED" | "DISMISSED";
  evidenceSource: string;
  evidenceReference: string;
  resolutionNotes: string;
  expectedRowVersion: string;
}

export interface AdminDeliveryFinancialBreakdownDto {
  originalQuotedProviderFare: number | null;
  originalCustomerDeliveryCharge: number | null;
  originalStockoutMarkup: number | null;
  bookedEstimatedProviderFare: number | null;
  finalActualProviderFare: number | null;
  actualVsBookedFareVariance: number | null;
  actualVsQuotedFareVariance: number | null;
  fareEvidenceSource: string | null;
  fareReconciliationStatus: string | null;
  originalInvoiceDeliveryComponent: number;
  buyerDeliveryRefundEntitlement: number;
  retainedDeliveryCharge: number;
  sellerDeliveryLiability: number;
  confirmedLiabilityRecovery: number;
  outstandingLiability: number;
  carrierCancellationStatus: string | null;
  financialReconciliationStatus: string | null;
}

export interface AdminDeliveryShipmentDetailDto {
  subOrderId: string;
  orderId: string;
  orderNumber: string;
  subOrderNumber: string;
  sellerOrganizationId: string;
  sellerLegalName: string | null;
  sellerTradingName: string | null;
  buyerUserId: string;
  buyerOrganizationId: string | null;
  subOrderStatus: string;
  fulfillmentStatus: string;
  fulfillmentMethod: string;
  collectionInstructions: string | null;
  collectionReference: string | null;
  collectionReadyAtUtc: string | null;
  deliveryAddressSnapshotJson: string | null;
  deliverySchedule: DeliveryScheduleDto;
  /** Null for manual delivery and buyer collection. */
  booking: AdminShipmentBookingDto | null;
  financialBreakdown: AdminDeliveryFinancialBreakdownDto;
  exceptions: ShipmentDeliveryExceptionDto[];
  lifecycleTimeline: Array<{ lifecycleEventId: string; eventSource: string; eventType: string; providerStatus: string | null; observedAtUtc: string; notes: string | null }>;
  evidence: OrderDeliveryEvidenceDto[];
  scheduleAudit: DeliveryScheduleAuditDto[];
}
