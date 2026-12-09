import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/misc";
import { FormField } from "@/components/forms/form-field";
import { isApiError } from "@/lib/api/errors";
import { formatMoney, formatNumber, humanize } from "@/lib/utils/format";
import { newId } from "@/lib/utils/id";
import type { AdminBulkChanges, AdminBulkJobStatusResponse, AdminBulkPriceOp, AdminBulkUpdateResponse, AdminListingTargetStatus } from "@/api/types/admin-listing-edit";
import { adminListingKeys, adminListingsService } from "@/services/admin-listings.service";
import { Notice, fmtUtc } from "./shared";
import { listingKeys } from "./queries";
import { listingEditMessage } from "./edit-listing";
import { useBrandsQuery, useCategoriesQuery } from "@/features/catalog/lib/queries";
import { Link } from "react-router";

export const MAX_BULK = 1000;
const JOB_KEY = "stockout.admin.listingBulkJob";

const PRICE_OPS: { value: "" | AdminBulkPriceOp; label: string; unit?: string }[] = [
  { value: "", label: "Don't change price" },
  { value: "setPrice", label: "Set price to", unit: "AED" },
  { value: "increasePct", label: "Increase by %", unit: "%" },
  { value: "decreasePct", label: "Decrease by %", unit: "%" },
  { value: "increaseAmount", label: "Increase by amount", unit: "AED" },
  { value: "decreaseAmount", label: "Decrease by amount", unit: "AED" },
];

/** The last bulk job, kept so its progress survives a page reload. */
export const rememberedJob = {
  get: (): string | null => {
    try {
      return localStorage.getItem(JOB_KEY);
    } catch {
      return null;
    }
  },
  set: (id: string | null) => {
    try {
      if (id) localStorage.setItem(JOB_KEY, id);
      else localStorage.removeItem(JOB_KEY);
    } catch {
      /* storage unavailable: progress just won't survive a reload */
    }
  },
};

const TERMINAL = (s: string | undefined) => !!s && !["QUEUED", "PROCESSING", "PENDING", "RUNNING"].includes(s.toUpperCase());

/** Polls a bulk job (every 3 s, stops when the server reports a terminal status, or after ~10 minutes). */
export function useBulkJob(jobId: string | null) {
  const started = React.useRef(Date.now());
  React.useEffect(() => {
    started.current = Date.now();
  }, [jobId]);
  return useQuery({
    queryKey: adminListingKeys.job(jobId ?? ""),
    queryFn: ({ signal }) => adminListingsService.job(jobId!, 1, 50, signal),
    enabled: !!jobId,
    retry: false,
    refetchInterval: (q) => (TERMINAL(q.state.data?.jobStatus) || Date.now() - started.current > 10 * 60_000 ? false : 3000),
  });
}

export function JobProgress({ job, onDismiss }: { job: AdminBulkJobStatusResponse; onDismiss?: () => void }) {
  const done = TERMINAL(job.jobStatus);
  const failed = job.items.filter((i) => i.errorCode || i.errorMessage || /FAIL|SKIP/i.test(i.status));
  const tone = !done ? "info" : job.failedCount > 0 || job.skippedCount > 0 ? "warning" : "info";
  return (
    <Notice
      tone={tone}
      title={done ? `Bulk edit ${humanize(job.jobStatus).toLowerCase()}` : `Bulk edit ${humanize(job.jobStatus).toLowerCase()}…`}
    >
      <p>
        {formatNumber(job.successfulCount)} updated · {formatNumber(job.failedCount)} failed · {formatNumber(job.skippedCount)} skipped
        {!done ? ` · ${formatNumber(job.pendingCount)} waiting` : ""} of {formatNumber(job.totalSelected)}.
        {job.completedAtUtc ? ` Finished ${fmtUtc(job.completedAtUtc)}.` : ""}
      </p>
      {failed.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs" aria-label="Listings not updated">
          {failed.slice(0, 20).map((i) => (
            <li key={i.listingId}>
              <span className="font-mono">{i.listingId.slice(0, 8)}</span> · {i.errorMessage || humanize(i.errorCode || i.status)}
            </li>
          ))}
        </ul>
      )}
      {done && onDismiss && (
        <Button size="sm" variant="secondary" className="mt-2" onClick={onDismiss}>
          Dismiss
        </Button>
      )}
    </Notice>
  );
}

const num = (v: number | null | undefined) => (v == null ? "—" : formatNumber(v));
const arrow = (a: React.ReactNode, b: React.ReactNode, same: boolean) => (same ? a : <span>{a} → <strong>{b}</strong></span>);

/**
 * E9 bulk edit: choose changes → server preview (dry run, server computes every new value) → apply exactly that
 * preview with a stable idempotency key → follow the job. Never recalculates prices here and never re-sends a selection
 * on apply; a stale or expired preview means previewing again.
 */
export function BulkEditDialog({ listingIds, open, onOpenChange, onStarted }: { listingIds: string[]; open: boolean; onOpenChange: (o: boolean) => void; onStarted: (jobId: string) => void }) {
  const qc = useQueryClient();
  const [op, setOp] = React.useState<"" | AdminBulkPriceOp>("");
  const [amount, setAmount] = React.useState("");
  const [stock, setStock] = React.useState("");
  const [status, setStatus] = React.useState<"" | AdminListingTargetStatus>("");
  const [categoryId, setCategoryId] = React.useState("");
  const [brandId, setBrandId] = React.useState("");
  const categories = useCategoriesQuery({}, open);
  const brands = useBrandsQuery(open);
  const categoryName = (id: string | null | undefined) => (id ? ((categories.data ?? []).find((c) => c.categoryId === id)?.name ?? "Other category") : "—");
  const brandName = (id: string | null | undefined) => (id ? ((brands.data ?? []).find((b) => b.brandId === id)?.name ?? "Other brand") : "—");
  const [reason, setReason] = React.useState("");
  const [preview, setPreview] = React.useState<AdminBulkUpdateResponse | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const execKey = React.useRef("");

  React.useEffect(() => {
    if (open) {
      setOp("");
      setAmount("");
      setStock("");
      setStatus("");
      setCategoryId("");
      setBrandId("");
      setReason("");
      setPreview(null);
      setError(null);
    }
  }, [open]);

  const changes: AdminBulkChanges = {};
  if (op && amount !== "") changes.price = { [op]: Number(amount) };
  if (stock !== "") changes.stockQuantity = Number(stock);
  if (status) changes.status = status;
  if (categoryId) changes.categoryId = categoryId;
  if (brandId) changes.brandId = brandId;
  const amountInvalid = !!op && !(Number(amount) > 0);
  const stockInvalid = stock !== "" && !(Number(stock) >= 0);
  const hasChange = Object.keys(changes).length > 0;
  const tooMany = listingIds.length > MAX_BULK;
  const canPreview = listingIds.length > 0 && !tooMany && hasChange && !amountInvalid && !stockInvalid && !!reason.trim();
  const expired = preview?.previewExpiresAtUtc ? Date.parse(preview.previewExpiresAtUtc) <= Date.now() : false;

  const runPreview = async () => {
    if (!canPreview) return;
    setBusy(true);
    setError(null);
    try {
      const res = await adminListingsService.preview({ listingIds, changes, reason: reason.trim(), dryRun: true });
      setPreview(res);
      execKey.current = `admin_lst_bulk_${newId()}`; // one key per preview, kept across retries of its apply
    } catch (e) {
      setError(listingEditMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!preview?.previewToken || expired) return;
    setBusy(true);
    setError(null);
    try {
      const res = await adminListingsService.execute({ previewToken: preview.previewToken, reason: reason.trim(), dryRun: false }, execKey.current);
      if (res.jobId) {
        rememberedJob.set(res.jobId);
        onStarted(res.jobId);
      }
      await qc.invalidateQueries({ queryKey: listingKeys.all });
      onOpenChange(false);
    } catch (e) {
      setError(listingEditMessage(e));
      // Expired / conflicting preview: it can't be applied any more; the admin must preview again.
      if (isApiError(e) && (e.status === 409 || e.status === 404)) setPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const unit = PRICE_OPS.find((p) => p.value === op)?.unit;

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent
        size="xl"
        title={`Edit ${formatNumber(listingIds.length)} listing${listingIds.length === 1 ? "" : "s"}`}
        description="Preview first: the server works out every new value. Nothing changes until you apply the preview."
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => (preview ? setPreview(null) : onOpenChange(false))}>
              {preview ? "Back" : "Cancel"}
            </Button>
            {preview ? (
              <Button variant="action" loading={busy} disabled={!preview.previewToken || preview.eligibleCount === 0 || expired} onClick={() => void apply()}>
                Apply to {formatNumber(preview.eligibleCount)} listing{preview.eligibleCount === 1 ? "" : "s"}
              </Button>
            ) : (
              <Button variant="action" loading={busy} disabled={!canPreview} onClick={() => void runPreview()}>
                Preview changes
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4">
          {tooMany && <Notice tone="warning">Up to {formatNumber(MAX_BULK)} listings at a time. Select fewer.</Notice>}
          {error && <Notice tone="danger">{error}</Notice>}
          {!preview ? (
            <fieldset disabled={busy} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Price" htmlFor="be-op">
                  <NativeSelect id="be-op" value={op} onChange={(e) => setOp(e.target.value as "" | AdminBulkPriceOp)}>
                    {PRICE_OPS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
                {op && (
                  <FormField label={`Amount (${unit})`} htmlFor="be-amount" error={amount !== "" && amountInvalid ? "Enter a value above zero" : undefined}>
                    <Input id="be-amount" type="number" inputMode="decimal" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  </FormField>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Stock on hand" htmlFor="be-stock" hint="Leave empty to keep each listing's stock." error={stockInvalid ? "Enter zero or more" : undefined}>
                  <Input id="be-stock" type="number" inputMode="decimal" step="any" min="0" value={stock} onChange={(e) => setStock(e.target.value)} />
                </FormField>
                <FormField label="Status" htmlFor="be-status">
                  <NativeSelect id="be-status" value={status} onChange={(e) => setStatus(e.target.value as "" | AdminListingTargetStatus)}>
                    <option value="">Keep as it is</option>
                    <option value="ACTIVE">Active (on sale)</option>
                    <option value="PAUSED">Paused</option>
                    <option value="ARCHIVED">Archived</option>
                  </NativeSelect>
                </FormField>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Category" htmlFor="be-category" hint="Each listing is re-checked against the new category's required details.">
                  <NativeSelect id="be-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} searchPlaceholder="Search categories…">
                    <option value="">Keep each listing's category</option>
                    {(categories.data ?? [])
                      .slice()
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((c) => (
                        <option key={c.categoryId} value={c.categoryId}>
                          {c.name}
                        </option>
                      ))}
                  </NativeSelect>
                </FormField>
                <FormField label="Brand" htmlFor="be-brand">
                  <NativeSelect id="be-brand" value={brandId} onChange={(e) => setBrandId(e.target.value)} searchPlaceholder="Search brands…">
                    <option value="">Keep each listing's brand</option>
                    {(brands.data ?? [])
                      .filter((b) => b.isActive)
                      .slice()
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((b) => (
                        <option key={b.brandId} value={b.brandId}>
                          {b.name}
                        </option>
                      ))}
                  </NativeSelect>
                </FormField>
              </div>
              <FormField label="Reason" htmlFor="be-reason" required hint="Kept in each listing's history; sellers are notified.">
                <Textarea id="be-reason" rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
              </FormField>
            </fieldset>
          ) : (
            <>
              <p className="text-sm">
                <strong>{formatNumber(preview.eligibleCount)}</strong> will change · <strong>{formatNumber(preview.blockedCount)}</strong> can&apos;t be changed · {formatNumber(preview.totalSelected)} selected.
                {preview.previewExpiresAtUtc ? ` Preview valid until ${fmtUtc(preview.previewExpiresAtUtc)}.` : ""}
              </p>
              {expired && <Notice tone="warning">This preview expired. Go back and preview again.</Notice>}
              <div className="max-h-[45dvh] overflow-auto rounded-lg border border-border">
                <table className="w-full text-sm" aria-label="Bulk edit preview">
                  <thead className="sticky top-0 bg-surface-muted text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Listing</th>
                      <th className="px-3 py-2 font-medium">Price</th>
                      <th className="px-3 py-2 font-medium">Category</th>
                      <th className="px-3 py-2 font-medium">Brand</th>
                      <th className="px-3 py-2 font-medium">Stock</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {preview.items.map((i) => (
                      <tr key={i.listingId} className={i.canUpdate ? "" : "text-muted-foreground"}>
                        <td className="max-w-56 truncate px-3 py-2">{i.title || i.listingId}</td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {arrow(i.oldPrice == null ? "—" : formatMoney(i.oldPrice, "AED"), i.newPrice == null ? "—" : formatMoney(i.newPrice, "AED"), i.newPrice == null || i.newPrice === i.oldPrice)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">{arrow(categoryName(i.oldCategoryId), categoryName(i.newCategoryId), !i.newCategoryId || i.newCategoryId === i.oldCategoryId)}</td>
                        <td className="whitespace-nowrap px-3 py-2">{arrow(brandName(i.oldBrandId), brandName(i.newBrandId), !i.newBrandId || i.newBrandId === i.oldBrandId)}</td>
                        <td className="whitespace-nowrap px-3 py-2">{arrow(num(i.oldStockQuantity), num(i.newStockQuantity), i.newStockQuantity == null || i.newStockQuantity === i.oldStockQuantity)}</td>
                        <td className="whitespace-nowrap px-3 py-2">{arrow(humanize(i.oldStatus ?? "—"), humanize(i.newStatus ?? "—"), !i.newStatus || i.newStatus === i.oldStatus)}</td>
                        <td className="px-3 py-2">
                          {i.canUpdate ? (
                            <Badge tone="success">{i.requiredState ? humanize(i.requiredState) : "Will update"}</Badge>
                          ) : (
                            <span className="text-xs text-danger">
                              <BlockedReason item={i} categoryId={i.newCategoryId ?? i.oldCategoryId ?? null} />
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">Price, category and brand changes go through review before buyers see them. Applying uses exactly this preview. Unit, condition, details and photos are changed one listing at a time (pencil icon).</p>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Category set-up problems the admin can fix in Catalog: explain them and link to the right tab. */
const CATEGORY_FIXES: Record<string, { text: string; tab: string }> = {
  UNIT_NOT_ALLOWED: { text: "The category has no units set up (or not this listing's unit). Add the unit to the category, then preview again.", tab: "units" },
  UNIT_REQUIRED_FOR_QUANTITY: { text: "The listing has a quantity but no unit. Set its unit with the pencil icon.", tab: "" },
  BRAND_NOT_ALLOWED: { text: "The brand isn't allowed in this category. Add it to the category's brands, or pick another brand.", tab: "brands" },
};

export function BlockedReason({ item, categoryId }: { item: AdminBulkUpdateResponse["items"][number]; categoryId: string | null }) {
  const fixes = item.validationErrors.map((v) => ({ v, fix: v.code ? CATEGORY_FIXES[v.code] : undefined }));
  return (
    <>
      {fixes.length === 0 ? (item.blockedReason || "Can't be changed") : null}
      {fixes.map(({ v, fix }, n) => (
        <span key={n} className="block">
          {fix ? fix.text : v.message || v.code}
          {fix?.tab && categoryId && (
            <>
              {" "}
              <Link to={`/catalog/categories/${categoryId}?tab=${fix.tab}`} target="_blank" className="underline">
                Open category {fix.tab}
              </Link>
            </>
          )}
        </span>
      ))}
    </>
  );
}
