import { http } from "@/lib/api/client";
import type {
  AcknowledgeDeliveryExceptionRequest,
  AdminDeliveryListQuery,
  AdminDeliveryListResponseDto,
  AdminDeliveryShipmentDetailDto,
  AdminDeliverySummaryDto,
  BuyerOrderClaimDto,
  DeliveryScheduleDto,
  OrderDeliveryEvidenceDto,
  RecordDeliveryEvidenceRequest,
  ResolveDeliveryExceptionRequest,
  ShipmentDeliveryExceptionDto,
  UpdateDeliveryScheduleRequest,
  UpdateFulfillmentStatusRequest,
} from "@/api/types/admin-delivery";
import type { AdminSubOrderDto } from "@/api/types/admin-orders";

/** /api/v1/admin/orders/suborders/* and /claims (BiddingDeal). Contract: docs/contracts/admin-delivery.md */
const seg = encodeURIComponent;
const base = "/api/v1/admin/orders";
const deliveries = "/api/v1/admin/deliveries";
const opt = (v: string | undefined) => v || undefined;

export const adminDeliveryService = {
  updateFulfillment: (subOrderId: string, body: UpdateFulfillmentStatusRequest) => http.post<AdminSubOrderDto>(`${base}/suborders/${seg(subOrderId)}/fulfillment`, body),
  evidence: (subOrderId: string, signal?: AbortSignal) => http.get<OrderDeliveryEvidenceDto[]>(`${base}/suborders/${seg(subOrderId)}/evidence`, { signal }),
  /** E2: verifies a recorded proof and sets the sub-order's verified-proof flag (opens buyer acceptance). If-Match = sub-order rowVersion. */
  verifyEvidence: (subOrderId: string, evidenceId: string, rowVersion: string) =>
    http.post<AdminSubOrderDto>(`${base}/suborders/${seg(subOrderId)}/evidence/${seg(evidenceId)}/verify`, undefined, { headers: { "If-Match": rowVersion } }),
  /** B3: POST …/evidence/{evidenceId}/reject — RejectDeliveryEvidenceRequestDto { reason }, If-Match sub-order rowVersion. */
  rejectEvidence: (subOrderId: string, evidenceId: string, rowVersion: string, reason: string) =>
    http.post<AdminSubOrderDto>(`${base}/suborders/${seg(subOrderId)}/evidence/${seg(evidenceId)}/reject`, { reason }, { headers: { "If-Match": rowVersion } }),
  recordEvidence: (subOrderId: string, body: RecordDeliveryEvidenceRequest) => http.post<OrderDeliveryEvidenceDto>(`${base}/suborders/${seg(subOrderId)}/evidence`, body),
  /** Bare array; page ≥ 1, pageSize 1–100, optional status. */
  claims: (q: { page: number; pageSize: number; status?: string }, signal?: AbortSignal) =>
    http.get<BuyerOrderClaimDto[]>(`${base}/claims`, { signal, query: { page: q.page, pageSize: q.pageSize, status: q.status || undefined } }),

  /** Delivery operations dashboard (handoff v1.2 §19). */
  list: (q: AdminDeliveryListQuery, signal?: AbortSignal) =>
    http.get<AdminDeliveryListResponseDto>(deliveries, {
      signal,
      query: {
        page: q.page,
        pageSize: q.pageSize,
        orderRef: opt(q.orderRef),
        fulfillmentMode: opt(q.fulfillmentMode),
        fulfillmentStatus: opt(q.fulfillmentStatus),
        sellerOrganizationId: opt(q.sellerOrganizationId),
        hasException: q.hasException || undefined,
        requiresManualReconciliation: q.requiresManualReconciliation || undefined,
        sortBy: opt(q.sortBy),
        sortDir: opt(q.sortDir),
      },
    }),
  summary: (signal?: AbortSignal) => http.get<AdminDeliverySummaryDto>(`${deliveries}/summary`, { signal }),
  detail: (subOrderId: string, signal?: AbortSignal) => http.get<AdminDeliveryShipmentDetailDto>(`${deliveries}/suborders/${seg(subOrderId)}`, { signal }),
  exceptions: (subOrderId: string, signal?: AbortSignal) =>
    http.get<ShipmentDeliveryExceptionDto[]>(`${deliveries}/suborders/${seg(subOrderId)}/exceptions`, { signal }),
  acknowledgeException: (exceptionId: string, body: AcknowledgeDeliveryExceptionRequest) =>
    http.post<ShipmentDeliveryExceptionDto>(`${deliveries}/exceptions/${seg(exceptionId)}/acknowledge`, body),
  resolveException: (exceptionId: string, body: ResolveDeliveryExceptionRequest) =>
    http.post<ShipmentDeliveryExceptionDto>(`${deliveries}/exceptions/${seg(exceptionId)}/resolve`, body),
  /** Admin schedule change (§23). changeReason required; expectedRowVersion = the sub-order rowversion. */
  updateSchedule: (subOrderId: string, body: UpdateDeliveryScheduleRequest) =>
    http.put<DeliveryScheduleDto>(`${base}/suborders/${seg(subOrderId)}/delivery-schedule`, body),
};

export const adminDeliveryKeys = {
  evidence: (subOrderId: string) => ["admin-orders", "evidence", subOrderId] as const,
  claims: (q: object) => ["admin-orders", "claims", q] as const,
  deliveries: ["admin-deliveries"] as const,
  list: (q: AdminDeliveryListQuery) => ["admin-deliveries", "list", q] as const,
  summary: ["admin-deliveries", "summary"] as const,
  detail: (subOrderId: string) => ["admin-deliveries", "detail", subOrderId] as const,
};
