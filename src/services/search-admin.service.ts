import { http } from "@/lib/api/client";
import type { SearchHealth } from "@/api/types/search-health";

/** search-discovery AdminSearchAnalyticsController: searches that returned no listings ("searched but not found"). */
export interface ZeroResultQuery {
  queryText: string;
  searchCount: number;
  firstSeenAtUtc: string;
  lastSeenAtUtc: string;
}
export interface ZeroResultReport {
  items: ZeroResultQuery[];
  totalTrackedQueries: number;
  totalZeroResultSearches: number;
}

/** search-discovery admin routes (gateway /api/v1/admin/search/{**catch-all}). */
export const searchAdminService = {
  health: (signal?: AbortSignal) => http.get<SearchHealth>("/api/v1/admin/search/health", { signal }),
  /** days ≥ 1, limit 1–200 (server clamps). */
  zeroResults: (days: number, limit: number, signal?: AbortSignal) =>
    http.get<ZeroResultReport>("/api/v1/admin/search/analytics/zero-results", { signal, query: { days, limit } }),
};
