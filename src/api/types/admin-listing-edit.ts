/** E9 admin listing management (catalog-listing AdminListingDtos.cs @404ebbe, v1.4). Envelope-wrapped responses. */

export interface AdminListingVersionDto {
  listingVersionId: string;
  versionNumber: number;
  status: string;
  requiresPhysicalInspection: boolean;
  categoryId: string;
  title: string;
  description: string | null;
  /** BE-1: ordered key features (all values). Older API versions omit it. */
  keyFeatures?: string[];
  pricingMode: string;
  currency: string;
  basePrice: number;
  /** v1.4 L4: display-only "was" price; must be above basePrice. */
  compareAtPrice?: number | null;
  minOrderQty?: number | null;
  weightPerUnitKg?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  /** null = legacy record; the server treats it as true. */
  selfCollectionEligible?: boolean | null;
  deliveryEligible?: boolean | null;
  /** Private: shown to admins only, max 500. */
  collectionInstructions?: string | null;
  brandId: string | null;
  conditionId: string | null;
  gradeId: string | null;
  quantityUnitId: string | null;
  location: { countryCode: string | null; stateOrEmirate: string | null; city: string | null } | null;
}

export interface AdminListingInventoryDto {
  listingId: string;
  onHandQuantity: number;
  reservedQuantity: number;
  sellableQuantity: number;
  quantityUnitId: string | null;
  rowVersion: string | null;
}

/** ListingAttributeValueResponse: select values are attribute option ids. */
export interface AdminListingAttributeValueDto {
  attributeDefinitionId: string;
  dataType: string;
  values: string[];
}

export interface AdminListingMediaItemDto {
  listingVersionMediaId: string;
  fileAssetId: string;
  mediaType: string;
  displayOrder: number;
  isPrimary: boolean;
  documentType: string | null;
}

/** CL079 (23 Dec): every part optional. Omitted/null on PATCH keeps the saved location; all three "" clears it. */
export interface AdminListingLocation {
  countryCode?: string | null;
  stateOrEmirate?: string | null;
  city?: string | null;
}

/** AdminListingMediaEditDto. New images are LISTING_IMAGE files the admin uploaded. */
export interface AdminListingMediaEdit {
  addImages?: { fileAssetId: string; isPrimary: boolean }[];
  removeFileAssetIds?: string[];
  reorderFileAssetIds?: string[];
  primaryFileAssetId?: string;
}

export interface AdminListingAuditLogDto {
  auditId: string;
  adminUserId: string;
  listingId: string;
  sellerId: string;
  action: string;
  reason: string;
  changedFieldsJson: string;
  draftVersionId: string | null;
  publishedVersionId: string | null;
  correlationId: string | null;
  bulkJobId: string | null;
  occurredAtUtc: string;
}

export interface AdminListingDetailResponse {
  listingId: string;
  sellerId: string;
  listingNumber: string;
  status: string;
  currentDraftVersionId: string | null;
  publishedVersionId: string | null;
  expiresAtUtc: string | null;
  createdAtUtc: string;
  updatedAtUtc: string | null;
  publishedAtUtc: string | null;
  rowVersion: string;
  currentDraftVersion: AdminListingVersionDto | null;
  publishedVersion: AdminListingVersionDto | null;
  inventory: AdminListingInventoryDto | null;
  attributes: AdminListingAttributeValueDto[];
  media: AdminListingMediaItemDto[];
  auditHistory: AdminListingAuditLogDto[];
  allowedOperations: string[];
}

/** Target statuses the server accepts: ACTIVE (= PUBLISHED), PAUSED (= SUSPENDED), ARCHIVED. */
export type AdminListingTargetStatus = "ACTIVE" | "PAUSED" | "ARCHIVED";

/** Only the fields being changed are sent: an omitted field stays as it is. */
export interface AdminEditListingRequest {
  title?: string;
  description?: string | null;
  /** BE-1: the whole ordered list when it changed; omitted = unchanged, [] clears. */
  keyFeatures?: string[];
  categoryId?: string;
  brandId?: string | null;
  conditionId?: string | null;
  gradeId?: string | null;
  quantityUnitId?: string | null;
  price?: number;
  compareAtPrice?: number | null;
  minOrderQty?: number | null;
  weightPerUnitKg?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  selfCollectionEligible?: boolean | null;
  deliveryEligible?: boolean | null;
  collectionInstructions?: string | null;
  stockQuantity?: number;
  location?: AdminListingLocation | null;
  expiresAtUtc?: string | null;
  attributes?: { attributeDefinitionId: string; values: string[] }[];
  media?: AdminListingMediaEdit;
  status?: AdminListingTargetStatus;
  publishIfEligible?: boolean;
  reason: string;
  rowVersion: string;
}

export type AdminEditResultingState = "DRAFT_SAVED" | "APPROVAL_REQUIRED" | "PUBLICATION_REQUIRED" | "PUBLISHED_ACTIVE" | "PAUSED" | "ARCHIVED";

export interface AdminEditListingResponse {
  listingId: string;
  status: string;
  resultingState: AdminEditResultingState | string;
  resultingStateMessage: string;
  draftVersionId: string | null;
  publishedVersionId: string | null;
  rowVersion: string;
  auditId: string | null;
  allowedOperations: string[];
  /** FE18-01 (AdminListingDtos.cs at fdb3043a): a committed edit can still fail to publish. */
  versionId?: string | null;
  validationErrors?: string[];
  publicationBlockers?: string[];
  editCommitted?: boolean;
  publishAttempted?: boolean;
  publishSucceeded?: boolean;
  publishFailureCode?: string | null;
  publishFailureMessage?: string | null;
}

/** FE18-01 bulk row outcome (BulkListingOperationDtos.cs). outcome: done | skipped | failed. */
export interface BulkListingItemOutcome {
  listingId: string;
  versionId: string | null;
  outcome: "done" | "skipped" | "failed" | string;
  code: string | null;
  message: string | null;
  rowVersion: string | null;
  fieldErrors: Record<string, string> | null;
}

/** POST /api/v1/admin/listings/moderation/bulk-decide (catalog:listings:approve, X-Idempotency-Key required, max 1000). */
export interface AdminBulkModerationRequest {
  action: "APPROVE" | "REJECT" | "REQUEST_CHANGES";
  reason: string | null;
  notes: string | null;
  publishIfEligible: boolean;
  items: { listingId: string; versionId: string; rowVersion?: string | null }[];
}
export interface AdminBulkModerationOutcome extends BulkListingItemOutcome {
  publicationEligible: boolean;
  published: boolean;
  publicationBlockers: string[];
}
export interface AdminBulkModerationResponse {
  jobId: string;
  action: string;
  totalRequested: number;
  succeededCount: number;
  skippedCount: number;
  failedCount: number;
  items: AdminBulkModerationOutcome[];
}

/** FE19-08: POST /api/v1/admin/listings/moderation/bulk-publish (catalog:listings:publish, X-Idempotency-Key required, 1–1000 items).
 * Publishes approved, unpublished versions only; the server checks every publication gate per row. */
export interface AdminBulkPublishRequest {
  items: { listingId: string; versionId: string; rowVersion?: string | null }[];
}
export interface AdminBulkPublishOutcome extends BulkListingItemOutcome {
  publicationEligible: boolean;
  published: boolean;
  publicationBlockers: string[];
}
export interface AdminBulkPublishResponse {
  jobId: string;
  totalRequested: number;
  succeededCount: number;
  skippedCount: number;
  failedCount: number;
  items: AdminBulkPublishOutcome[];
}

/** POST /api/v1/admin/listings/bulk-edit-rows (catalog:listings:edit). Preview (dryRun) then confirm with previewToken. */
export interface AdminBulkEditRowsRequest {
  dryRun: boolean;
  previewToken: string | null;
  reason: string;
  publishIfEligible: boolean;
  rows: { listingId: string; rowVersion: string | null; changes: Partial<AdminEditListingRequest> }[];
}
export interface AdminBulkEditRowOutcome extends BulkListingItemOutcome {
  resultingState: string | null;
  publicationBlockers: string[];
}
export interface AdminBulkEditRowsResponse {
  jobId: string;
  dryRun: boolean;
  previewToken: string | null;
  totalRequested: number;
  succeededCount: number;
  skippedCount: number;
  failedCount: number;
  items: AdminBulkEditRowOutcome[];
}

/** POST /api/v1/admin/listings/export (catalog:listings:view). JSON, not a file: the sheet is built in the browser. */
export interface AdminListingExportResponse {
  exportedAtUtc: string;
  totalCount: number;
  items: AdminListingDetailResponse[];
  categorySchemas: Record<string, { categoryId: string; categoryName: string; schema: unknown }> | null;
}

/** GET /api/v1/admin/listings/precision-corrections/preview (read-only). */
export interface PrecisionCorrectionPreview {
  totalInspected: number;
  affectedCount: number;
  items: Record<string, unknown>[];
}

/** Exactly one price operation. */
export interface AdminBulkPriceChange {
  setPrice?: number;
  increasePct?: number;
  decreasePct?: number;
  increaseAmount?: number;
  decreaseAmount?: number;
}
export type AdminBulkPriceOp = keyof AdminBulkPriceChange;

export interface AdminBulkChanges {
  price?: AdminBulkPriceChange;
  /** Present = change it; omitted = keep each listing's own. */
  categoryId?: string;
  brandId?: string;
  /** v1.4 L2: no automatic conversion — every listing needs reviewed values in unitAdjustments. */
  quantityUnitId?: string;
  unitAdjustments?: AdminBulkUnitAdjustment[];
  /** v1.4 L3: sent together where both change; null clears (subject to category rules). */
  conditionId?: string | null;
  gradeId?: string | null;
  /** v1.4 L4: null removes. */
  compareAtPrice?: number | null;
  minOrderQty?: number | null;
  selfCollectionEligible?: boolean;
  deliveryEligible?: boolean;
  stockQuantity?: number;
  status?: AdminListingTargetStatus;
}

export interface AdminBulkUnitAdjustment {
  listingId: string;
  basePrice?: number;
  stockQuantity?: number;
  minOrderQty?: number;
}

export interface AdminBulkPreviewRequest {
  listingIds: string[];
  changes: AdminBulkChanges;
  reason: string;
  dryRun: true;
}
/** Execution sends only the frozen preview: never a new selection or new changes. */
export interface AdminBulkExecuteRequest {
  previewToken: string;
  reason: string;
  dryRun: false;
}

export interface AdminBulkPreviewItemDto {
  listingId: string;
  title: string;
  oldPrice: number | null;
  newPrice: number | null;
  oldCompareAtPrice?: number | null;
  newCompareAtPrice?: number | null;
  oldMinOrderQty?: number | null;
  newMinOrderQty?: number | null;
  oldQuantityUnitId?: string | null;
  oldQuantityUnitName?: string | null;
  newQuantityUnitId?: string | null;
  newQuantityUnitName?: string | null;
  oldConditionId?: string | null;
  oldConditionName?: string | null;
  newConditionId?: string | null;
  newConditionName?: string | null;
  oldGradeId?: string | null;
  oldGradeName?: string | null;
  newGradeId?: string | null;
  newGradeName?: string | null;
  oldCategoryId: string | null;
  newCategoryId: string | null;
  oldBrandId: string | null;
  newBrandId: string | null;
  oldStockQuantity: number | null;
  newStockQuantity: number | null;
  oldStatus: string | null;
  newStatus: string | null;
  rowVersion: string;
  requiredState: string | null;
  canUpdate: boolean;
  blockedReason: string | null;
  validationErrors: { field?: string | null; code?: string | null; message?: string | null }[];
}

export interface AdminBulkUpdateResponse {
  dryRun: boolean;
  previewToken: string | null;
  previewExpiresAtUtc: string | null;
  jobId: string | null;
  jobStatus: string | null;
  totalSelected: number;
  eligibleCount: number;
  blockedCount: number;
  items: AdminBulkPreviewItemDto[];
}

export interface AdminBulkJobItemDto {
  listingId: string;
  sellerId: string;
  status: string;
  errorCode: string | null;
  errorMessage: string | null;
  resultingState: string | null;
  processedAtUtc: string | null;
}

export interface AdminBulkJobStatusResponse {
  jobId: string;
  jobStatus: string;
  reason: string;
  totalSelected: number;
  pendingCount: number;
  processedCount: number;
  successfulCount: number;
  failedCount: number;
  skippedCount: number;
  createdAtUtc: string;
  startedAtUtc: string | null;
  completedAtUtc: string | null;
  page: number;
  pageSize: number;
  items: AdminBulkJobItemDto[];
}
