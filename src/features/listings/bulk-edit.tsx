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
import type { AdminBulkChanges, AdminBulkJobStatusResponse, AdminBulkPriceOp, AdminBulkUnitAdjustment, AdminBulkUpdateResponse, AdminListingTargetStatus } from "@/api/types/admin-listing-edit";
import { adminListingKeys, adminListingsService } from "@/services/admin-listings.service";
import { Notice, fmtUtc } from "./shared";
import { listingKeys } from "./queries";
import { LISTING_EDIT_MESSAGES, listingEditMessage } from "./edit-listing";
import { useBrandsQuery, useCategoriesQuery, useConditionGradesQuery, useConditionsQuery, useUnitsQuery } from "@/features/catalog/lib/queries";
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
/** "" keep · "clear" remove · "set" use the value. */
type NullableMode = "" | "set" | "clear";
const CLEAR = "__clear__";

export function BulkEditDialog({
  listingIds,
  listings = [],
  open,
  onOpenChange,
  onStarted,
}: {
  listingIds: string[];
  /** Titles for the per-listing unit-change values; ids alone still work. */
  listings?: { listingId: string; title: string; listingNumber?: string }[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onStarted: (jobId: string) => void;
}) {
  const qc = useQueryClient();
  const [op, setOp] = React.useState<"" | AdminBulkPriceOp>("");
  const [amount, setAmount] = React.useState("");
  const [stock, setStock] = React.useState("");
  const [status, setStatus] = React.useState<"" | AdminListingTargetStatus>("");
  const [categoryId, setCategoryId] = React.useState("");
  const [brandId, setBrandId] = React.useState("");
  const [unitId, setUnitId] = React.useState("");
  const [adjust, setAdjust] = React.useState<Record<string, { price: string; stock: string; moq: string }>>({});
  const [conditionId, setConditionId] = React.useState("");
  const [gradeId, setGradeId] = React.useState("");
  const [compareMode, setCompareMode] = React.useState<NullableMode>("");
  const [compareAt, setCompareAt] = React.useState("");
  const [moqMode, setMoqMode] = React.useState<NullableMode>("");
  const [moq, setMoq] = React.useState("");
  const [delivery, setDelivery] = React.useState<"" | "yes" | "no">("");
  const [collection, setCollection] = React.useState<"" | "yes" | "no">("");
  const units = useUnitsQuery(open);
  const conditions = useConditionsQuery(open);
  const grades = useConditionGradesQuery(conditionId && conditionId !== CLEAR ? conditionId : "", open && !!conditionId && conditionId !== CLEAR);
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
      setUnitId("");
      setAdjust({});
      setConditionId("");
      setGradeId("");
      setCompareMode("");
      setCompareAt("");
      setMoqMode("");
      setMoq("");
      setDelivery("");
      setCollection("");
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
  // L2: a unit change carries reviewed values for every listing; nothing is converted.
  const adjustments: AdminBulkUnitAdjustment[] = listingIds.map((id) => {
    const a = adjust[id] ?? { price: "", stock: "", moq: "" };
    const row: AdminBulkUnitAdjustment = { listingId: id };
    if (a.price !== "") row.basePrice = Number(a.price);
    if (a.stock !== "") row.stockQuantity = Number(a.stock);
    if (a.moq !== "") row.minOrderQty = Number(a.moq);
    return row;
  });
  if (unitId) {
    changes.quantityUnitId = unitId;
    changes.unitAdjustments = adjustments;
  }
  const adjustMissing = !!unitId && adjustments.some((a) => a.basePrice == null || a.stockQuantity == null);
  const adjustInvalid = !!unitId && adjustments.some((a) => (a.basePrice != null && !(a.basePrice > 0)) || (a.stockQuantity != null && !(a.stockQuantity >= 0)) || (a.minOrderQty != null && !(a.minOrderQty > 0)));
  // L3: condition and grade go together; clearing the condition clears the grade.
  if (conditionId) {
    changes.conditionId = conditionId === CLEAR ? null : conditionId;
    changes.gradeId = conditionId === CLEAR || !gradeId || gradeId === CLEAR ? null : gradeId;
  } else if (gradeId) changes.gradeId = gradeId === CLEAR ? null : gradeId;
  // L4
  if (compareMode === "clear") changes.compareAtPrice = null;
  if (compareMode === "set" && compareAt !== "") changes.compareAtPrice = Number(compareAt);
  if (moqMode === "clear") changes.minOrderQty = null;
  if (moqMode === "set" && moq !== "") changes.minOrderQty = Number(moq);
  if (delivery) changes.deliveryEligible = delivery === "yes";
  if (collection) changes.selfCollectionEligible = collection === "yes";
  const compareInvalid = compareMode === "set" && !(Number(compareAt) > 0);
  const moqInvalid = moqMode === "set" && !(Number(moq) > 0);
  const noMode = delivery === "no" && collection === "no";
  const amountInvalid = !!op && !(Number(amount) > 0);
  const stockInvalid = stock !== "" && !(Number(stock) >= 0);
  const hasChange = Object.keys(changes).length > 0;
  const tooMany = listingIds.length > MAX_BULK;
  const canPreview =
    listingIds.length > 0 && !tooMany && hasChange && !amountInvalid && !stockInvalid && !adjustMissing && !adjustInvalid && !compareInvalid && !moqInvalid && !noMode && !!reason.trim();
  const titleOf = (id: string) => listings.find((l) => l.listingId === id);
  const unitName = (id: string) => units.data?.find((u) => u.unitId === id);
  const setAdj = (id: string, k: "price" | "stock" | "moq", v: string) => setAdjust((m) => ({ ...m, [id]: { ...(m[id] ?? { price: "", stock: "", moq: "" }), [k]: v } }));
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
  const showOther = !!(unitId || conditionId || gradeId || compareMode || moqMode);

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
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Condition" htmlFor="be-condition">
                  <NativeSelect id="be-condition" value={conditionId} onChange={(e) => (setConditionId(e.target.value), setGradeId(""))}>
                    <option value="">Keep each listing&apos;s condition</option>
                    <option value={CLEAR}>Remove condition</option>
                    {(conditions.data ?? [])
                      .filter((c) => c.isActive)
                      .sort((a, b) => a.displayOrder - b.displayOrder)
                      .map((c) => (
                        <option key={c.conditionId} value={c.conditionId}>
                          {c.name}
                        </option>
                      ))}
                  </NativeSelect>
                </FormField>
                <FormField label="Grade" htmlFor="be-grade" hint={conditionId && conditionId !== CLEAR ? "Grades of the chosen condition." : "Pick a condition first to choose its grade."}>
                  <NativeSelect id="be-grade" value={gradeId} onChange={(e) => setGradeId(e.target.value)} disabled={!conditionId || conditionId === CLEAR}>
                    <option value="">{conditionId && conditionId !== CLEAR ? "No grade" : "Keep each listing's grade"}</option>
                    {(grades.data ?? [])
                      .filter((g) => g.isActive)
                      .sort((a, b) => a.displayOrder - b.displayOrder)
                      .map((g) => (
                        <option key={g.gradeId} value={g.gradeId}>
                          {g.name}
                        </option>
                      ))}
                  </NativeSelect>
                </FormField>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid grid-cols-[1fr_8rem] items-start gap-2">
                  <FormField label="Compare-at price" htmlFor="be-compare-mode" hint="Shown crossed out; must be above each listing's price.">
                    <NativeSelect id="be-compare-mode" value={compareMode} onChange={(e) => setCompareMode(e.target.value as NullableMode)}>
                      <option value="">Keep as it is</option>
                      <option value="set">Set to</option>
                      <option value="clear">Remove</option>
                    </NativeSelect>
                  </FormField>
                  {compareMode === "set" && (
                    <FormField label="AED" htmlFor="be-compare" error={compareAt !== "" && compareInvalid ? "Above zero" : undefined}>
                      <Input id="be-compare" type="number" inputMode="decimal" step="0.01" min="0" value={compareAt} onChange={(e) => setCompareAt(e.target.value)} />
                    </FormField>
                  )}
                </div>
                <div className="grid grid-cols-[1fr_8rem] items-start gap-2">
                  <FormField label="Minimum order" htmlFor="be-moq-mode" hint="In each listing's own unit.">
                    <NativeSelect id="be-moq-mode" value={moqMode} onChange={(e) => setMoqMode(e.target.value as NullableMode)}>
                      <option value="">Keep as it is</option>
                      <option value="set">Set to</option>
                      <option value="clear">Remove minimum</option>
                    </NativeSelect>
                  </FormField>
                  {moqMode === "set" && (
                    <FormField label="Quantity" htmlFor="be-moq" error={moq !== "" && moqInvalid ? "Above zero" : undefined}>
                      <Input id="be-moq" type="number" inputMode="decimal" step="any" min="0" value={moq} onChange={(e) => setMoq(e.target.value)} />
                    </FormField>
                  )}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Delivery" htmlFor="be-delivery">
                  <NativeSelect id="be-delivery" value={delivery} onChange={(e) => setDelivery(e.target.value as "" | "yes" | "no")}>
                    <option value="">Keep as it is</option>
                    <option value="yes">Delivery available</option>
                    <option value="no">No delivery</option>
                  </NativeSelect>
                </FormField>
                <FormField label="Self-collection" htmlFor="be-collection" error={noMode ? "Allow delivery or collection" : undefined}>
                  <NativeSelect id="be-collection" value={collection} onChange={(e) => setCollection(e.target.value as "" | "yes" | "no")}>
                    <option value="">Keep as it is</option>
                    <option value="yes">Buyer can collect</option>
                    <option value="no">No collection</option>
                  </NativeSelect>
                </FormField>
              </div>
              <div className="space-y-2 rounded-lg border border-border p-3">
                <FormField label="Unit" htmlFor="be-unit" hint="Nothing is converted: enter the new price and stock (and minimum, if any) for each listing in the new unit.">
                  <NativeSelect id="be-unit" value={unitId} onChange={(e) => setUnitId(e.target.value)} searchPlaceholder="Search units…">
                    <option value="">Keep each listing&apos;s unit</option>
                    {(units.data ?? [])
                      .filter((u) => u.isActive)
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((u) => (
                        <option key={u.unitId} value={u.unitId}>
                          {u.name} ({u.symbol})
                        </option>
                      ))}
                  </NativeSelect>
                </FormField>
                {unitId && (
                  <div className="max-h-64 overflow-auto">
                    <table className="w-full text-sm" aria-label="Values in the new unit">
                      <thead className="text-left text-xs text-muted-foreground">
                        <tr>
                          <th className="py-1 pr-2 font-medium">Listing</th>
                          <th className="px-1 py-1 font-medium">Price per {unitName(unitId)?.symbol} (AED)</th>
                          <th className="px-1 py-1 font-medium">Stock ({unitName(unitId)?.symbol})</th>
                          <th className="px-1 py-1 font-medium">Minimum (optional)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {listingIds.map((id) => {
                          const l = titleOf(id);
                          const a = adjust[id] ?? { price: "", stock: "", moq: "" };
                          const label = l?.title ?? id;
                          return (
                            <tr key={id}>
                              <td className="max-w-48 truncate py-1 pr-2" title={label}>
                                {label}
                                {l?.listingNumber && <span className="block text-xs text-muted-foreground">{l.listingNumber}</span>}
                              </td>
                              <td className="px-1 py-1">
                                <Input aria-label={`New price for ${label}`} type="number" inputMode="decimal" step="0.01" min="0" value={a.price} onChange={(e) => setAdj(id, "price", e.target.value)} className="h-8" />
                              </td>
                              <td className="px-1 py-1">
                                <Input aria-label={`New stock for ${label}`} type="number" inputMode="decimal" step="any" min="0" value={a.stock} onChange={(e) => setAdj(id, "stock", e.target.value)} className="h-8" />
                              </td>
                              <td className="px-1 py-1">
                                <Input aria-label={`New minimum for ${label}`} type="number" inputMode="decimal" step="any" min="0" value={a.moq} onChange={(e) => setAdj(id, "moq", e.target.value)} className="h-8" />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {(adjustMissing || adjustInvalid) && (
                      <p className="mt-1 text-xs text-danger-soft-foreground">
                        {adjustInvalid ? "Prices and minimums must be above zero, stock zero or more." : "Enter the new price and stock for every listing."}
                      </p>
                    )}
                  </div>
                )}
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
                      {showOther && <th className="px-3 py-2 font-medium">Other changes</th>}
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
                        {showOther && <td className="px-3 py-2 text-xs"><OtherChanges item={i} /></td>}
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
              <p className="text-xs text-muted-foreground">Price, category, brand, unit and condition changes are saved as a draft update: buyers keep seeing the live listing until the seller submits it and it is approved and published. Applying uses exactly this preview. Title, description, details, dimensions and photos are changed one listing at a time (pencil icon).</p>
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
  CONDITION_NOT_ALLOWED: { text: "The category doesn't allow this listing's condition. Add the condition to the category, or pick another condition.", tab: "conditions" },
  ATTRIBUTE_REQUIRED: { text: "The category has a required detail this listing hasn't filled in. Fill it in with the pencil icon, or make it optional in the category.", tab: "attributes" },
  // Listings published before a city was required (backend change 19 Dec) have an emirate but no city.
  MARKETPLACE_LISTING_LOCATION_INVALID: { text: "Published without a city: this listing has an emirate but no city. Open it with the pencil icon, add the city, then preview again.", tab: "" },
  LOCATION_CITY_REQUIRED: { text: "Published without a city: this listing has an emirate but no city. Open it with the pencil icon, add the city, then preview again.", tab: "" },
};

export function BlockedReason({ item, categoryId }: { item: AdminBulkUpdateResponse["items"][number]; categoryId: string | null }) {
  // One line per problem: a category with two missing attributes reports ATTRIBUTE_REQUIRED twice.
  const fixes = item.validationErrors
    .map((v) => ({ v, fix: v.code ? CATEGORY_FIXES[v.code] : undefined }))
    .filter((x, n, all) => all.findIndex((y) => (y.fix ? y.fix.text : y.v.message || y.v.code) === (x.fix ? x.fix.text : x.v.message || x.v.code)) === n);
  return (
    <>
      {fixes.length === 0 ? ((item.blockedReason && LISTING_EDIT_MESSAGES[item.blockedReason]) || item.blockedReason || "Can't be changed") : null}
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

/** Unit, condition/grade, compare-at price and minimum order from the server's preview row. */
function OtherChanges({ item: i }: { item: AdminBulkUpdateResponse["items"][number] }) {
  const parts: React.ReactNode[] = [];
  const money = (v: number | null | undefined) => (v == null ? "none" : formatMoney(v, "AED"));
  const qty = (v: number | null | undefined) => (v == null ? "none" : formatNumber(v));
  if (i.newQuantityUnitId && i.newQuantityUnitId !== i.oldQuantityUnitId) parts.push(<>Unit: {arrow(i.oldQuantityUnitName ?? "—", i.newQuantityUnitName ?? "—", false)}</>);
  if (i.newConditionId !== undefined && i.newConditionId !== i.oldConditionId) parts.push(<>Condition: {arrow(i.oldConditionName ?? "—", i.newConditionName ?? "—", false)}</>);
  if (i.newGradeId !== undefined && i.newGradeId !== i.oldGradeId) parts.push(<>Grade: {arrow(i.oldGradeName ?? "—", i.newGradeName ?? "—", false)}</>);
  if (i.newCompareAtPrice !== undefined && i.newCompareAtPrice !== i.oldCompareAtPrice) parts.push(<>Compare-at: {arrow(money(i.oldCompareAtPrice), money(i.newCompareAtPrice), false)}</>);
  if (i.newMinOrderQty !== undefined && i.newMinOrderQty !== i.oldMinOrderQty) parts.push(<>Minimum: {arrow(qty(i.oldMinOrderQty), qty(i.newMinOrderQty), false)}</>);
  if (!parts.length) return <span className="text-muted-foreground">—</span>;
  return (
    <ul className="space-y-0.5">
      {parts.map((p, n) => (
        <li key={n} className="whitespace-nowrap">
          {p}
        </li>
      ))}
    </ul>
  );
}
