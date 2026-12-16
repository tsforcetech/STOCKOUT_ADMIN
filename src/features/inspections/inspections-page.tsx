import * as React from "react";
import {
  CategoryFilter,
  InspectorFilter,
  SellerFilter,
} from "@/components/common/entity-pickers";
import type { ColumnDef } from "@tanstack/react-table";
import { useNavigate } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ArrowRightIcon,
  CheckCircleIcon,
  ClipboardTextIcon,
  HourglassIcon,
  PlusIcon,
  SpinnerGapIcon,
  UserCheckIcon,
  XIcon,
} from "@phosphor-icons/react";
import { PageHeader } from "@/components/common/page-header";
import { StatCards } from "@/components/common/stat-cards";
import {
  SectionCard,
  Toolbar,
  RefreshButton,
  RowAction,
} from "@/components/common/section-card";
import { StatusBadge } from "@/components/common/status-badge";
import { EntityCell } from "@/components/common/entity-cell";
import { ExportButton } from "@/components/common/export-button";
import { FormField } from "@/components/forms/form-field";
import { DataTable } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, NativeSelect } from "@/components/ui/input";
import { RequirePermission } from "@/lib/auth/guards";
import { useAccess } from "@/lib/auth/use-access";
import { useAuth } from "@/lib/auth/auth-context";
import { useUrlState } from "@/hooks/use-url-state";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { PERMISSIONS as P } from "@/api/types/user-organization";
import type {
  AdminListingItem,
  InspectionQueueQuery,
  InspectionResult,
  InspectionStatus,
  InspectionSummaryDto,
} from "@/api/types/catalog-moderation";
import { moderationService } from "@/services/moderation.service";
import { useQuery } from "@tanstack/react-query";
import { inspectionsService } from "@/services/inspections.service";
import { formatNumber, humanize } from "@/lib/utils/format";
import { downloadCsv, toCsv } from "@/lib/utils/csv";
import {
  ApiErrorNotice,
  GUID_RE,
  PersonText,
  dateInputToUtc,
  fmtUtc,
  shortId,
  useSellerNames,
  useUserNames,
} from "@/features/listings/shared";
import { inspectionKeys, useInspectionQueueQuery } from "./queries";

export const STATUSES: InspectionStatus[] = [
  "PENDING",
  "ASSIGNED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
];
const RESULTS: InspectionResult[] = ["PASS", "FAIL", "REINSPECTION_REQUIRED"];
const STATUS_LABEL: Record<InspectionStatus, string> = {
  PENDING: "Pending",
  ASSIGNED: "Assigned",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};
const RESULT_LABEL: Record<InspectionResult, string> = {
  PASS: "Pass",
  FAIL: "Fail",
  REINSPECTION_REQUIRED: "Reinspection required",
};

const DEFAULTS = {
  page: 1,
  pageSize: 20,
  status: "",
  result: "",
  inspector: "",
  from: "",
  to: "",
  seller: "",
  category: "",
};

function useStatusCount(status: InspectionStatus) {
  const q = useInspectionQueueQuery({ status, page: 1, pageSize: 1 });
  return {
    value: formatNumber(q.data?.totalCount),
    loading: q.isLoading,
    unavailable: q.error ? "Unavailable" : undefined,
  };
}

function InspectionsContent() {
  const navigate = useNavigate();
  const { can } = useAccess();
  const { user } = useAuth();
  const [state, setState] = useUrlState(DEFAULTS);
  const [createOpen, setCreateOpen] = React.useState(false);
  const userNames = useUserNames();
  const sellerNames = useSellerNames();

  const query: InspectionQueueQuery = {
    page: state.page,
    pageSize: state.pageSize,
    status: (state.status || undefined) as InspectionStatus | undefined,
    result: (state.result || undefined) as InspectionResult | undefined,
    assignedInspectorUserId: state.inspector || undefined,
    dateFrom: dateInputToUtc(state.from, "start"),
    dateTo: dateInputToUtc(state.to, "end"),
    sellerId: state.seller || undefined,
    categoryId: state.category || undefined,
  };
  const queue = useInspectionQueueQuery(query);
  const items = React.useMemo(() => queue.data?.items ?? [], [queue.data]);
  const hasFilters = Boolean(
    state.status ||
    state.result ||
    state.inspector ||
    state.from ||
    state.to ||
    state.seller ||
    state.category,
  );
  const mine =
    Boolean(user?.userId) &&
    state.inspector.toLowerCase() === user?.userId.toLowerCase();

  const pending = useStatusCount("PENDING");
  const assigned = useStatusCount("ASSIGNED");
  const inProgress = useStatusCount("IN_PROGRESS");
  const completed = useStatusCount("COMPLETED");

  const columns = React.useMemo<ColumnDef<InspectionSummaryDto, unknown>[]>(
    () => [
      {
        id: "inspection",
        header: "Inspection",
        cell: ({ row }) => (
          <EntityCell
            icon={<ClipboardTextIcon />}
            title={row.original.inspectionNo}
            subtitle={`${row.original.listingTitle ?? `Listing ${shortId(row.original.listingId)}`}${row.original.reinspectionOfInspectionId ? " · re-inspection" : ""}`}
          />
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge value={row.original.status} />,
      },
      {
        id: "result",
        header: "Result",
        cell: ({ row }) => <StatusBadge value={row.original.result} />,
      },
      {
        id: "inspector",
        header: "Inspector",
        cell: ({ row }) =>
          row.original.assignedInspectorUserId ? (
            <PersonText
              id={row.original.assignedInspectorUserId}
              names={userNames}
            />
          ) : (
            <span className="text-muted-foreground">Unassigned</span>
          ),
      },
      {
        id: "seller",
        header: "Seller",
        cell: ({ row }) => (
          <PersonText id={row.original.sellerId} names={sellerNames} />
        ),
      },
      {
        id: "created",
        header: "Created",
        cell: ({ row }) => fmtUtc(row.original.createdAtUtc),
      },
      {
        id: "progress",
        header: "Last milestone",
        cell: ({ row }) => {
          const i = row.original;
          if (i.completedAtUtc) return `Completed ${fmtUtc(i.completedAtUtc)}`;
          if (i.cancelledAtUtc) return `Cancelled ${fmtUtc(i.cancelledAtUtc)}`;
          if (i.startedAtUtc) return `Started ${fmtUtc(i.startedAtUtc)}`;
          if (i.assignedAtUtc) return `Assigned ${fmtUtc(i.assignedAtUtc)}`;
          return "—";
        },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <RowAction
              label="Open inspection"
              onClick={() =>
                navigate(`/inspections/${row.original.inspectionId}`)
              }
            >
              <ArrowRightIcon />
            </RowAction>
          </div>
        ),
      },
    ],
    [navigate, userNames, sellerNames],
  );

  const exportRows = () =>
    downloadCsv(
      `inspections-page-${state.page}-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(items, [
        { header: "Inspection ID", value: (i) => i.inspectionId },
        { header: "Inspection No", value: (i) => i.inspectionNo },
        { header: "Listing ID", value: (i) => i.listingId },
        { header: "Version ID", value: (i) => i.listingVersionId },
        { header: "Listing title", value: (i) => i.listingTitle },
        { header: "Seller ID", value: (i) => i.sellerId },
        { header: "Status", value: (i) => i.status },
        { header: "Result", value: (i) => i.result },
        {
          header: "Inspector user ID",
          value: (i) => i.assignedInspectorUserId,
        },
        { header: "Created (UTC)", value: (i) => i.createdAtUtc },
        { header: "Started (UTC)", value: (i) => i.startedAtUtc },
        { header: "Completed (UTC)", value: (i) => i.completedAtUtc },
        { header: "Failure reason", value: (i) => i.failureReasonCode },
      ]),
    );

  return (
    <>
      <PageHeader
        eyebrow="StockOut administration"
        title="Inspections"
        description="Assign, perform and track physical inspections of listings."
        actions={
          <>
            <ExportButton onExport={exportRows} disabled={!items.length} />
            {can(P.INSPECTIONS_OVERRIDE) && (
              <Button
                variant="action"
                size="lg"
                className="h-12 text-base"
                onClick={() => setCreateOpen(true)}
              >
                Create inspection <PlusIcon />
              </Button>
            )}
          </>
        }
      />
      <StatCards
        className="mb-4"
        items={[
          {
            onClick: () => setState({ status: "PENDING" }, { resetPage: true }),
            active: state.status === "PENDING",
            label: "Pending",
            hint: "Waiting for an inspector",
            icon: <HourglassIcon />,
            ...pending,
          },
          {
            onClick: () => setState({ status: "ASSIGNED" }, { resetPage: true }),
            active: state.status === "ASSIGNED",
            label: "Assigned",
            hint: "Inspector assigned, not started",
            icon: <UserCheckIcon />,
            ...assigned,
          },
          {
            onClick: () => setState({ status: "IN_PROGRESS" }, { resetPage: true }),
            active: state.status === "IN_PROGRESS",
            label: "In progress",
            hint: "Being inspected",
            icon: <SpinnerGapIcon />,
            ...inProgress,
          },
          {
            onClick: () => setState({ status: "COMPLETED" }, { resetPage: true }),
            active: state.status === "COMPLETED",
            label: "Completed",
            hint: "All results",
            icon: <CheckCircleIcon />,
            ...completed,
          },
        ]}
      />
      <SectionCard>
        <Toolbar
          left={
            <>
              <NativeSelect
                className="h-[38px] w-full sm:w-44"
                value={state.status}
                onChange={(e) =>
                  setState({ status: e.target.value }, { resetPage: true })
                }
                aria-label="Status"
              >
                <option value="">All statuses</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </NativeSelect>
              <NativeSelect
                className="h-[38px] w-full sm:w-52"
                value={state.result}
                onChange={(e) =>
                  setState({ result: e.target.value }, { resetPage: true })
                }
                aria-label="Result"
              >
                <option value="">All results</option>
                {RESULTS.map((r) => (
                  <option key={r} value={r}>
                    {RESULT_LABEL[r]}
                  </option>
                ))}
              </NativeSelect>
              {user?.userId && (
                <Button
                  variant={mine ? "action" : "secondary"}
                  className="h-[38px]"
                  aria-pressed={mine}
                  onClick={() =>
                    setState(
                      { inspector: mine ? "" : user.userId.toLowerCase() },
                      { resetPage: true },
                    )
                  }
                >
                  <UserCheckIcon /> Assigned to me
                </Button>
              )}
            </>
          }
          right={
            <>
              {hasFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setState(
                      {
                        status: "",
                        result: "",
                        inspector: "",
                        from: "",
                        to: "",
                        seller: "",
                        category: "",
                      },
                      { resetPage: true },
                    )
                  }
                >
                  <XIcon /> Clear filters
                </Button>
              )}
              <RefreshButton
                onClick={() => queue.refetch()}
                spinning={queue.isFetching}
              />
            </>
          }
        />
        <div className="-mt-1 mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-[auto_auto_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <label className="flex items-center gap-2 text-sm">
            <span className="w-24 shrink-0 text-muted-foreground xl:w-auto">
              Created from
            </span>
            <Input
              type="date"
              className="h-[38px] min-w-0 flex-1 xl:w-40 xl:flex-none"
              value={state.from}
              max={state.to || undefined}
              onChange={(e) =>
                setState({ from: e.target.value }, { resetPage: true })
              }
              aria-label="Created from (UTC)"
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="w-24 shrink-0 text-muted-foreground xl:w-auto">
              to
            </span>
            <Input
              type="date"
              className="h-[38px] min-w-0 flex-1 xl:w-40 xl:flex-none"
              value={state.to}
              min={state.from || undefined}
              onChange={(e) =>
                setState({ to: e.target.value }, { resetPage: true })
              }
              aria-label="Created to (UTC)"
            />
          </label>
          {!mine && (
            <InspectorFilter
              className="sm:w-full"
              value={state.inspector}
              onChange={(inspector) =>
                setState({ inspector }, { resetPage: true })
              }
            />
          )}
          <SellerFilter
            className="sm:w-full"
            value={state.seller}
            onChange={(seller) => setState({ seller }, { resetPage: true })}
          />
          <CategoryFilter
            className="sm:w-full"
            value={state.category}
            onChange={(category) => setState({ category }, { resetPage: true })}
          />
        </div>
        <DataTable
          caption="Inspections"
          columns={columns}
          data={items}
          getRowId={(i) => i.inspectionId}
          isLoading={queue.isLoading}
          isFetching={queue.isFetching && !queue.isLoading}
          error={queue.error}
          onRetry={() => queue.refetch()}
          onRowClick={(i) => navigate(`/inspections/${i.inspectionId}`)}
          pagination={{
            page: state.page,
            pageSize: state.pageSize,
            totalCount: queue.data?.totalCount ?? 0,
            onPageChange: (page) => setState({ page }),
            onPageSizeChange: (pageSize) => setState({ pageSize, page: 1 }),
          }}
          emptyTitle={
            hasFilters
              ? "No inspections match these filters"
              : state.page > 1
                ? "No inspections on this page"
                : "No inspections yet"
          }
          emptyDescription={
            state.page > 1 ? (
              <>
                The server reports no rows past the last page.{" "}
                <button
                  type="button"
                  className="underline underline-offset-4"
                  onClick={() => setState({ page: 1 })}
                >
                  Go to page 1
                </button>
              </>
            ) : hasFilters ? (
              "Clear or change the filters to see more."
            ) : (
              "Inspections are created when a moderator approves a listing in a category that requires physical inspection."
            )
          }
        />
      </SectionCard>
      <CreateInspectionDialog open={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}

const createSchema = z.object({
  listingId: z.string().trim().regex(GUID_RE, "Choose a listing."),
  listingVersionId: z
    .string()
    .trim()
    .regex(GUID_RE, "Choose which version to inspect."),
});
type CreateValues = z.infer<typeof createSchema>;

/** Search listings by title or LST number and pick the version to inspect (no IDs to copy). */
function ListingPicker({
  onPick,
  error,
}: {
  onPick: (listingId: string, versionId: string) => void;
  error?: string;
}) {
  const [text, setText] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [picked, setPicked] = React.useState<AdminListingItem | null>(null);
  const [version, setVersion] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  const q = useQuery({
    queryKey: ["admin", "listing-picker", search],
    queryFn: ({ signal }) =>
      moderationService.allListings(
        { page: 1, pageSize: 8, search: search || undefined, sort: undefined },
        signal,
      ),
    enabled: !picked && search.length >= 2,
    retry: false,
  });
  const choose = (l: AdminListingItem | null, v = "") => {
    setPicked(l);
    setVersion(v);
    onPick(l?.listingId ?? "", v);
  };
  if (picked) {
    const versions = [
      picked.currentDraftVersionId && {
        id: picked.currentDraftVersionId,
        label: "Latest submitted / draft version",
      },
      picked.publishedVersionId &&
        picked.publishedVersionId !== picked.currentDraftVersionId && {
          id: picked.publishedVersionId,
          label: "Published version",
        },
    ].filter(Boolean) as { id: string; label: string }[];
    return (
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3 rounded-lg border border-border p-3 text-sm">
          <div className="min-w-0">
            <p className="truncate font-medium text-foreground">
              {picked.title}
            </p>
            <p className="text-xs text-muted-foreground">
              {picked.listingNumber} · {humanize(String(picked.status))}
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => choose(null)}>
            Change
          </Button>
        </div>
        <FormField
          label="Version to inspect"
          htmlFor="create-version"
          required
          error={error}
        >
          <NativeSelect
            id="create-version"
            value={version}
            onChange={(e) => choose(picked, e.target.value)}
          >
            <option value="">
              {versions.length
                ? "Choose a version"
                : "This listing has no version to inspect"}
            </option>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>
    );
  }
  const items = q.data?.items ?? [];
  return (
    <div className="space-y-1">
      <FormField
        label="Listing"
        htmlFor="create-listing"
        required
        error={error}
        hint="Type at least 2 letters of the title, or the LST number."
      >
        <Input
          id="create-listing"
          autoComplete="off"
          placeholder="e.g. PPR pipe or LST-5B9D84DE"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </FormField>
      {search.length >= 2 && (
        <ul
          className="mt-2 max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border"
          aria-label="Matching listings"
        >
          {q.isLoading && (
            <li className="p-3 text-sm text-muted-foreground">Searching…</li>
          )}
          {q.error ? (
            <li className="p-3 text-sm text-danger">
              Couldn&apos;t search listings.
            </li>
          ) : null}
          {!q.isLoading && !q.error && !items.length && (
            <li className="p-3 text-sm text-muted-foreground">
              No listings match.
            </li>
          )}
          {items.map((l) => (
            <li key={l.listingId}>
              <button
                type="button"
                className="w-full cursor-pointer p-3 text-left text-sm hover:bg-surface-muted"
                onClick={() =>
                  choose(
                    l,
                    l.currentDraftVersionId && !l.publishedVersionId
                      ? l.currentDraftVersionId
                      : !l.currentDraftVersionId && l.publishedVersionId
                        ? l.publishedVersionId
                        : "",
                  )
                }
              >
                <span className="block truncate font-medium text-foreground">
                  {l.title}
                </span>
                <span className="text-xs text-muted-foreground">
                  {l.listingNumber} · {humanize(String(l.status))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CreateInspectionDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const form = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: { listingId: "", listingVersionId: "" },
  });
  const mutation = useApiMutation({
    mutationFn: (v: CreateValues) =>
      inspectionsService.create({
        listingId: v.listingId.toLowerCase(),
        listingVersionId: v.listingVersionId.toLowerCase(),
      }),
    toastOnError: false,
    invalidate: [inspectionKeys.queueAll],
    successMessage: (r) => `Inspection ${r.inspectionNo} created.`,
    onSuccess: (r) => {
      form.reset();
      onOpenChange(false);
      navigate(`/inspections/${r.inspectionId}`);
    },
  });
  const submit = form.handleSubmit((v) => mutation.mutate(v));
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}
    >
      <DialogContent
        title="Create inspection"
        description="Find the listing, pick the version, and a pending inspection is created with the checklist for its category."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={mutation.isPending}
              onClick={submit}
            >
              Create inspection
            </Button>
          </>
        }
      >
        <form onSubmit={submit} noValidate className="space-y-4">
          <ListingPicker
            onPick={(listingId, listingVersionId) => {
              form.setValue("listingId", listingId, {
                shouldValidate: !!listingId,
              });
              form.setValue("listingVersionId", listingVersionId, {
                shouldValidate: !!listingVersionId,
              });
            }}
            error={
              form.formState.errors.listingId?.message ||
              form.formState.errors.listingVersionId?.message
            }
          />
          <ApiErrorNotice error={mutation.error} />
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function InspectionsPage() {
  return (
    <RequirePermission permission={P.INSPECTIONS_VIEW}>
      <InspectionsContent />
    </RequirePermission>
  );
}
