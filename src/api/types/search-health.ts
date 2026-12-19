/**
 * GET /api/v1/admin/search/health (FE16, SD009). AdminSearchReindexController.cs — raw body, no envelope.
 * Timestamps come without a zone and are UTC.
 */
export interface SearchHealth {
  lastSuccessfulIndexingAtUtc: string | null;
  latestIndexedPublishedAtUtc: string | null;
  indexedCount: number;
  pendingInboxCount: number;
  oldestPendingInboxCreatedAtUtc: string | null;
  openFailureCount: number;
  terminalFailureCount: number;
}
