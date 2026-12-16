import { http } from "@/lib/api/client";
import type {
  AdminConfirmForSellerRequest,
  AdminRejectForSellerRequest,
  AdminSubOrderDto,
  AdminOrderDeliveryBookingsResponseDto,
  AdminRetryDeliveryBookingResponseDto,
  AdminShipmentBookingDto,
  AdminShipmentLifecycleEventDto,
  AdminCancelResponse,
  AdminOrderDetailDto,
  AdminOrderListItemDto,
  AdminOrderListQuery,
  AdminOrderTimelineDto,
  AdminOrdersSummaryDto,
  AdminPaymentAuthorizationDto,
  AdminPaymentAuthorizationQuery,
  PagedResponse,
} from "@/api/types/admin-orders";

/** BE-25 admin order monitoring (BiddingDeal via Gateway). PlatformAdmin only; the two cancels are reasoned and idempotent. */
const seg = encodeURIComponent;
const orders = "/api/v1/admin/orders";
const payments = "/api/v1/admin/payment-authorizations";
const opt = (v: string | undefined) => v || undefined;

export const adminOrdersService = {
  /** Counts for the period (fromUtc/toUtc optional; none = all time). */
  summary: (range: { fromUtc?: string; toUtc?: string } = {}, signal?: AbortSignal) =>
    http.get<AdminOrdersSummaryDto>(`${orders}/summary`, { signal, query: { fromUtc: opt(range.fromUtc), toUtc: opt(range.toUtc) } }),
  list: (q: AdminOrderListQuery, signal?: AbortSignal) =>
    http.get<PagedResponse<AdminOrderListItemDto>>(orders, {
      signal,
      query: { page: q.page, pageSize: q.pageSize, status: opt(q.status), paymentStatus: opt(q.paymentStatus), sellerOrganizationId: opt(q.sellerOrganizationId), buyerOrganizationId: opt(q.buyerOrganizationId), fromUtc: opt(q.fromUtc), toUtc: opt(q.toUtc), q: opt(q.q), deliveryMode: opt(q.deliveryMode) },
    }),
  detail: (id: string, signal?: AbortSignal) => http.get<AdminOrderDetailDto>(`${orders}/${seg(id)}`, { signal }),
  /** Porter bookings per shipment (PORTER-BOOKING-01). */
  deliveryBookings: (id: string, signal?: AbortSignal) => http.get<AdminOrderDeliveryBookingsResponseDto>(`${orders}/${seg(id)}/delivery-bookings`, { signal }),
  /** Porter webhook / track events, oldest first (PORTER-TRACKING-01). */
  deliveryTimeline: (id: string, signal?: AbortSignal) => http.get<AdminShipmentLifecycleEventDto[]>(`${orders}/${seg(id)}/delivery-timeline`, { signal }),
  /** Re-queues a failed booking with the SAME providerRequestId (never a duplicate booking). */
  retryBooking: (subOrderId: string) => http.post<AdminRetryDeliveryBookingResponseDto>(`${orders}/suborders/${seg(subOrderId)}/delivery-booking/retry`),
  /** Schedules a rate-limited Porter Track Order check; needs a CRN. */
  reconcileBooking: (subOrderId: string, reason: string) =>
    http.post<AdminShipmentBookingDto>(`${orders}/suborders/${seg(subOrderId)}/delivery-booking/reconcile`, undefined, { query: { reason } }),
  timeline: (id: string, signal?: AbortSignal) => http.get<AdminOrderTimelineDto>(`${orders}/${seg(id)}/timeline`, { signal }),
  cancelOrder: (id: string, body: { reason: string; idempotencyKey: string; expectedRowVersion: string }) =>
    http.post<AdminCancelResponse>(`${orders}/${seg(id)}/cancel`, body),
  /** E5: confirm a PENDING_CONFIRMATION part for the seller (only when allowedOperations has CONFIRM_FOR_SELLER). */
  confirmForSeller: (subOrderId: string, body: AdminConfirmForSellerRequest) =>
    http.post<AdminSubOrderDto>(`${orders}/suborders/${seg(subOrderId)}/confirm`, body, { headers: { "Idempotency-Key": body.idempotencyKey } }),
  /** E5: reject a PENDING_CONFIRMATION part for the seller (only when allowedOperations has REJECT_FOR_SELLER). */
  rejectForSeller: (subOrderId: string, body: AdminRejectForSellerRequest) =>
    http.post<AdminSubOrderDto>(`${orders}/suborders/${seg(subOrderId)}/reject`, body, { headers: { "Idempotency-Key": body.idempotencyKey } }),
  payments: (q: AdminPaymentAuthorizationQuery, signal?: AbortSignal) =>
    http.get<PagedResponse<AdminPaymentAuthorizationDto>>(payments, { signal, query: { page: q.page, pageSize: q.pageSize, status: opt(q.status), recoveryStatus: opt(q.recoveryStatus), q: opt(q.q) } }),
  cancelPayment: (attemptId: string, body: { reason: string; idempotencyKey: string }) =>
    http.post<AdminCancelResponse>(`${payments}/${seg(attemptId)}/cancel`, body),
};

export const adminOrderKeys = {
  all: ["admin-orders"] as const,
  summary: (range: { fromUtc?: string; toUtc?: string } = {}) => ["admin-orders", "summary", range] as const,
  list: (q: AdminOrderListQuery) => ["admin-orders", "list", q] as const,
  detail: (id: string) => ["admin-orders", "detail", id] as const,
  timeline: (id: string) => ["admin-orders", "timeline", id] as const,
  payments: (q: AdminPaymentAuthorizationQuery) => ["admin-orders", "payments", q] as const,
};
