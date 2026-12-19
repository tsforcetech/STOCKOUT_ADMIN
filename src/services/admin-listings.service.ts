import { http } from "@/lib/api/client";
import { unwrapData, type Envelope } from "@/lib/api/envelope";
import type {
  AdminBulkExecuteRequest,
  AdminBulkJobStatusResponse,
  AdminBulkPreviewRequest,
  AdminBulkUpdateResponse,
  AdminEditListingRequest,
  AdminEditListingResponse,
  AdminListingDetailResponse,
  AdminBulkModerationRequest,
  AdminBulkModerationResponse,
  AdminBulkPublishRequest,
  AdminBulkPublishResponse,
  AdminBulkEditRowsRequest,
  AdminBulkEditRowsResponse,
  AdminListingExportResponse,
  PrecisionCorrectionPreview,
} from "@/api/types/admin-listing-edit";
import type { EffectiveCategoryAttributeResponse, EffectiveCategoryBrandResponse } from "@/api/types/catalog-taxonomy";

/** E9: /api/v1/admin/listings (canonical prefix). Detail/PATCH need catalog:listings:view / :edit; the server decides. */
const seg = encodeURIComponent;
const base = "/api/v1/admin/listings";

export const adminListingsService = {
  detail: async (listingId: string, signal?: AbortSignal) =>
    unwrapData<AdminListingDetailResponse>(await http.get<Envelope<AdminListingDetailResponse>>(`${base}/${seg(listingId)}`, { signal })),
  edit: async (listingId: string, body: AdminEditListingRequest, idempotencyKey: string) =>
    unwrapData<AdminEditListingResponse>(await http.patch<Envelope<AdminEditListingResponse>>(`${base}/${seg(listingId)}`, body, { idempotencyKey })),
  /** Dry run: server computes every new value; nothing changes. */
  preview: async (body: AdminBulkPreviewRequest) => unwrapData<AdminBulkUpdateResponse>(await http.post<Envelope<AdminBulkUpdateResponse>>(`${base}/bulk-update`, body)),
  /** Runs exactly the frozen preview. The idempotency key is mandatory and kept across retries of this execution. */
  execute: async (body: AdminBulkExecuteRequest, idempotencyKey: string) =>
    unwrapData<AdminBulkUpdateResponse>(await http.post<Envelope<AdminBulkUpdateResponse>>(`${base}/bulk-update`, body, { idempotencyKey })),
  /** FE18-01: one call for up to 1000 moderation decisions; per-row outcomes. Same key on an identical retry only. */
  bulkDecide: async (body: AdminBulkModerationRequest, idempotencyKey: string) =>
    unwrapData<AdminBulkModerationResponse>(await http.post<Envelope<AdminBulkModerationResponse>>(`${base}/moderation/bulk-decide`, body, { idempotencyKey })),
  /** FE19-08: one call publishes up to 1000 approved versions; per-row outcomes and blockers. Same key only for an identical retry. */
  bulkPublish: async (body: AdminBulkPublishRequest, idempotencyKey: string) =>
    unwrapData<AdminBulkPublishResponse>(await http.post<Envelope<AdminBulkPublishResponse>>(`${base}/moderation/bulk-publish`, body, { idempotencyKey })),
  /** FE18-01: row edits. dryRun=true previews and returns previewToken; confirm sends the identical rows with the token. */
  bulkEditRows: async (body: AdminBulkEditRowsRequest, idempotencyKey?: string) =>
    unwrapData<AdminBulkEditRowsResponse>(await http.post<Envelope<AdminBulkEditRowsResponse>>(`${base}/bulk-edit-rows`, body, { idempotencyKey })),
  /** FE18-01: listing data + category schemas for a client-built spreadsheet. */
  exportListings: async (listingIds: string[]) =>
    unwrapData<AdminListingExportResponse>(await http.post<Envelope<AdminListingExportResponse>>(`${base}/export`, { listingIds, includeCategorySchema: true })),
  /** FE18-01: read-only audit of quantities stored with more decimals than their unit allows. */
  precisionPreview: async (signal?: AbortSignal) =>
    unwrapData<PrecisionCorrectionPreview>(await http.get<Envelope<PrecisionCorrectionPreview>>(`${base}/precision-corrections/preview`, { signal })),
  job: async (jobId: string, page = 1, pageSize = 50, signal?: AbortSignal) =>
    unwrapData<AdminBulkJobStatusResponse>(await http.get<Envelope<AdminBulkJobStatusResponse>>(`${base}/bulk-update/${seg(jobId)}`, { signal, query: { page, pageSize } })),
};

/** Effective (inherited + direct) category schema from the public catalog API — the same one sellers fill in. */
export const catalogSchemaService = {
  attributes: async (categoryId: string, signal?: AbortSignal) =>
    unwrapData<EffectiveCategoryAttributeResponse[]>(await http.get<Envelope<EffectiveCategoryAttributeResponse[]>>(`/api/v1/catalog/categories/${seg(categoryId)}/attributes`, { signal })),
  brands: async (categoryId: string, signal?: AbortSignal) =>
    unwrapData<EffectiveCategoryBrandResponse[]>(await http.get<Envelope<EffectiveCategoryBrandResponse[]>>(`/api/v1/catalog/categories/${seg(categoryId)}/brands`, { signal })),
};

export const adminListingKeys = {
  categoryAttributes: (categoryId: string) => ["admin-listings", "category-attributes", categoryId] as const,
  categoryBrands: (categoryId: string) => ["admin-listings", "category-brands", categoryId] as const,
  detail: (listingId: string) => ["admin-listings", "detail", listingId] as const,
  job: (jobId: string) => ["admin-listings", "job", jobId] as const,
};
