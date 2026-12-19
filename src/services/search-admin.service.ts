import { http } from "@/lib/api/client";
import type { SearchHealth } from "@/api/types/search-health";

/** search-discovery admin routes (gateway /api/v1/admin/search/{**catch-all}). */
export const searchAdminService = {
  health: (signal?: AbortSignal) => http.get<SearchHealth>("/api/v1/admin/search/health", { signal }),
};
