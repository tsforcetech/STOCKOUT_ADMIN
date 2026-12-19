import { useQuery } from "@tanstack/react-query";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { Badge, Skeleton } from "@/components/ui/misc";
import { ErrorState } from "@/components/feedback/states";
import { RefreshButton } from "@/components/common/section-card";
import { isApiError } from "@/lib/api/errors";
import { formatUtcDateTime } from "@/features/team/utc";
import { searchAdminService } from "@/services/search-admin.service";
import { assessSearchHealth } from "./search-health";

const TONE = { ok: "success", warning: "warning", danger: "danger", unknown: undefined } as const;

/** FE16 SR04: index freshness and queue/failure counters from GET /api/v1/admin/search/health. Read-only. */
export function SearchHealthCard() {
  const q = useQuery({ queryKey: ["admin", "search", "health"], queryFn: ({ signal }) => searchAdminService.health(signal), refetchInterval: 60_000 });
  const h = q.data;
  const a = assessSearchHealth(h);
  const forbidden = isApiError(q.error) && q.error.status === 403;
  return (
    <section className="overflow-hidden rounded-xl bg-surface" aria-label="Search index" data-testid="search-health-card">
      <header className="flex items-center gap-3 border-b border-border px-5 py-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-ink text-ink-foreground">
          <MagnifyingGlassIcon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-lg font-bold leading-6 text-foreground">Search index</h2>
          <p className="text-xs text-muted-foreground">How fresh the marketplace search is. Updates every minute.</p>
        </div>
        {h && <Badge tone={TONE[a.tone]}>{a.label}</Badge>}
        <RefreshButton onClick={() => void q.refetch()} spinning={q.isFetching} />
      </header>
      {q.isLoading && (
        <div className="space-y-2 p-5" aria-hidden>
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      )}
      {forbidden && <p className="p-5 text-sm text-muted-foreground">You don't have permission to view search health.</p>}
      {q.error && !forbidden && <ErrorState error={q.error} onRetry={() => q.refetch()} title="Search health is unknown right now" />}
      {h && (
        <div className="space-y-4 p-5">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <Item label="Last successful indexing">{formatUtcDateTime(h.lastSuccessfulIndexingAtUtc, "Unknown")}</Item>
            <Item label="Newest listing in search">{formatUtcDateTime(h.latestIndexedPublishedAtUtc, "Unknown")}</Item>
            <Item label="Listings in search">{h.indexedCount.toLocaleString()}</Item>
            <Item label="Updates waiting">
              {h.pendingInboxCount.toLocaleString()}
              {h.pendingInboxCount > 0 && h.oldestPendingInboxCreatedAtUtc && <span className="block text-xs text-muted-foreground">oldest {formatUtcDateTime(h.oldestPendingInboxCreatedAtUtc)}</span>}
            </Item>
            <Item label="Failed, retrying">{h.openFailureCount.toLocaleString()}</Item>
            <Item label="Failed permanently">{h.terminalFailureCount.toLocaleString()}</Item>
          </dl>
          {a.reasons.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm text-foreground" data-testid="search-health-reasons">
              {a.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 tabular-nums text-foreground">{children}</dd>
    </div>
  );
}
