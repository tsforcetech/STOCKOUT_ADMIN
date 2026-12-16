import * as React from "react";
import { useNavigate } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CheckCircleIcon, PackageIcon, TruckIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { PageHeader } from "@/components/common/page-header";
import { SectionCard, Toolbar, RefreshButton } from "@/components/common/section-card";
import { StatCards } from "@/components/common/stat-cards";
import { EntityCell } from "@/components/common/entity-cell";
import { FilterPills } from "@/components/common/filter-pills";
import { DataTable } from "@/components/tables/data-table";
import { SearchInput } from "@/components/tables/table-toolbar";
import { NativeSelect } from "@/components/ui/input";
import { Notice } from "@/features/listings/shared";
import { useUrlState } from "@/hooks/use-url-state";
import { formatNumber, humanize } from "@/lib/utils/format";
import type { AdminDeliveryListItemDto, AdminDeliveryListQuery } from "@/api/types/admin-delivery";
import { adminDeliveryKeys, adminDeliveryService } from "@/services/admin-delivery.service";
import { formatUtcDateTime } from "@/features/team/utc";
import { StatusPill, deliveryError, methodLabel, providerLabel } from "./shared";
import { SellerCompany } from "@/features/listings/shared";

const FULFILMENT_STATUSES = ["NOT_STARTED", "PREPARING", "READY_FOR_COLLECTION", "IN_TRANSIT", "DELIVERED", "COLLECTED"];
const VIEWS = [
  { value: "all", label: "All" },
  { value: "exceptions", label: "Open exceptions" },
  { value: "reconciliation", label: "Needs reconciliation" },
];

function Summary({ status, view, pick }: { status: string; view: string; pick: (patch: { status?: string; view?: string }) => void }) {
  const q = useQuery({ queryKey: adminDeliveryKeys.summary, queryFn: ({ signal }) => adminDeliveryService.summary(signal) });
  const s = q.data;
  const n = (v: number | undefined) => (v == null ? "—" : formatNumber(v));
  const unavailable = q.error ? deliveryError(q.error) : undefined;
  const attention = (s?.deliveryExceptions ?? 0) + (s?.manualReconciliationRequired ?? 0) + (s?.fareReconciliationPending ?? 0);
  return (
    <div className="space-y-2">
      <StatCards
        items={[
          { onClick: () => pick({ status: "PREPARING", view: "all" }), active: status === "PREPARING", label: "Being prepared", value: n(s?.pendingPreparation), hint: `${n(s?.readyForCollection)} ready for collection`, loading: q.isLoading, unavailable, icon: <PackageIcon /> },
          { onClick: () => pick({ status: "IN_TRANSIT", view: "all" }), active: status === "IN_TRANSIT", label: "On the way", value: n((s?.inTransit ?? 0) + (s?.driverAssigned ?? 0) + (s?.awaitingDriver ?? 0)), hint: `${n(s?.inTransit)} in transit`, loading: q.isLoading, unavailable, icon: <TruckIcon /> },
          { onClick: () => pick({ status: "DELIVERED", view: "all" }), active: status === "DELIVERED", label: "Delivered", value: n(s?.delivered), hint: `${n(s?.cancelled)} cancelled`, loading: q.isLoading, unavailable, icon: <CheckCircleIcon /> },
          {
            onClick: () => pick({ status: "", view: "exceptions" }),
            active: view === "exceptions",
            label: "Needs attention",
            value: n(attention),
            hint: `${n(s?.deliveryExceptions)} exceptions · ${n(s?.manualReconciliationRequired)} reconciliation`,
            hintTone: attention ? "danger" : "muted",
            loading: q.isLoading,
            unavailable,
            icon: <WarningCircleIcon />,
          },
        ]}
      />
      {s && <p className="text-xs text-muted-foreground">Counts as of {formatUtcDateTime(s.evaluatedAtUtc)}.</p>}
    </div>
  );
}

export default function DeliveriesPage() {
  const navigate = useNavigate();
  const [state, setState] = useUrlState({ page: 1, pageSize: 20, orderRef: "", method: "", status: "", view: "all" });
  const query = React.useMemo<AdminDeliveryListQuery>(
    () => ({
      page: state.page,
      pageSize: state.pageSize,
      orderRef: state.orderRef,
      fulfillmentMode: state.method,
      fulfillmentStatus: state.status,
      hasException: state.view === "exceptions" || undefined,
      requiresManualReconciliation: state.view === "reconciliation" || undefined,
    }),
    [state.page, state.pageSize, state.orderRef, state.method, state.status, state.view],
  );
  const q = useQuery({ queryKey: adminDeliveryKeys.list(query), queryFn: ({ signal }) => adminDeliveryService.list(query, signal), placeholderData: keepPreviousData });
  const columns = React.useMemo<ColumnDef<AdminDeliveryListItemDto, unknown>[]>(
    () => [
      {
        id: "order",
        header: "Shipment",
        cell: ({ row }) => <EntityCell icon={<TruckIcon />} title={<span className="font-mono">{row.original.subOrderNumber}</span>} subtitle={<SellerCompany orgId={row.original.sellerOrganizationId} fallback={row.original.sellerTradingName ?? "Seller"} />} />,
      },
      { id: "method", header: "Method", cell: ({ row }) => <span className="text-xs">{methodLabel(row.original.fulfillmentMethod)}</span> },
      { id: "status", header: "Fulfilment", cell: ({ row }) => <StatusPill value={row.original.fulfillmentStatus} /> },
      {
        id: "schedule",
        header: "Schedule",
        cell: ({ row }) => {
          const r = row.original;
          const at = r.confirmedDeliveryAppointmentUtc ?? r.confirmedCollectionAppointmentUtc;
          return at ? <span className="text-xs">{formatUtcDateTime(at)}</span> : <StatusPill value={r.scheduleConfirmationStatus} />;
        },
      },
      { id: "provider", header: "Handled by", cell: ({ row }) => <span className="text-xs">{providerLabel(row.original.providerName, row.original.fulfillmentMethod)}</span> },
      {
        id: "attention",
        header: "Attention",
        cell: ({ row }) => {
          const r = row.original;
          const parts = [r.openExceptionCount ? `${r.openExceptionCount} open exception${r.openExceptionCount === 1 ? "" : "s"}` : null, r.requiresManualReconciliation ? "Reconciliation" : null].filter(Boolean);
          return parts.length ? <span className="text-xs text-danger">{parts.join(" · ")}</span> : <span className="text-xs text-muted-foreground">—</span>;
        },
      },
      { id: "updated", header: "Updated", cell: ({ row }) => <span className="text-xs">{formatUtcDateTime(row.original.updatedAtUtc ?? row.original.createdAtUtc)}</span> },
    ],
    [],
  );
  const filtered = !!(query.orderRef || query.fulfillmentMode || query.fulfillmentStatus || state.view !== "all");
  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Deliveries"
        description="Every shipment and collection across orders. Shipments without a carrier booking are delivered manually by the StockOut team."
      />
      <div className="space-y-4">
        <Summary status={state.status} view={state.view} pick={(patch) => setState(patch, { resetPage: true })} />
        <SectionCard>
          <FilterPills label="View" items={VIEWS} value={state.view} onChange={(view) => setState({ view }, { resetPage: true })} className="mb-3" />
          <Toolbar
            left={<SearchInput value={state.orderRef} onChange={(orderRef) => setState({ orderRef }, { resetPage: true })} placeholder="Order or SO number…" label="Search by order" />}
            right={
              <>
                <NativeSelect className="h-[38px] w-44" aria-label="Method" value={state.method} onChange={(e) => setState({ method: e.target.value }, { resetPage: true })}>
                  <option value="">All methods</option>
                  <option value="STOCKOUT_DELIVERY">StockOut delivery</option>
                  <option value="SELF_COLLECTION">Buyer collects</option>
                </NativeSelect>
                <NativeSelect className="h-[38px] w-48" aria-label="Fulfilment status" value={state.status} onChange={(e) => setState({ status: e.target.value }, { resetPage: true })}>
                  <option value="">All statuses</option>
                  {FULFILMENT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {humanize(s)}
                    </option>
                  ))}
                </NativeSelect>
                <RefreshButton onClick={() => void q.refetch()} spinning={q.isFetching} />
              </>
            }
          />
          <DataTable
            caption="Deliveries"
            columns={columns}
            data={q.data?.items ?? []}
            getRowId={(r) => r.subOrderId}
            isLoading={q.isLoading}
            isFetching={q.isFetching && !q.isLoading}
            error={q.error}
            onRetry={() => void q.refetch()}
            onRowClick={(r) => navigate(`/delivery/${r.subOrderId}`)}
            clientSorting={false}
            pagination={{
              page: state.page,
              pageSize: state.pageSize,
              totalCount: q.data?.totalCount ?? 0,
              onPageChange: (page) => setState({ page }),
              onPageSizeChange: (pageSize) => setState({ pageSize, page: 1 }),
            }}
            emptyTitle={filtered ? "No shipments match" : "No shipments yet"}
            emptyDescription={filtered ? "Clear or change the filters to see more." : "Shipments appear here once sellers confirm orders."}
          />
          <Notice className="mt-4">Open a shipment to set its schedule, move it along (preparing, in transit, delivered) and handle delivery exceptions.</Notice>
        </SectionCard>
      </div>
    </>
  );
}
