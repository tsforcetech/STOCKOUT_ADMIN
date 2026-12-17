import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { EnvelopeSimpleIcon, HourglassIcon, SealCheckIcon, UserCircleDashedIcon, UsersIcon } from "@phosphor-icons/react";
import { PageHeader } from "@/components/common/page-header";
import { StatCards } from "@/components/common/stat-cards";
import { SectionCard, Toolbar, RefreshButton } from "@/components/common/section-card";
import { StatusBadge } from "@/components/common/status-badge";
import { EntityCell } from "@/components/common/entity-cell";
import { ExportButton } from "@/components/common/export-button";
import { FilterPills } from "@/components/common/filter-pills";
import { DataTable } from "@/components/tables/data-table";
import { SearchInput } from "@/components/tables/table-toolbar";
import { Badge, type BadgeTone } from "@/components/ui/misc";
import { Notice } from "@/features/listings/shared";
import { RequirePermission } from "@/lib/auth/guards";
import { useUrlState } from "@/hooks/use-url-state";
import { isApiError } from "@/lib/api/errors";
import { formatDateTime, formatNumber, humanize } from "@/lib/utils/format";
import { downloadCsv, toCsv } from "@/lib/utils/csv";
import { PERMISSIONS as P } from "@/api/types/user-organization";
import type { RegisteredUser, RegistrationStage } from "@/api/types/registered-users";
import { registeredUsersKeys, registeredUsersService } from "@/services/registered-users.service";

/**
 * Registered users: every account that signed up, including people who never finished a buyer or seller profile.
 * Buyers and Sellers only show people who started those profiles; this list shows everyone.
 */

export const STAGES: Array<{ value: RegistrationStage; label: string; tone: BadgeTone }> = [
  { value: "SIGNED_UP", label: "Signed up, not confirmed", tone: "warning" },
  { value: "NO_PROFILE", label: "No profile started", tone: "neutral" },
  { value: "PROFILE_IN_PROGRESS", label: "Profile not finished", tone: "warning" },
  { value: "UNDER_REVIEW", label: "Awaiting review", tone: "info" },
  { value: "APPROVED", label: "Approved", tone: "success" },
  { value: "REJECTED", label: "Rejected", tone: "danger" },
  { value: "SUSPENDED", label: "Suspended", tone: "danger" },
];
const STAGE = Object.fromEntries(STAGES.map((s) => [s.value, s]));

const DEFAULTS = { stage: "", q: "", page: 1, pageSize: 20 };

const nameOf = (u: RegisteredUser) => u.displayName?.trim() || u.email || u.mobileNumber || `User ${u.userId.slice(0, 8).toUpperCase()}`;

/** The backend list isn't deployed yet: the gateway answers 404 (unmatched route) or 501. */
const notBuiltYet = (e: unknown) => isApiError(e) && (e.status === 404 || e.status === 501 || e.code === "unmatched_gateway_route");

function Confirmed({ ok, label }: { ok: boolean; label: string }) {
  return ok ? <span className="text-success">{label} ✓</span> : <span className="text-muted-foreground">{label} not confirmed</span>;
}

function RegisteredUsersContent() {
  const [s, set] = useUrlState(DEFAULTS);
  const query = { search: s.q.trim(), stage: s.stage as RegistrationStage | "", page: s.page, pageSize: s.pageSize };
  const list = useQuery({
    queryKey: registeredUsersKeys.list(query),
    queryFn: ({ signal }) => registeredUsersService.list(query, signal),
    placeholderData: keepPreviousData,
    retry: (n, e) => !notBuiltYet(e) && n < 2,
  });
  const waiting = notBuiltYet(list.error);
  const counts = list.data?.stageCounts ?? {};
  const total = Object.values(counts).reduce<number>((a, b) => a + (b ?? 0), 0);
  const n = (v: number | undefined) => (list.data ? formatNumber(v ?? 0) : undefined);
  const pick = (stage: string) => set({ stage }, { resetPage: true });

  const columns = React.useMemo<ColumnDef<RegisteredUser, unknown>[]>(
    () => [
      {
        id: "name",
        header: "User",
        cell: ({ row }) => <EntityCell icon={<UsersIcon />} title={nameOf(row.original)} subtitle={row.original.email ?? row.original.mobileNumber ?? undefined} />,
      },
      {
        id: "contact",
        header: "Confirmed",
        cell: ({ row }) => (
          <span className="flex flex-col text-xs">
            <Confirmed ok={row.original.emailVerified} label="Email" />
            {row.original.mobileNumber && <Confirmed ok={row.original.mobileVerified} label="Mobile" />}
          </span>
        ),
      },
      {
        id: "stage",
        header: "Stage",
        cell: ({ row }) => {
          const st = STAGE[row.original.stage];
          return <Badge tone={st?.tone ?? "neutral"}>{st?.label ?? humanize(row.original.stage)}</Badge>;
        },
      },
      {
        id: "buyer",
        header: "Buyer profile",
        cell: ({ row }) => {
          const b = row.original.buyer;
          return b ? (
            <Link className="hover:underline" to={`/buyers?open=${b.buyerId}`} onClick={(e) => e.stopPropagation()}>
              <StatusBadge value={b.verificationStatus} />
            </Link>
          ) : (
            <span className="text-muted-foreground">None</span>
          );
        },
      },
      {
        id: "seller",
        header: "Seller account",
        cell: ({ row }) =>
          row.original.sellers.length ? (
            <span className="flex flex-col gap-1">
              {row.original.sellers.map((x) => (
                <Link key={x.sellerId} className="flex items-center gap-1.5 hover:underline" to={`/sellers?open=${x.sellerId}`} onClick={(e) => e.stopPropagation()}>
                  <span className="max-w-40 truncate">{x.displayName || "Unnamed seller"}</span>
                  <StatusBadge value={x.onboardingStatus === "COMPLETED" ? x.verificationStatus : x.onboardingStatus} />
                </Link>
              ))}
            </span>
          ) : (
            <span className="text-muted-foreground">None</span>
          ),
      },
      { id: "account", header: "Account", cell: ({ row }) => <StatusBadge value={row.original.accountStatus} /> },
      { id: "registered", header: "Registered", cell: ({ row }) => formatDateTime(row.original.registeredAtUtc) },
      { id: "login", header: "Last sign-in", cell: ({ row }) => formatDateTime(row.original.lastLoginAtUtc, "Never") },
    ],
    [],
  );

  const exportRows = (rows: RegisteredUser[]) =>
    downloadCsv(
      `registered-users-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(rows, [
        { header: "User ID", value: (u) => u.userId },
        { header: "Name", value: (u) => u.displayName ?? "" },
        { header: "Email", value: (u) => u.email ?? "" },
        { header: "Mobile", value: (u) => u.mobileNumber ?? "" },
        { header: "Email confirmed", value: (u) => (u.emailVerified ? "Yes" : "No") },
        { header: "Mobile confirmed", value: (u) => (u.mobileVerified ? "Yes" : "No") },
        { header: "Stage", value: (u) => STAGE[u.stage]?.label ?? u.stage },
        { header: "Buyer verification", value: (u) => u.buyer?.verificationStatus ?? "" },
        { header: "Seller accounts", value: (u) => u.sellers.map((x) => `${x.displayName ?? x.sellerId} (${x.onboardingStatus}/${x.verificationStatus})`).join("; ") },
        { header: "Account", value: (u) => u.accountStatus },
        { header: "Registered (UTC)", value: (u) => u.registeredAtUtc },
        { header: "Last sign-in (UTC)", value: (u) => u.lastLoginAtUtc ?? "" },
      ]),
    );

  const rows = list.data?.items ?? [];
  return (
    <>
      <PageHeader
        eyebrow="StockOut administration"
        title="Registered users"
        description="Everyone who signed up, finished or not. Buyers and Sellers only show people who started those profiles."
        actions={<ExportButton onExport={() => exportRows(rows)} disabled={!rows.length} />}
      />
      {waiting ? (
        <Notice tone="warning" title="Waiting for the backend">
          The server doesn&apos;t have the &ldquo;all registered users&rdquo; list yet (backend handoff 17 Dec, item 5). This page fills in by itself once it&apos;s
          deployed. Until then, people who started a profile are under <Link className="underline" to="/buyers?tab=all">Buyers</Link> and{" "}
          <Link className="underline" to="/sellers">Sellers</Link>; people who only signed up can&apos;t be listed yet.
        </Notice>
      ) : (
        <>
          <StatCards
            className="mb-4"
            items={[
              { onClick: () => pick(""), active: !s.stage, label: "Registered", value: n(total) ?? "—", hint: "All sign-ups", icon: <UsersIcon />, loading: list.isLoading },
              {
                onClick: () => pick("SIGNED_UP"),
                active: s.stage === "SIGNED_UP",
                label: "Not confirmed",
                value: n(counts.SIGNED_UP) ?? "—",
                hint: "Email or mobile not confirmed",
                icon: <EnvelopeSimpleIcon />,
                loading: list.isLoading,
              },
              {
                onClick: () => pick("PROFILE_IN_PROGRESS"),
                active: s.stage === "PROFILE_IN_PROGRESS" || s.stage === "NO_PROFILE",
                label: "Not finished",
                value: list.data ? formatNumber((counts.NO_PROFILE ?? 0) + (counts.PROFILE_IN_PROGRESS ?? 0)) : "—",
                hint: `${n(counts.NO_PROFILE) ?? "—"} never started a profile`,
                icon: <UserCircleDashedIcon />,
                loading: list.isLoading,
              },
              { onClick: () => pick("UNDER_REVIEW"), active: s.stage === "UNDER_REVIEW", label: "Awaiting review", value: n(counts.UNDER_REVIEW) ?? "—", icon: <HourglassIcon />, loading: list.isLoading },
              { onClick: () => pick("APPROVED"), active: s.stage === "APPROVED", label: "Approved", value: n(counts.APPROVED) ?? "—", hintTone: "success", icon: <SealCheckIcon />, loading: list.isLoading },
            ]}
          />
          <SectionCard>
            <FilterPills
              label="Registration stage"
              value={s.stage}
              onChange={pick}
              items={[{ value: "", label: "All", count: list.data ? total : undefined }, ...STAGES.map((x) => ({ value: x.value, label: x.label, count: list.data ? (counts[x.value] ?? 0) : undefined }))]}
            />
            <div className="pt-3">
              <Toolbar
                left={<SearchInput value={s.q} onChange={(q) => set({ q }, { resetPage: true })} placeholder="Search name, email or mobile..." />}
                right={<RefreshButton onClick={() => list.refetch()} spinning={list.isFetching} />}
              />
              <DataTable
                caption="Registered users"
                columns={columns}
                data={rows}
                getRowId={(u) => u.userId}
                isLoading={list.isLoading}
                isFetching={list.isFetching && !list.isLoading}
                error={list.error}
                onRetry={() => list.refetch()}
                pagination={{
                  page: s.page,
                  pageSize: s.pageSize,
                  totalCount: list.data?.totalCount ?? 0,
                  onPageChange: (page) => set({ page }),
                  onPageSizeChange: (pageSize) => set({ pageSize }, { resetPage: true }),
                }}
                emptyTitle="No users in this view"
                emptyDescription="Try another stage or clear the search."
              />
            </div>
          </SectionCard>
        </>
      )}
    </>
  );
}

export default function RegisteredUsersPage() {
  return (
    <RequirePermission permission={{ anyOf: [P.PLATFORM_USERS_VIEW, P.BUYERS_VIEW, P.SELLERS_VIEW] }}>
      <RegisteredUsersContent />
    </RequirePermission>
  );
}
