import { http } from "@/lib/api/client";
import { unwrapData, type Envelope } from "@/lib/api/envelope";
import type { RegisteredUsersPage, RegisteredUsersQuery } from "@/api/types/registered-users";

export const registeredUsersKeys = {
  all: ["admin", "registered-users"] as const,
  list: (q: RegisteredUsersQuery) => [...registeredUsersKeys.all, q] as const,
};

/** All signed-up accounts (identity-access + user-organization). Backend handoff 17 Dec, item 5. */
export const registeredUsersService = {
  list: async (q: RegisteredUsersQuery, signal?: AbortSignal) =>
    unwrapData<RegisteredUsersPage>(
      await http.get<Envelope<RegisteredUsersPage>>("/api/v1/admin/users", {
        query: { search: q.search || undefined, stage: q.stage || undefined, page: q.page, pageSize: q.pageSize },
        signal,
      }),
    ),
};
