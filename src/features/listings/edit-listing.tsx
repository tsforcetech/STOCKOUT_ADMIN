import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/misc";
import { FormField } from "@/components/forms/form-field";
import { isApiError } from "@/lib/api/errors";
import { formatMoney, formatNumber, humanize } from "@/lib/utils/format";
import { newId } from "@/lib/utils/id";
import type { AdminEditListingRequest, AdminEditListingResponse, AdminListingDetailResponse, AdminListingTargetStatus } from "@/api/types/admin-listing-edit";
import { adminListingKeys, adminListingsService } from "@/services/admin-listings.service";
import { Notice, fmtUtc } from "./shared";
import { listingKeys } from "./queries";

/** Server codes from AdminListingService → plain words. Anything else shows the server's own message. */
export const LISTING_EDIT_MESSAGES: Record<string, string> = {
  ADMIN_REASON_REQUIRED: "Write a reason (up to 1000 characters).",
  MARKETPLACE_LISTING_VERSION_CONFLICT: "Someone changed this listing since you opened it. It has been reloaded; check it and try again.",
  INVALID_STATUS_TRANSITION: "That status change isn't allowed for this listing.",
  FORBIDDEN: "Your admin account isn't allowed to edit listings (needs catalog:listings:edit).",
  ADMIN_IDEMPOTENCY_KEY_REQUIRED: "The request was incomplete. Try again.",
  ADMIN_BULK_SELECTION_INVALID: "The selection isn't valid. Choose listings again.",
  ADMIN_BULK_SELECTION_EMPTY: "Choose at least one listing.",
  ADMIN_BULK_LIMIT_EXCEEDED: "Too many listings: up to 1,000 at a time.",
  ADMIN_BULK_NO_ELIGIBLE_LISTINGS: "None of the selected listings can be changed this way.",
  ADMIN_BULK_CHANGES_REQUIRED: "Choose at least one change.",
  ADMIN_BULK_PRICE_OPERATION_INVALID: "Choose one price change with a valid amount.",
  ADMIN_BULK_PREVIEW_NOT_FOUND: "That preview no longer exists. Preview again.",
  ADMIN_BULK_PREVIEW_EXPIRED: "The preview expired (30 minutes). Preview again before applying.",
  ADMIN_BULK_IDEMPOTENCY_CONFLICT: "This bulk edit was already submitted with different details. Preview again.",
};

export function listingEditMessage(e: unknown): string {
  if (!isApiError(e)) return "Something went wrong.";
  const base = (e.code && LISTING_EDIT_MESSAGES[e.code]) || e.message;
  const fields = Object.entries(e.fieldErrors ?? {}).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`);
  return fields.length ? `${base} ${fields.join("; ")}` : base;
}

const RESULT: Record<string, string> = {
  APPROVAL_REQUIRED: "Saved as a new version. It goes to review before buyers see it; the live listing stays as it was until then.",
  PUBLICATION_REQUIRED: "Saved and approved. Publish it from the listing to make it live.",
  PUBLISHED_ACTIVE: "Saved. The change is live.",
  PAUSED: "Listing paused. Buyers can't order it; existing orders are not affected.",
  ARCHIVED: "Listing archived. Buyers can't order it; existing orders are not affected.",
  DRAFT_SAVED: "Draft change saved.",
};

const STATUS_OPTIONS: { value: "" | AdminListingTargetStatus; label: string }[] = [
  { value: "", label: "Keep as it is" },
  { value: "ACTIVE", label: "Active (on sale)" },
  { value: "PAUSED", label: "Paused" },
  { value: "ARCHIVED", label: "Archived" },
];

function current(d: AdminListingDetailResponse) {
  const v = d.currentDraftVersion ?? d.publishedVersion;
  return {
    title: v?.title ?? "",
    description: v?.description ?? "",
    price: v?.basePrice ?? null,
    currency: v?.currency || "AED",
    stock: d.inventory?.onHandQuantity ?? null,
  };
}

/**
 * E9 single listing edit. Only fields the admin actually changed are sent (omitted = unchanged); the listing rowVersion
 * goes with every save and a conflict reloads. Category, attributes and photos aren't edited here: a category change
 * needs every category-dependent attribute revalidated, which this form doesn't cover.
 */
export function EditListingDialog({ listingId, open, onOpenChange }: { listingId: string | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: adminListingKeys.detail(listingId ?? ""),
    queryFn: ({ signal }) => adminListingsService.detail(listingId!, signal),
    enabled: open && !!listingId,
    retry: false,
  });
  const d = q.data;
  const [form, setForm] = React.useState({ title: "", description: "", price: "", stock: "", status: "" as "" | AdminListingTargetStatus, reason: "", publish: false });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<AdminEditListingResponse | null>(null);
  const key = React.useRef("");

  // Reset the form whenever a (re)loaded listing arrives.
  React.useEffect(() => {
    if (!d) return;
    const c = current(d);
    setForm((f) => ({ ...f, title: c.title, description: c.description, price: c.price == null ? "" : String(c.price), stock: c.stock == null ? "" : String(c.stock), status: "" }));
  }, [d]);
  React.useEffect(() => {
    if (open) {
      setResult(null);
      setError(null);
      setForm((f) => ({ ...f, reason: "", publish: false }));
      key.current = `admin_lst_edit_${newId()}`;
    }
  }, [open, listingId]);

  const c = d ? current(d) : null;
  const changes: Omit<AdminEditListingRequest, "reason" | "rowVersion"> = {};
  if (c) {
    if (form.title.trim() && form.title.trim() !== c.title) changes.title = form.title.trim();
    if (form.description.trim() !== (c.description ?? "").trim()) changes.description = form.description.trim() || null;
    if (form.price !== "" && Number(form.price) !== c.price) changes.price = Number(form.price);
    if (form.stock !== "" && Number(form.stock) !== c.stock) changes.stockQuantity = Number(form.stock);
    if (form.status) changes.status = form.status;
  }
  const changed = Object.keys(changes).length > 0;
  const priceInvalid = form.price !== "" && !(Number(form.price) > 0);
  const stockInvalid = form.stock !== "" && !(Number(form.stock) >= 0);
  const archived = d?.status === "ARCHIVED";
  const canEdit = !!d && d.allowedOperations.includes("EDIT") && !archived;

  const save = async () => {
    if (!d || !changed || !form.reason.trim() || priceInvalid || stockInvalid) return;
    setBusy(true);
    setError(null);
    try {
      const body: AdminEditListingRequest = { ...changes, reason: form.reason.trim(), rowVersion: d.rowVersion };
      if (form.publish) body.publishIfEligible = true;
      const res = await adminListingsService.edit(d.listingId, body, key.current);
      setResult(res);
      key.current = `admin_lst_edit_${newId()}`;
      await Promise.all([qc.invalidateQueries({ queryKey: listingKeys.all }), qc.invalidateQueries({ queryKey: adminListingKeys.detail(d.listingId) })]);
    } catch (e) {
      setError(listingEditMessage(e));
      if (isApiError(e) && e.status === 409) {
        key.current = `admin_lst_edit_${newId()}`;
        await q.refetch();
      }
    } finally {
      setBusy(false);
    }
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent
        size="lg"
        title={d ? `Edit ${d.listingNumber}` : "Edit listing"}
        description="Changes are recorded with your name and reason, and the seller is notified."
        footer={
          result ? (
            <Button onClick={() => onOpenChange(false)}>Close</Button>
          ) : (
            <>
              <Button variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button variant="action" loading={busy} disabled={!canEdit || !changed || !form.reason.trim() || priceInvalid || stockInvalid} onClick={() => void save()}>
                Save changes
              </Button>
            </>
          )
        }
      >
        {q.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : q.error ? (
          <Notice tone="danger">{listingEditMessage(q.error)}</Notice>
        ) : !d || !c ? null : result ? (
          <Notice title={result.resultingStateMessage || humanize(result.resultingState)}>{RESULT[result.resultingState] ?? "Saved."}</Notice>
        ) : (
          <div className="space-y-4">
            {!canEdit && (
              <Notice tone="warning">{archived ? "Archived listings can't be edited." : "The server doesn't allow editing this listing right now."}</Notice>
            )}
            {error && <Notice tone="danger">{error}</Notice>}
            <fieldset disabled={!canEdit || busy} className="space-y-3">
              <FormField label="Title" htmlFor="le-title">
                <Input id="le-title" value={form.title} maxLength={200} onChange={set("title")} />
              </FormField>
              <FormField label="Description" htmlFor="le-desc">
                <Textarea id="le-desc" rows={3} value={form.description} maxLength={4000} onChange={set("description")} />
              </FormField>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label={`Price (${c.currency})`} htmlFor="le-price" hint={c.price != null ? `Now ${formatMoney(c.price, c.currency)}` : undefined} error={priceInvalid ? "Enter a price above zero" : undefined}>
                  <Input id="le-price" type="number" inputMode="decimal" step="0.01" min="0" value={form.price} onChange={set("price")} />
                </FormField>
                <FormField
                  label="Stock on hand"
                  htmlFor="le-stock"
                  hint={d.inventory ? `${formatNumber(d.inventory.reservedQuantity)} reserved for orders; can't go below that.` : undefined}
                  error={stockInvalid ? "Enter zero or more" : undefined}
                >
                  <Input id="le-stock" type="number" inputMode="decimal" step="any" min="0" value={form.stock} onChange={set("stock")} />
                </FormField>
              </div>
              <FormField label="Status" htmlFor="le-status" hint={`Now ${humanize(d.status).toLowerCase()}. Pausing or archiving stops new orders only.`}>
                <NativeSelect id="le-status" value={form.status} onChange={set("status")}>
                  {STATUS_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              {(changes.title || changes.description !== undefined || changes.price !== undefined) && (
                <p className="rounded-md bg-surface-muted px-3 py-2 text-xs text-muted-foreground">
                  Title, description and price changes create a new version that goes through review. The live listing stays as it is until then.
                </p>
              )}
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={form.publish} onCheckedChange={(v) => setForm((f) => ({ ...f, publish: v === true }))} aria-label="Publish if eligible" />
                Publish straight away if the server allows it
              </label>
              <FormField label="Reason" htmlFor="le-reason" required hint="Kept in the listing's history.">
                <Textarea id="le-reason" rows={2} maxLength={1000} value={form.reason} onChange={set("reason")} />
              </FormField>
            </fieldset>
            {d.auditHistory.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">Admin edit history</p>
                <ul className="space-y-1 text-xs" aria-label="Admin edit history">
                  {d.auditHistory.slice(0, 5).map((a) => (
                    <li key={a.auditId}>
                      <span className="text-muted-foreground">{fmtUtc(a.occurredAtUtc)}</span> · {humanize(a.action)}
                      {a.bulkJobId ? " (bulk)" : ""} · {a.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
