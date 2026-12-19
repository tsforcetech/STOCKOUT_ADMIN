/** BE-25 admin order monitoring (BiddingDeal via Gateway, handoff 21 Nov 2026). PlatformAdmin only. */

export interface PagedResponse<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface AdminOrdersSummaryDto {
  ordersPlacedToday: number;
  totalOrdersInPeriod: number;
  awaitingSellerConfirmation: number;
  sellerConfirmationOverdue: number;
  inFulfillment: number;
  completedOrders: number;
  cancelledOrders: number;
  paymentReconciliationRequired: number;
  evaluatedAtUtc: string;
  fromUtc: string | null;
  toUtc: string | null;
}

export interface AdminOrderSellerDto {
  subOrderId: string;
  subOrderNumber: string;
  sellerOrganizationId: string;
  sellerLegalName: string | null;
  sellerTradingName: string | null;
  subOrderTotal: number;
  status: string;
  fulfillmentStatus: string;
  fulfillmentMethod: string | null;
  /** BE-3: this seller's delivery mode and the server's label. */
  deliveryMode?: string | null;
  deliveryModeLabel?: string | null;
  confirmationDeadlineUtc: string | null;
  isEscalated: boolean;
  isOverdue: boolean;
}

export interface AdminOrderListItemDto {
  orderId: string;
  orderNumber: string;
  buyerUserId: string;
  buyerOrganizationId: string | null;
  buyerDisplayName: string | null;
  buyerEmail: string | null;
  buyerAccountType: string | null;
  sellers: AdminOrderSellerDto[];
  /** BE-3: one mode for the order, or "MIXED" ("Mixed Delivery Modes"). */
  deliveryMode?: string | null;
  deliveryModeLabel?: string | null;
  totalPayableAmount: number;
  currency: string;
  orderStatus: string;
  paymentStatus: string;
  /** B2: authoritative CARD / BANK_TRANSFER / CHEQUE (AdminOrderListItemDto.PaymentMethod). */
  paymentMethod?: string | null;
  paymentProvider?: string | null;
  paymentReference: string | null;
  paymentAuthorizedAtUtc?: string | null;
  paymentPreAuthAttemptId: string | null;
  preAuthInternalStatus: string | null;
  preAuthRecoveryStatus: string | null;
  authorizedAmount: number;
  capturedAmount: number;
  isPaymentCaptured: boolean;
  requiresPaymentReconciliation: boolean;
  createdAtUtc: string;
  earliestConfirmationDeadlineUtc: string | null;
}

export interface AdminOrderListQuery {
  page: number;
  pageSize: number;
  status?: string;
  paymentStatus?: string;
  sellerOrganizationId?: string;
  buyerOrganizationId?: string;
  fromUtc?: string;
  toUtc?: string;
  q?: string;
  /** BE-3: SELF_COLLECTION | SELLER_DELIVERY | PLATFORM_ARRANGED_DELIVERY. */
  deliveryMode?: string;
}

export interface AdminOrderLineDto {
  orderLineId: string;
  listingId: string;
  titleSnapshot: string | null;
  thumbnailUrlSnapshot: string | null;
  quantity: number;
  unitPrice: number;
  currency: string;
  taxAmount: number;
  lineSubtotal: number;
  lineTotal: number;
  isWholeLot: boolean;
  /** FE18-08C (OrderLineSnapshotDto): ordered vs seller-accepted quantity; rejected = ordered − accepted. */
  orderedQuantity?: number | null;
  acceptedQuantity?: number | null;
  rejectedQuantity?: number | null;
  partialRejectionReason?: string | null;
  minOrderQuantity?: number | null;
}

export interface AdminStatusHistoryDto {
  fromStatus?: string | null;
  toStatus?: string | null;
  changedAtUtc?: string | null;
  changedBy?: string | null;
  reason?: string | null;
}

export interface AdminSubOrderDto {
  subOrderId: string;
  subOrderNumber: string;
  sellerOrganizationId: string;
  sellerLegalName: string | null;
  sellerTradingName: string | null;
  materialSubtotal: number;
  applicableMaterialVat: number;
  subOrderTotal: number;
  status: string;
  fulfillmentStatus: string;
  fulfillmentMethod: string | null;
  /** BE-3: this seller's delivery mode; with seller-managed delivery, the carrier and tracking the seller entered. */
  deliveryMode?: string | null;
  deliveryModeLabel?: string | null;
  carrierName?: string | null;
  trackingNumber?: string | null;
  dispatchedAtUtc?: string | null;
  claimStatus: string | null;
  payoutEligibility: string | null;
  deliveredAtUtc: string | null;
  sellerConfirmedAtUtc: string | null;
  sellerRejectedAtUtc: string | null;
  sellerRejectionReason: string | null;
  confirmationDeadlineUtc: string | null;
  isEscalated: boolean;
  isOverdue: boolean;
  timeRemainingSeconds: number | null;
  /** Base64 sub-order rowversion; sent as expectedRowVersion on a delivery update. */
  rowVersion: string;
  items: AdminOrderLineDto[];
  /** E3: actual method/provider of this part (CARD/STRIPE, BANK_TRANSFER/ADCB…). */
  paymentMethod?: string | null;
  paymentProvider?: string | null;
  /** E2: true once delivery/collection proof is verified on the sub-order itself (opens buyer acceptance). */
  isDeliveryProofVerified?: boolean | null;
  /** E5: who to call before confirming/rejecting for the seller. */
  sellerContact?: AdminSellerContactDto | null;
  /** E5: CONFIRM_FOR_SELLER / REJECT_FOR_SELLER when the server allows them now. */
  allowedOperations?: string[] | null;
  /** Persisted order policy: REV00_DISCLOSED_AGENT, STK-POL-BSP-001_R01, STK-POL-BSP-001_R02 (confirm before payment). */
  policyVersion?: string | null;
  paidAtUtc?: string | null;
  /** FE18-08C: the seller (or an admin for them) accepted less than ordered. */
  isPartiallyConfirmed?: boolean | null;
  partialRejectionReason?: string | null;
  orderedMaterialSubtotal?: number | null;
  acceptedMaterialSubtotal?: number | null;
}

export interface AdminSellerContactDto {
  sellerOrganizationId: string;
  organizationName: string | null;
  contactPersonName: string | null;
  phoneNumber: string | null;
  emailAddress: string | null;
}

/** AdminConfirmForSellerRequestDto (AdminOrderMonitoringDtos.cs). */
export interface AdminConfirmForSellerRequest {
  reason: string;
  contactedSellerVia: string | null;
  rowVersion: string;
  idempotencyKey: string;
  /** FE18-08C: per-line accepted quantities; omit to accept every line in full. Rev.02 unpaid orders only. */
  lines?: AdminConfirmLine[];
}
/** SellerConfirmOrderLineRequestDto. partialReason is required when acceptedQuantity < ordered. */
export interface AdminConfirmLine {
  orderLineId: string;
  acceptedQuantity: number;
  partialReason?: string | null;
}
/** AdminRejectForSellerRequestDto: reasonCode left empty so the free-text reason is used (no invented code list). */
export interface AdminRejectForSellerRequest {
  reasonCode: string;
  reason: string;
  note: string | null;
  rowVersion: string;
  idempotencyKey: string;
}

export interface AdminOrderDto {
  orderId: string;
  orderNumber: string;
  buyerUserId: string;
  buyerOrganizationId: string | null;
  orderDateUtc: string;
  currency: string;
  aggregateMaterialAmount: number;
  applicableMaterialVat: number;
  deliveryAmount: number;
  deliveryVatAmount: number;
  totalPayableAmount: number;
  status: string;
  paymentStatus: string;
  paymentReference: string | null;
  paymentAuthorizedAtUtc: string | null;
  rowVersion: string;
  createdAtUtc: string;
  updatedAtUtc: string | null;
  subOrders: AdminSubOrderDto[];
}

export interface AdminOrderPaymentDto {
  attemptId: string | null;
  paymentIntentId: string | null;
  /** B2: AdminOrderPaymentSummaryDto.PaymentMethod (CARD / BANK_TRANSFER / CHEQUE). */
  paymentMethod?: string | null;
  paymentProvider: string | null;
  captureMethod: string | null;
  orderPaymentStatus: string;
  providerStatus: string | null;
  internalStatus: string | null;
  recoveryStatus: string | null;
  reservationStatus: string | null;
  authorizedAmount: number;
  capturableAmount: number;
  capturedAmount: number;
  refundedAmount: number;
  currency: string;
  isProviderVerified: boolean;
  isPaymentCaptured: boolean;
  requiresReconciliation: boolean;
  paymentAuthorizedAtUtc: string | null;
  authorizationExpiresAtUtc: string | null;
  failureCode: string | null;
  failureMessage: string | null;
}

export interface AdminReservationDto {
  reservationId: string;
  listingId: string;
  quantity: number;
  lineTotal: number;
  currency: string;
  reservationStatus: string;
  expiresAtUtc: string | null;
  postAuthHeldAtUtc: string | null;
  releasedAtUtc?: string | null;
  failureReason?: string | null;
}

export interface AdminOrderDetailDto {
  order: AdminOrderDto;
  buyer: { buyerUserId: string; buyerOrganizationId: string | null; buyerAccountType: string | null; displayName: string | null; email: string | null } | null;
  payment: AdminOrderPaymentDto | null;
  inventoryReservations: AdminReservationDto[];
  deliveryEvidence: unknown[];
  claims: unknown[];
  escalations: unknown[];
  acceptanceEvents: unknown[];
  /** Porter bookings, one per shipment (PORTER-BOOKING-01). */
  deliveryBookings?: AdminShipmentBookingDto[];
  /** Dynamic delivery pricing (handoff 30 Nov). Admin only: provider cost and StockOut markup. Null on older orders. */
  deliveryPricingBreakdown?: AdminDeliveryPricingBreakdownDto | null;
}

/** C# AdminSubOrderDeliveryPricingBreakdownDto. */
export interface AdminSubOrderDeliveryPricingBreakdownDto {
  deliveryQuoteId?: string | null;
  selectedVehicleType?: string | null;
  selectedVehicleId?: number | null;
  providerFareFils?: number | null;
  subOrderId: string;
  subOrderNumber: string;
  sellerOrganizationId: string;
  deliveryMode: string | null;
  fulfillmentMethod: string;
  deliveryProvider: string | null;
  providerQuoteReference: string | null;
  providerDeliveryCharge: number | null;
  stockoutMarkupPercent: number | null;
  stockoutMarkupAmount: number | null;
  customerDeliveryCharge: number | null;
  deliveryFeeSubtotal: number;
  deliveryVatAmount: number;
  quoteTimestampUtc: string | null;
  quoteExpiresAtUtc: string | null;
}

/** C# AdminDeliveryPricingBreakdownDto. */
export interface AdminDeliveryPricingBreakdownDto {
  /** Porter fields (pricing handoff v1.1). */
  deliveryQuoteId?: string | null;
  selectedVehicleType?: string | null;
  selectedVehicleId?: number | null;
  /** Porter fare in fils (AED × 100). */
  providerFareFils?: number | null;
  deliveryProvider: string | null;
  providerQuoteReference: string | null;
  providerDeliveryCharge: number | null;
  stockoutMarkupPercent: number | null;
  stockoutMarkupAmount: number | null;
  customerDeliveryCharge: number | null;
  deliveryFeeSubtotal: number;
  deliveryVatAmount: number;
  /** deliveryFeeSubtotal + deliveryVatAmount. */
  totalDeliveryGrossAmount: number;
  currency: string;
  quoteTimestampUtc: string | null;
  quoteExpiresAtUtc: string | null;
  subOrders: AdminSubOrderDeliveryPricingBreakdownDto[];
}

export interface AdminTimelineEventDto {
  eventId: string;
  eventType: string;
  category: string;
  description: string | null;
  actor: string | null;
  source: string | null;
  occurredAtUtc: string;
  subOrderNumber: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  referenceId: string | null;
}

export interface AdminOrderTimelineDto {
  orderId: string;
  orderNumber: string;
  currentOrderStatus: string;
  currentPaymentStatus: string;
  events: AdminTimelineEventDto[];
}

export interface AdminPaymentAuthorizationDto {
  attemptId: string;
  checkoutCorrelationId: string | null;
  cartId: string | null;
  orderId: string | null;
  orderNumber: string | null;
  buyerUserId: string;
  buyerOrganizationId: string | null;
  buyerAccountType: string | null;
  paymentProvider: string | null;
  paymentIntentId: string | null;
  authorizedAmount: number;
  capturableAmount: number;
  currency: string;
  providerStatus: string | null;
  internalStatus: string;
  recoveryStatus: string | null;
  reservationStatus: string | null;
  isProviderVerified: boolean;
  failureCode: string | null;
  failureMessage: string | null;
  paymentAuthorizedAtUtc: string | null;
  authorizationExpiresAtUtc: string | null;
  cancelledAtUtc: string | null;
  createdAtUtc: string;
  updatedAtUtc: string | null;
  /** Present on the live API (5 Dec); optional so older responses still type-check. */
  capturedAmount?: number;
  refundedAmount?: number;
  operatorActionRequired?: boolean;
  isCapturedWithoutOrder?: boolean;
}

export interface AdminPaymentAuthorizationQuery {
  page: number;
  pageSize: number;
  status?: string;
  recoveryStatus?: string;
  q?: string;
}

export interface AdminCancelResponse {
  cancelled: boolean;
  isIdempotentReplay: boolean;
  code: string;
  message: string;
}

/** C# AdminShipmentBookingDto (PORTER-BOOKING-01 / PORTER-TRACKING-01): full booking diagnostics, admin only. */
export interface AdminShipmentBookingDto {
  bookingId: string;
  orderId: string;
  subOrderId: string;
  shipmentId: string;
  providerName: string;
  environmentName: string | null;
  providerRequestId: string;
  /** Porter CRN. */
  providerOrderId: string | null;
  bookingStatus: string;
  previousBookingStatus: string | null;
  /** NEVER_SUBMITTED | UNCERTAIN_SUBMISSION | DEFINITIVELY_REJECTED | PROVIDER_CONFIRMED */
  providerSubmissionState: string;
  lastProviderHttpStatusCode: number | null;
  providerStatus: string | null;
  selectedVehicleId: number | null;
  selectedVehicleType: string | null;
  estimatedPickupTimeUtc: string | null;
  driverName: string | null;
  driverVehicleNumber: string | null;
  driverVehicleType: string | null;
  driverAssignedAtUtc: string | null;
  physicalCollectionAtUtc: string | null;
  physicalCollectionEvidenceSource: string | null;
  deliveryCompletedAtUtc: string | null;
  deliveryCompletionEvidenceSource: string | null;
  originalQuotedProviderAmount: number | null;
  bookedEstimatedProviderFare: number | null;
  bookedProviderFareFils: number | null;
  finalActualProviderFare: number | null;
  finalActualProviderFareFils: number | null;
  currency: string;
  originalCustomerDeliveryCharge: number | null;
  originalStockoutMarkup: number | null;
  fareVariance: number | null;
  actualVsBookedFareVariance: number | null;
  actualVsQuotedFareVariance: number | null;
  fareEvidenceSource: string | null;
  fareReconciliationStatus: string | null;
  fareReconciledAtUtc: string | null;
  webhookApproximateActualFareAed: number | null;
  trackingUrl: string | null;
  bookingConfirmedAtUtc: string | null;
  lastProviderEventType: string | null;
  lastProviderEventAtUtc: string | null;
  lastSuccessfulTrackAtUtc: string | null;
  nextReconciliationAtUtc: string | null;
  consecutiveReconciliationFailures: number;
  reconciliationStatus: string | null;
  pendingReconciliationReason: string | null;
  isRetryExhausted: boolean;
  requiresManualReconciliation: boolean;
  manualReconciliationReason: string | null;
  attemptCount: number;
  latestAttemptAtUtc: string | null;
  nextRetryAtUtc: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  cancellationRequestedAtUtc: string | null;
  carrierCancellationStatus: string | null;
  carrierCancelledAtUtc: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

/** C# AdminOrderDeliveryBookingsResponseDto. */
export interface AdminOrderDeliveryBookingsResponseDto {
  orderId: string;
  bookings: AdminShipmentBookingDto[];
}

/** C# AdminShipmentLifecycleEventDto (GET .../delivery-timeline). */
export interface AdminShipmentLifecycleEventDto {
  lifecycleEventId: string;
  bookingId: string;
  orderId: string;
  subOrderId: string;
  providerOrderId: string | null;
  eventSource: string;
  eventType: string;
  providerStatus: string | null;
  driverName: string | null;
  driverVehicleNumber: string | null;
  driverMobileMasked: string | null;
  providerEventAtUtc: string | null;
  observedAtUtc: string;
  notes: string | null;
}

/** C# AdminRetryDeliveryBookingResponseDto. */
export interface AdminRetryDeliveryBookingResponseDto {
  bookingId: string;
  orderId: string;
  subOrderId: string;
  providerRequestId: string;
  bookingStatus: string;
  code: string;
  message: string;
  booking: AdminShipmentBookingDto | null;
}
