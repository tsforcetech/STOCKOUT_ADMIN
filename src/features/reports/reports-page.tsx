import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useQuery } from "@tanstack/react-query";
import { DownloadSimpleIcon, MagnifyingGlassIcon, ListMagnifyingGlassIcon } from "@phosphor-icons/react";
import { PageHeader } from "@/components/common/page-header";
import { SectionCard, Toolbar, RefreshButton } from "@/components/common/section-card";
import { StatCards } from "@/components/common/stat-cards";
import { DataTable } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/input";
import { useUrlState } from "@/hooks/use-url-state";
import { getErrorMessage } from "@/lib/api/errors";
import { formatNumber } from "@/lib/utils/format";
import { formatUtcDateTime } from "@/features/team/utc";
import { searchAdminService, type ZeroResultQuery } from "@/services/search-admin.service";

/**
 * Reports. First report: search demand — what buyers searched for and found nothing (search-discovery records every
 * search with zero results). Counts come from the server as they are; nothing is estimated here.
 */

const PERIODS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
];

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function zeroResultsCsv(rows: ZeroResultQuery[]) {
  const lines = [["Search term", "Times searched", "First searched (UTC)", "Last searched (UTC)"].join(",")];
  for (const r of rows) lines.push([r.queryText, r.searchCount, r.firstSeenAtUtc, r.lastSeenAtUtc].map(csvCell).join(","));
  return lines.join("\n");
}

function download(name: string, text: string) {
  // BOM so Excel reads Arabic search terms correctly.
  const url = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function SearchDemand() {
  const [state, setState] = useUrlState({ days: "30" });
  const days = Number(state.days) || 30;
  const q = useQuery({
    queryKey: ["admin", "search", "zero-results", days],
    queryFn: ({ signal }) => searchAdminService.zeroResults(days, 200, signal),
  });
  const rows = q.data?.items ?? [];
  const unavailable = q.error ? getErrorMessage(q.error) : undefined;
  const top = rows[0];
  const columns = React.useMemo<ColumnDef<ZeroResultQuery, unknown>[]>(
    () => [
      { id: "rank", header: "#", cell: ({ row }) => <span className="text-muted-foreground">{row.index + 1}</span>, enableSorting: false },
      { accessorKey: "queryText", header: "Search term", cell: ({ getValue }) => <span dir="auto" className="font-medium">{String(getValue())}</span> },
      { accessorKey: "searchCount", header: "Times searched", cell: ({ getValue }) => formatNumber(Number(getValue())) },
      { accessorKey: "lastSeenAtUtc", header: "Last searched", cell: ({ getValue }) => formatUtcDateTime(String(getValue())) },
      { accessorKey: "firstSeenAtUtc", header: "First searched", cell: ({ getValue }) => formatUtcDateTime(String(getValue())) },
    ],
    [],
  );
  return (
    <SectionCard>
      <div className="mb-4">
        <h2 className="font-heading text-xl font-bold text-foreground">Searched but not found</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          What buyers searched for when no listing matched. Use it to find sellers for these items, add categories or add search synonyms.
        </p>
      </div>
      <div className="mb-4">
        <StatCards
          items={[
            { label: "Searches with no results", value: q.data ? formatNumber(q.data.totalZeroResultSearches) : "—", loading: q.isLoading, unavailable, icon: <MagnifyingGlassIcon /> },
            { label: "Different search terms", value: q.data ? formatNumber(q.data.totalTrackedQueries) : "—", loading: q.isLoading, unavailable, icon: <ListMagnifyingGlassIcon /> },
            {
              label: "Most wanted, not found",
              value: top ? <span dir="auto">{top.queryText}</span> : "—",
              hint: top ? `${formatNumber(top.searchCount)} searches` : undefined,
              loading: q.isLoading,
              unavailable,
            },
          ]}
        />
      </div>
      <Toolbar
        left={
          <NativeSelect aria-label="Period" value={state.days} onChange={(e) => setState({ days: e.target.value })} className="w-44">
            {PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </NativeSelect>
        }
        right={
          <>
            <RefreshButton onClick={() => void q.refetch()} spinning={q.isFetching} />
            <Button variant="secondary" size="sm" disabled={!rows.length} onClick={() => download(`stockout-searches-not-found-${days}d.csv`, zeroResultsCsv(rows))}>
              <DownloadSimpleIcon /> Download CSV
            </Button>
          </>
        }
      />
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(r) => r.queryText}
        isLoading={q.isLoading}
        isFetching={q.isFetching}
        error={q.error}
        onRetry={() => void q.refetch()}
        emptyTitle="No unmatched searches in this period"
        caption="Searches with no results"
      />
    </SectionCard>
  );
}

export default function ReportsPage() {
  return (
    <>
      <PageHeader
        eyebrow="Insights"
        title="Reports"
        description="Sales, payment, category, seller and buyer reports are added here as their data becomes available. Order, payment, invoice and delivery totals are on their own pages."
      />
      <SearchDemand />
    </>
  );
}
