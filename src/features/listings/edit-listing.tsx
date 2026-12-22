import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftIcon, ArrowRightIcon, ImageIcon, StarIcon, TrashIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/misc";
import { FormField } from "@/components/forms/form-field";
import { isApiError } from "@/lib/api/errors";
import { formatMoney, formatNumber, humanize } from "@/lib/utils/format";
import { newId } from "@/lib/utils/id";
import type { AdminEditListingRequest, AdminEditListingResponse, AdminListingDetailResponse, AdminListingMediaEdit, AdminListingTargetStatus } from "@/api/types/admin-listing-edit";
import { adminListingKeys, adminListingsService, catalogSchemaService } from "@/services/admin-listings.service";
import { moderationService } from "@/services/moderation.service";
import { filesService } from "@/services/files.service";
import { useBrandsQuery, useCategoriesQuery, useConditionGradesQuery, useConditionsQuery, useUnitsQuery } from "@/features/catalog/lib/queries";
import { AttributeInput, attributeError } from "./attribute-input";
import { Link } from "react-router";
import { Notice, fmtUtc } from "./shared";
import { listingKeys } from "./queries";
import { KeyFeaturesField } from "./key-features-field";
import { keyFeatureErrors, keyFeaturesPayload, serverKeyFeatureErrors } from "./key-features";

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
  ADMIN_BULK_PREVIEW_REQUIRED: "Preview the changes first, then apply that preview.",
  UNIT_CHANGE_REQUIRES_EXPLICIT_VALUES: "Changing the unit needs the new price, stock and minimum for each listing. Nothing is converted automatically.",
  UNIT_CHANGE_BLOCKED_ACTIVE_RESERVATIONS: "The unit can't change while stock is reserved for open orders. Stock has been reloaded.",
  CONDITION_REQUIRED: "This category needs a condition.",
  CONDITION_NOT_ALLOWED: "That condition isn't allowed in this category.",
  GRADE_REQUIRED: "This condition needs a grade.",
  GRADE_NOT_ALLOWED: "That grade doesn't belong to the chosen condition.",
  MARKETPLACE_LISTING_COMPARE_AT_PRICE_INVALID: "The compare-at price must be above the selling price. Clear it to remove it.",
  MARKETPLACE_LISTING_MIN_ORDER_QTY_INVALID: "The minimum order must be above zero.",
  MARKETPLACE_LISTING_MIN_ORDER_QTY_PRECISION_EXCEEDED: "The minimum order has more decimals than the unit allows.",
  MARKETPLACE_LISTING_DIMENSIONS_INVALID: "Weight and dimensions must be above zero.",
  MARKETPLACE_LISTING_COLLECTION_INSTRUCTIONS_TOO_LONG: "Collection instructions can be up to 500 characters.",
  MARKETPLACE_INVENTORY_QUANTITY_BELOW_RESERVED: "Stock can't go below what's already reserved for orders.",
};

export function listingEditMessage(e: unknown): string {
  if (!isApiError(e)) return "Something went wrong.";
  const base = (e.code && LISTING_EDIT_MESSAGES[e.code]) || e.message;
  const fields = Object.entries(e.fieldErrors ?? {}).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`);
  return fields.length ? `${base} ${fields.join("; ")}` : base;
}

export const RESULT: Record<string, string> = {
  // The backend saves admin edits as a DRAFT version; only the seller's "Submit for review" moves it on (backend handoff item 10).
  APPROVAL_REQUIRED: "Saved as a draft update. Buyers still see the live listing. The seller must submit the update for review; then approve and publish it here.",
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


type Img = { fileAssetId: string; url: string | null; isNew: boolean };

export interface Form {
  title: string;
  description: string;
  keyFeatures: string[];
  categoryId: string;
  brandId: string;
  conditionId: string;
  gradeId: string;
  unitId: string;
  price: string;
  compareAt: string;
  moq: string;
  stock: string;
  weight: string;
  length: string;
  width: string;
  height: string;
  selfCollection: boolean;
  delivery: boolean;
  collectionNotes: string;
  country: string;
  emirate: string;
  city: string;
  expires: string;
  status: "" | AdminListingTargetStatus;
  attrs: Record<string, string[]>;
  images: Img[];
  primary: string | null;
  reason: string;
  publish: boolean;
}

const num = (n: number | null | undefined) => (n == null ? "" : String(n));
/** A nullable decimal field: "" clears it. */
const decOrNull = (v: string) => (v.trim() === "" ? null : Number(v));

/** The values the listing has now: the candidate (draft) version when there is one, else the live one. */
export function initial(d: AdminListingDetailResponse): Omit<Form, "reason" | "publish" | "status"> {
  const v = d.currentDraftVersion ?? d.publishedVersion;
  const media = d.media.filter((m) => m.mediaType.toUpperCase() === "IMAGE").sort((a, b) => a.displayOrder - b.displayOrder);
  return {
    title: v?.title ?? "",
    description: v?.description ?? "",
    keyFeatures: [...(v?.keyFeatures ?? [])],
    categoryId: v?.categoryId ?? "",
    brandId: v?.brandId ?? "",
    conditionId: v?.conditionId ?? "",
    gradeId: v?.gradeId ?? "",
    unitId: v?.quantityUnitId ?? d.inventory?.quantityUnitId ?? "",
    price: v?.basePrice != null ? String(v.basePrice) : "",
    compareAt: num(v?.compareAtPrice),
    moq: num(v?.minOrderQty),
    weight: num(v?.weightPerUnitKg),
    length: num(v?.lengthCm),
    width: num(v?.widthCm),
    height: num(v?.heightCm),
    // Legacy null = allowed (the server's effective default).
    selfCollection: v?.selfCollectionEligible ?? true,
    delivery: v?.deliveryEligible ?? true,
    collectionNotes: v?.collectionInstructions ?? "",
    stock: d.inventory ? String(d.inventory.onHandQuantity) : "",
    country: v?.location?.countryCode ?? "",
    emirate: v?.location?.stateOrEmirate ?? "",
    city: v?.location?.city ?? "",
    expires: d.expiresAtUtc ? d.expiresAtUtc.slice(0, 10) : "",
    attrs: Object.fromEntries(d.attributes.map((a) => [a.attributeDefinitionId, a.values])),
    images: media.map((m) => ({ fileAssetId: m.fileAssetId, url: null, isNew: false })),
    primary: media.find((m) => m.isPrimary)?.fileAssetId ?? media[0]?.fileAssetId ?? null,
  };
}

const same = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x, i) => x === b[i]);
const orNull = (v: string) => (v ? v : null);

/** Only what the admin changed (omitted = unchanged). Exported for tests. */
export function buildChanges(d: AdminListingDetailResponse, f: Form, schemaIds: string[] | null): Omit<AdminEditListingRequest, "reason" | "rowVersion"> {
  const o = initial(d);
  const c: Omit<AdminEditListingRequest, "reason" | "rowVersion"> = {};
  if (f.title.trim() && f.title.trim() !== o.title) c.title = f.title.trim();
  if (f.description.trim() !== o.description.trim()) c.description = f.description.trim() || null;
  // BE-1: the whole list when anything in it changed (order included); [] clears it.
  if (!same(keyFeaturesPayload(f.keyFeatures), keyFeaturesPayload(o.keyFeatures))) c.keyFeatures = keyFeaturesPayload(f.keyFeatures);
  const categoryChanged = !!f.categoryId && f.categoryId !== o.categoryId;
  if (categoryChanged) c.categoryId = f.categoryId;
  if (f.brandId !== o.brandId) c.brandId = orNull(f.brandId);
  if (f.conditionId !== o.conditionId) c.conditionId = orNull(f.conditionId);
  if (f.gradeId !== o.gradeId) c.gradeId = orNull(f.gradeId);
  if (f.unitId !== o.unitId) c.quantityUnitId = orNull(f.unitId);
  if (f.price !== "" && Number(f.price) !== Number(o.price)) c.price = Number(f.price);
  if (f.stock !== "" && Number(f.stock) !== Number(o.stock)) c.stockQuantity = Number(f.stock);
  const decimals = [
    ["compareAt", "compareAtPrice"],
    ["moq", "minOrderQty"],
    ["weight", "weightPerUnitKg"],
    ["length", "lengthCm"],
    ["width", "widthCm"],
    ["height", "heightCm"],
  ] as const;
  for (const [k, field] of decimals) if (f[k].trim() !== o[k].trim()) c[field] = decOrNull(f[k]);
  if (f.selfCollection !== o.selfCollection) c.selfCollectionEligible = f.selfCollection;
  if (f.delivery !== o.delivery) c.deliveryEligible = f.delivery;
  if (f.collectionNotes.trim() !== o.collectionNotes.trim()) c.collectionInstructions = f.collectionNotes.trim() || null;
  if (f.country !== o.country || f.emirate !== o.emirate || f.city !== o.city)
    c.location = f.country || f.emirate || f.city ? { countryCode: f.country.trim(), stateOrEmirate: f.emirate.trim(), city: f.city.trim() } : null;
  if (f.expires !== o.expires) c.expiresAtUtc = f.expires ? `${f.expires}T23:59:59Z` : null;
  if (f.status) c.status = f.status;

  // Attributes: the whole set for the (new) category, sent when any value or the category changed.
  const ids = schemaIds ?? Object.keys(f.attrs);
  const attrsChanged = categoryChanged || ids.some((id) => !same(f.attrs[id], o.attrs[id]));
  if (attrsChanged) c.attributes = ids.map((id) => ({ attributeDefinitionId: id, values: (f.attrs[id] ?? []).filter((v) => v.trim()) })).filter((a) => a.values.length > 0);

  // Images.
  const before = o.images.map((i) => i.fileAssetId);
  const after = f.images.map((i) => i.fileAssetId);
  const media: AdminListingMediaEdit = {};
  const added = f.images.filter((i) => i.isNew);
  const removed = before.filter((id) => !after.includes(id));
  if (added.length) media.addImages = added.map((i) => ({ fileAssetId: i.fileAssetId, isPrimary: i.fileAssetId === f.primary }));
  if (removed.length) media.removeFileAssetIds = removed;
  const keptBefore = before.filter((id) => after.includes(id));
  if (added.length || !same(after.filter((id) => keptBefore.includes(id)), keptBefore)) media.reorderFileAssetIds = after;
  if (f.primary && f.primary !== o.primary) media.primaryFileAssetId = f.primary;
  if (Object.keys(media).length) c.media = media;
  return c;
}

/** Turns the server's per-field errors into one plain sentence naming the fields to fix. */
function fixHint(fields: Record<string, string>, defs: { attributeDefinitionId: string; name: string }[]) {
  const parts: string[] = [];
  if (fields.unitId) parts.push("the category has no units set up for this listing's unit (fix it in Catalog → Categories → Units)");
  const missing = Object.keys(fields)
    .filter((k) => k.startsWith("attributes["))
    .map((k) => defs.find((d) => `attributes[${d.attributeDefinitionId}]` === k)?.name ?? "a category detail");
  if (missing.length) parts.push(`these details need a value: ${missing.join(", ")}`);
  const other = Object.entries(fields).filter(([k]) => k !== "unitId" && !k.startsWith("attributes["));
  for (const [k, v] of other) parts.push(`${humanize(k)}: ${v}`);
  return `The listing can't be saved until it meets its category's rules: ${parts.join("; ")}. The marked fields below show where.`;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 border-t border-border pt-4 first:border-t-0 first:pt-0">
      <h3 className="font-heading text-sm font-bold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

/** Photos: existing (reviewer preview link) and newly uploaded; remove, reorder, choose the main photo. */
function Images({ d, f, set }: { d: AdminListingDetailResponse; f: Form; set: (p: Partial<Form>) => void }) {
  const versionId = d.currentDraftVersionId ?? d.publishedVersionId;
  const previews = useQuery({
    queryKey: ["admin-listings", "media-preview", d.listingId, versionId],
    queryFn: ({ signal }) => moderationService.detail(d.listingId, versionId!, signal),
    enabled: !!versionId,
    retry: false,
    staleTime: 10 * 60_000,
  });
  const urls = new Map((previews.data?.mediaAssets ?? []).map((m) => [m.fileAssetId, m.downloadUrl ?? null]));
  const [uploading, setUploading] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const input = React.useRef<HTMLInputElement>(null);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    const next = [...f.images];
    let primary = f.primary;
    for (const file of Array.from(files)) {
      try {
        setUploading(0);
        const asset = await filesService.upload(file, "LISTING_IMAGE", { onProgress: setUploading });
        next.push({ fileAssetId: asset.fileId, url: URL.createObjectURL(file), isNew: true });
        primary ??= asset.fileId;
      } catch (e) {
        setError(`${file.name}: ${listingEditMessage(e)}`);
      }
    }
    setUploading(null);
    set({ images: next, primary });
    if (input.current) input.current.value = "";
  };
  const move = (i: number, by: number) => {
    const next = [...f.images];
    const [x] = next.splice(i, 1);
    next.splice(i + by, 0, x!);
    set({ images: next });
  };
  const remove = (id: string) => {
    const next = f.images.filter((x) => x.fileAssetId !== id);
    set({ images: next, primary: f.primary === id ? (next[0]?.fileAssetId ?? null) : f.primary });
  };

  return (
    <div className="space-y-2">
      {error && <Notice tone="danger">{error}</Notice>}
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label="Listing photos">
        {f.images.map((img, i) => {
          const src = img.url ?? urls.get(img.fileAssetId) ?? null;
          const isPrimary = f.primary === img.fileAssetId;
          return (
            <li key={img.fileAssetId} className={`relative overflow-hidden rounded-md border ${isPrimary ? "border-action-border ring-2 ring-action" : "border-border"}`}>
              <div className="flex aspect-square items-center justify-center bg-surface-muted">
                {src ? <img src={src} alt="" className="size-full object-cover" /> : <ImageIcon className="size-6 text-muted-foreground" aria-hidden />}
              </div>
              {isPrimary && <span className="absolute left-1 top-1 rounded bg-action px-1.5 text-[10px] font-medium text-action-foreground">Main</span>}
              <div className="flex justify-between gap-0.5 bg-surface p-0.5">
                <Button type="button" size="sm" variant="ghost" className="h-6 px-1" aria-label={`Move photo ${i + 1} left`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowLeftIcon />
                </Button>
                <Button type="button" size="sm" variant="ghost" className="h-6 px-1" aria-label={`Make photo ${i + 1} the main photo`} disabled={isPrimary} onClick={() => set({ primary: img.fileAssetId })}>
                  <StarIcon />
                </Button>
                <Button type="button" size="sm" variant="ghost" className="h-6 px-1" aria-label={`Remove photo ${i + 1}`} onClick={() => remove(img.fileAssetId)}>
                  <TrashIcon />
                </Button>
                <Button type="button" size="sm" variant="ghost" className="h-6 px-1" aria-label={`Move photo ${i + 1} right`} disabled={i === f.images.length - 1} onClick={() => move(i, 1)}>
                  <ArrowRightIcon />
                </Button>
              </div>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            className="flex aspect-square w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:text-foreground disabled:cursor-wait"
            disabled={uploading !== null}
            onClick={() => input.current?.click()}
          >
            <UploadSimpleIcon className="size-5" aria-hidden />
            {uploading !== null ? `Uploading ${Math.round(uploading * 100)}%` : "Add photos"}
          </button>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" aria-label="Upload photos" onChange={(e) => void add(e.target.files)} />
        </li>
      </ul>
      <p className="text-xs text-muted-foreground">JPG, PNG or WebP, up to 10 MB each. Removing a photo here doesn&apos;t delete the file.</p>
    </div>
  );
}

/**
 * E9 full listing edit for admins: everything the admin PATCH contract supports (title, description, category, brand,
 * condition, grade, unit, price, stock, location, expiry, category details/attributes, photos, status). Only changed
 * fields are sent, with the listing rowVersion; a conflict reloads. Field rules are the server's; its errors show here.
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
  const [f, setF] = React.useState<Form | null>(null);
  const [serverFields, setServerFields] = React.useState<Record<string, string>>({});
  const [kfServer, setKfServer] = React.useState<{ list?: string; rows: Record<number, string> } | null>(null);
  const set = (p: Partial<Form>) => {
    setF((x) => (x ? { ...x, ...p } : x));
    if (p.categoryId !== undefined) setError(null);
    // A server error is about the values that were sent; once the admin changes that field, it no longer applies.
    setServerFields((old) => {
      if (!Object.keys(old).length) return old;
      if (p.categoryId !== undefined) return {};
      const next = { ...old };
      if (p.unitId !== undefined) delete next.unitId;
      if (p.attrs) for (const id of Object.keys(p.attrs)) if (p.attrs[id] !== f?.attrs[id]) delete next[`attributes[${id}]`];
      for (const k of Object.keys(p)) delete next[k];
      if (p.country !== undefined || p.emirate !== undefined || p.city !== undefined) delete next.location;
      return next;
    });
  };
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<AdminEditListingResponse | null>(null);
  const key = React.useRef("");

  const categories = useCategoriesQuery({}, open);
  const brands = useBrandsQuery(open);
  const conditions = useConditionsQuery(open);
  const units = useUnitsQuery(open);
  const grades = useConditionGradesQuery(f?.conditionId ?? "", open && !!f?.conditionId);
  const schema = useQuery({
    queryKey: adminListingKeys.categoryAttributes(f?.categoryId ?? ""),
    queryFn: ({ signal }) => catalogSchemaService.attributes(f!.categoryId, signal),
    enabled: open && !!f?.categoryId,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const catBrands = useQuery({
    queryKey: adminListingKeys.categoryBrands(f?.categoryId ?? ""),
    queryFn: ({ signal }) => catalogSchemaService.brands(f!.categoryId, signal),
    enabled: open && !!f?.categoryId,
    retry: false,
    staleTime: 5 * 60_000,
  });

  React.useEffect(() => {
    if (d) setF({ ...initial(d), status: "", reason: "", publish: true });
  }, [d]);
  React.useEffect(() => {
    if (open) {
      setResult(null);
      setError(null);
      setServerFields({});
      key.current = `admin_lst_edit_${newId()}`;
    }
  }, [open, listingId]);

  const defs = [...(schema.data ?? [])].sort((a, b) => a.displayOrder - b.displayOrder);
  const changes = d && f ? buildChanges(d, f, schema.data ? defs.map((x) => x.attributeDefinitionId) : null) : {};
  const changed = Object.keys(changes).length > 0;
  const priceInvalid = !!f && f.price !== "" && !(Number(f.price) > 0);
  const stockInvalid = !!f && f.stock !== "" && !(Number(f.stock) >= 0);
  const attrErrors = f ? defs.map((x) => [x.attributeDefinitionId, attributeError(x, f.attrs[x.attributeDefinitionId] ?? [])] as const).filter(([, e]) => e) : [];
  const missingRequired = f ? defs.filter((x) => x.isRequired && !(f.attrs[x.attributeDefinitionId] ?? []).some((v) => v.trim())) : [];
  const archived = d?.status === "ARCHIVED";
  const canEdit = !!d && d.allowedOperations.includes("EDIT") && !archived;
  const pos = (v: string) => v.trim() === "" || Number(v) > 0;
  const effectivePrice = f ? Number(f.price || 0) : 0;
  const compareInvalid = !!f && f.compareAt.trim() !== "" && !(Number(f.compareAt) > effectivePrice);
  const moqInvalid = !!f && !pos(f.moq);
  const dimsInvalid = !!f && ![f.weight, f.length, f.width, f.height].every(pos);
  const notesInvalid = !!f && f.collectionNotes.length > 500;
  const noMode = !!f && !f.selfCollection && !f.delivery;
  // The server needs country, emirate and city together (or none). Legacy drafts can have one missing.
  const locMissing = !!f && [f.country, f.emirate, f.city].some((x) => x.trim()) && [f.country, f.emirate, f.city].some((x) => !x.trim());
  const kf = f ? keyFeatureErrors(f.keyFeatures) : { rows: {} as Record<number, string> };
  const kfInvalid = !!kf.list || Object.keys(kf.rows).length > 0;
  const invalid = kfInvalid || priceInvalid || stockInvalid || compareInvalid || moqInvalid || dimsInvalid || notesInvalid || noMode || locMissing || attrErrors.length > 0;
  const allowedBrandIds = new Set((catBrands.data ?? []).map((b) => b.brandId));
  const brandOptions = (brands.data ?? []).filter((b) => b.isActive && (allowedBrandIds.size === 0 || allowedBrandIds.has(b.brandId)));
  const brandNotAllowed = !!f?.brandId && allowedBrandIds.size > 0 && !allowedBrandIds.has(f.brandId);

  const save = async () => {
    if (!d || !f || !changed || !f.reason.trim() || invalid) return;
    setBusy(true);
    setError(null);
    setServerFields({});
    try {
      const body: AdminEditListingRequest = { ...changes, reason: f.reason.trim(), rowVersion: d.rowVersion };
      if (f.publish) body.publishIfEligible = true;
      const res = await adminListingsService.edit(d.listingId, body, key.current);
      setResult(res);
      key.current = `admin_lst_edit_${newId()}`;
      await Promise.all([qc.invalidateQueries({ queryKey: listingKeys.all }), qc.invalidateQueries({ queryKey: adminListingKeys.detail(d.listingId) })]);
    } catch (e) {
      const kfs = serverKeyFeatureErrors(e, f.keyFeatures);
      setKfServer(kfs);
      if (kfs) {
        setError(kfs.list ?? "Check the key features marked below.");
        return;
      }
      const fe = isApiError(e) ? (e.fieldErrors ?? {}) : {};
      const byField = Object.fromEntries(Object.entries(fe).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v)]));
      setServerFields(byField);
      setError(Object.keys(byField).length ? fixHint(byField, defs) : listingEditMessage(e));
      if (isApiError(e) && e.status === 409) {
        key.current = `admin_lst_edit_${newId()}`;
        await q.refetch();
      }
    } finally {
      setBusy(false);
    }
  };

  const txt = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set({ [k]: e.target.value } as Partial<Form>);
  const sorted = <T extends { name: string }>(xs: T[] | undefined) => [...(xs ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const unitSymbol = units.data?.find((u) => u.unitId === f?.unitId)?.symbol ?? "";
  const reviewNote = changes.title || changes.description !== undefined || changes.keyFeatures !== undefined || changes.price !== undefined || changes.categoryId || changes.brandId !== undefined || changes.attributes || changes.media || changes.conditionId !== undefined || changes.gradeId !== undefined || changes.quantityUnitId !== undefined || changes.location !== undefined;

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent
        size="xl"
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
              <Button variant="action" loading={busy} disabled={!canEdit || !changed || !f?.reason.trim() || invalid} onClick={() => void save()}>
                Save changes
              </Button>
            </>
          )
        }
      >
        {q.isLoading || (d && !f) ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : q.error ? (
          <Notice tone="danger">{listingEditMessage(q.error)}</Notice>
        ) : !d || !f ? null : result ? (
          <div className="space-y-3">
            <Notice title={result.resultingStateMessage || humanize(result.resultingState)}>{RESULT[result.resultingState] ?? "Saved."}</Notice>
            {/* FE18-01 LC08: the edit is saved even when publishing it failed; publish again from the listing, don't repeat the edit. */}
            {result.editCommitted !== false && result.publishAttempted && !result.publishSucceeded && (
              <Notice tone="warning" title="Saved, but not published">
                {result.publishFailureMessage || result.publishFailureCode || "Publishing failed."} Your edit is kept. Publish it from the listing once the issue is fixed; there is no need to edit again.
              </Notice>
            )}
            {!!result.publicationBlockers?.length && !result.publishAttempted && (
              <Notice tone="warning" title="Before it can be published">
                <ul className="list-disc pl-5">
                  {result.publicationBlockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </Notice>
            )}
          </div>
        ) : (
          <div className="max-h-[65dvh] space-y-4 overflow-y-auto pr-1">
            {!canEdit && <Notice tone="warning">{archived ? "Archived listings can't be edited." : "The server doesn't allow editing this listing right now."}</Notice>}
            {error && (
              <Notice tone="danger">
                {error}
                {serverFields.unitId && f.categoryId && (
                  <>
                    {" "}
                    <Link to={`/catalog/categories/${f.categoryId}?tab=units`} target="_blank" className="underline">
                      Open the category&apos;s units
                    </Link>
                  </>
                )}
              </Notice>
            )}
            <fieldset disabled={!canEdit || busy} className="space-y-4">
              <Section title="Basics">
                <FormField label="Title" htmlFor="le-title">
                  <Input id="le-title" value={f.title} maxLength={200} onChange={txt("title")} />
                </FormField>
                <FormField label="Description" htmlFor="le-desc">
                  <Textarea id="le-desc" rows={3} value={f.description} maxLength={4000} onChange={txt("description")} />
                </FormField>
                <KeyFeaturesField
                  value={f.keyFeatures}
                  disabled={!canEdit || busy}
                  errors={{ ...kf.rows, ...(kfServer?.rows ?? {}) }}
                  listError={kf.list ?? kfServer?.list}
                  onChange={(keyFeatures) => {
                    setKfServer(null);
                    set({ keyFeatures });
                  }}
                />
              </Section>

              <Section title="Category, brand and condition">
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Category" htmlFor="le-category" hint={changes.categoryId ? "Details below now follow the new category. Fill any required ones." : undefined}>
                    <NativeSelect id="le-category" value={f.categoryId} onChange={txt("categoryId")} searchPlaceholder="Search categories…">
                      {sorted(categories.data).map((c) => (
                        <option key={c.categoryId} value={c.categoryId}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                  <FormField label="Brand" htmlFor="le-brand" error={brandNotAllowed ? "This brand isn't allowed in the chosen category." : undefined}>
                    <NativeSelect id="le-brand" value={f.brandId} onChange={txt("brandId")} searchPlaceholder="Search brands…">
                      <option value="">No brand</option>
                      {sorted(brandOptions).map((b) => (
                        <option key={b.brandId} value={b.brandId}>
                          {b.name}
                        </option>
                      ))}
                      {brandNotAllowed && <option value={f.brandId}>{brands.data?.find((b) => b.brandId === f.brandId)?.name ?? "Current brand"}</option>}
                    </NativeSelect>
                  </FormField>
                  <FormField label="Condition" htmlFor="le-condition">
                    <NativeSelect id="le-condition" value={f.conditionId} onChange={(e) => set({ conditionId: e.target.value, gradeId: "" })}>
                      <option value="">Not specified</option>
                      {(conditions.data ?? [])
                        .filter((c) => c.isActive || c.conditionId === f.conditionId)
                        .sort((a, b) => a.displayOrder - b.displayOrder)
                        .map((c) => (
                          <option key={c.conditionId} value={c.conditionId}>
                            {c.name}
                          </option>
                        ))}
                    </NativeSelect>
                  </FormField>
                  <FormField label="Grade" htmlFor="le-grade">
                    <NativeSelect id="le-grade" value={f.gradeId} onChange={txt("gradeId")} disabled={!f.conditionId}>
                      <option value="">Not specified</option>
                      {(grades.data ?? [])
                        .filter((g) => g.isActive || g.gradeId === f.gradeId)
                        .sort((a, b) => a.displayOrder - b.displayOrder)
                        .map((g) => (
                          <option key={g.gradeId} value={g.gradeId}>
                            {g.name}
                          </option>
                        ))}
                    </NativeSelect>
                  </FormField>
                </div>
              </Section>

              <Section title="Price, stock and unit">
                <div className="grid gap-3 sm:grid-cols-3">
                  <FormField label="Price (AED)" htmlFor="le-price" error={priceInvalid ? "Enter a price above zero" : undefined}>
                    <Input id="le-price" type="number" inputMode="decimal" step="0.01" min="0" value={f.price} onChange={txt("price")} />
                  </FormField>
                  <FormField
                    label="Stock on hand"
                    htmlFor="le-stock"
                    hint={d.inventory ? `${formatNumber(d.inventory.reservedQuantity)} reserved for orders; can't go below that.` : undefined}
                    error={stockInvalid ? "Enter zero or more" : undefined}
                  >
                    <Input id="le-stock" type="number" inputMode="decimal" step="any" min="0" value={f.stock} onChange={txt("stock")} />
                  </FormField>
                  <FormField label="Unit" htmlFor="le-unit" hint="The price is per this unit." error={serverFields.unitId}>
                    <NativeSelect id="le-unit" value={f.unitId} onChange={txt("unitId")} searchPlaceholder="Search units…">
                      <option value="">Not specified</option>
                      {sorted((units.data ?? []).filter((u) => u.isActive || u.unitId === f.unitId)).map((u) => (
                        <option key={u.unitId} value={u.unitId}>
                          {u.name} ({u.symbol})
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <FormField
                    label="Compare-at price (AED)"
                    htmlFor="le-compare"
                    hint="Shown crossed out next to the price. Buyers still pay the price. Leave empty for none."
                    error={compareInvalid ? "Must be above the price" : serverFields.compareAtPrice}
                  >
                    <Input id="le-compare" type="number" inputMode="decimal" step="0.01" min="0" value={f.compareAt} onChange={txt("compareAt")} />
                  </FormField>
                  <FormField
                    label={`Minimum order${unitSymbol ? ` (${unitSymbol})` : ""}`}
                    htmlFor="le-moq"
                    hint="Buyers can't order less. Leave empty for no minimum."
                    error={moqInvalid ? "Must be above zero" : serverFields.minOrderQty}
                  >
                    <Input id="le-moq" type="number" inputMode="decimal" step="any" min="0" value={f.moq} onChange={txt("moq")} />
                  </FormField>
                </div>
                {d.publishedVersion && <p className="text-xs text-muted-foreground">Live price now {formatMoney(d.publishedVersion.basePrice, d.publishedVersion.currency || "AED")}.</p>}
              </Section>

              <Section title="Delivery and collection">
                <div className="grid gap-3 sm:grid-cols-4">
                  <FormField label="Weight per unit (kg)" htmlFor="le-weight" error={!pos(f.weight) ? "Above zero" : undefined}>
                    <Input id="le-weight" type="number" inputMode="decimal" step="any" min="0" value={f.weight} onChange={txt("weight")} />
                  </FormField>
                  <FormField label="Length (cm)" htmlFor="le-length" error={!pos(f.length) ? "Above zero" : undefined}>
                    <Input id="le-length" type="number" inputMode="decimal" step="any" min="0" value={f.length} onChange={txt("length")} />
                  </FormField>
                  <FormField label="Width (cm)" htmlFor="le-width" error={!pos(f.width) ? "Above zero" : undefined}>
                    <Input id="le-width" type="number" inputMode="decimal" step="any" min="0" value={f.width} onChange={txt("width")} />
                  </FormField>
                  <FormField label="Height (cm)" htmlFor="le-height" error={!pos(f.height) ? "Above zero" : undefined}>
                    <Input id="le-height" type="number" inputMode="decimal" step="any" min="0" value={f.height} onChange={txt("height")} />
                  </FormField>
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                  <label className="flex items-center gap-2">
                    <Checkbox checked={f.delivery} onCheckedChange={(v) => set({ delivery: v === true })} aria-label="Delivery available" />
                    Delivery available
                  </label>
                  <label className="flex items-center gap-2">
                    <Checkbox checked={f.selfCollection} onCheckedChange={(v) => set({ selfCollection: v === true })} aria-label="Self-collection available" />
                    Buyer can collect from the seller
                  </label>
                </div>
                {noMode && <p className="text-xs text-danger-soft-foreground">Allow delivery, collection or both, or buyers can't check out.</p>}
                <FormField
                  label="Collection instructions"
                  htmlFor="le-collect"
                  hint={`Private: not shown on the public listing. ${f.collectionNotes.length}/500`}
                  error={notesInvalid ? "Up to 500 characters" : serverFields.collectionInstructions}
                >
                  <Textarea id="le-collect" rows={2} value={f.collectionNotes} onChange={txt("collectionNotes")} disabled={!f.selfCollection} />
                </FormField>
              </Section>

              <Section title="Details for this category">
                {schema.isLoading ? (
                  <p className="text-sm text-muted-foreground">Loading the category&apos;s details…</p>
                ) : schema.error ? (
                  <Notice tone="warning">The category&apos;s details couldn&apos;t be loaded, so they can&apos;t be edited right now.</Notice>
                ) : defs.length === 0 ? (
                  <p className="text-sm text-muted-foreground">This category has no extra details.</p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {defs.map((def) => (
                      <AttributeInput
                        key={def.attributeDefinitionId}
                        def={def}
                        values={f.attrs[def.attributeDefinitionId] ?? []}
                        error={attrErrors.find(([id]) => id === def.attributeDefinitionId)?.[1] ?? serverFields[`attributes[${def.attributeDefinitionId}]`] ?? undefined}
                        onChange={(v) => set({ attrs: { ...f.attrs, [def.attributeDefinitionId]: v } })}
                      />
                    ))}
                  </div>
                )}
                {missingRequired.length > 0 && (
                  <p className="text-xs text-warning-soft-foreground">Required for approval: {missingRequired.map((x) => x.name).join(", ")}.</p>
                )}
              </Section>

              <Section title="Photos">
                <Images d={d} f={f} set={set} />
              </Section>

              <Section title="Location and expiry">
                <div className="grid gap-3 sm:grid-cols-4">
                  <FormField label="Country code" htmlFor="le-country" error={(locMissing && !f.country.trim() ? "Required: fill in country, emirate and city together, or clear all three." : undefined)} hint="e.g. AE">
                    <Input id="le-country" value={f.country} maxLength={2} onChange={(e) => set({ country: e.target.value.toUpperCase() })} />
                  </FormField>
                  <FormField label="Emirate / state" htmlFor="le-emirate" error={(locMissing && !f.emirate.trim() ? "Required: fill in country, emirate and city together, or clear all three." : undefined)}>
                    <Input id="le-emirate" value={f.emirate} maxLength={100} onChange={txt("emirate")} />
                  </FormField>
                  <FormField label="City" htmlFor="le-city" error={(locMissing && !f.city.trim() ? (f.emirate.trim() ? "Add the city. This listing was published with an emirate but no city, and the server now needs all three." : "Required: fill in country, emirate and city together, or clear all three.") : undefined) ?? serverFields.location}>
                    <Input id="le-city" value={f.city} maxLength={100} onChange={txt("city")} />
                  </FormField>
                  <FormField label="Expires on" htmlFor="le-expires">
                    <Input id="le-expires" type="date" value={f.expires} onChange={txt("expires")} />
                  </FormField>
                </div>
              </Section>

              <Section title="Status and reason">
                <FormField label="Status" htmlFor="le-status" hint={`Now ${humanize(d.status).toLowerCase()}. Pausing or archiving stops new orders only.`}>
                  <NativeSelect id="le-status" value={f.status} onChange={txt("status")}>
                    {STATUS_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
                {reviewNote && (
                  <p className="rounded-md bg-surface-muted px-3 py-2 text-xs text-muted-foreground">
                    These changes are saved as a draft update. Buyers keep seeing the live listing until the seller submits the update and it is approved and published.
                  </p>
                )}
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={f.publish} onCheckedChange={(v) => set({ publish: v === true })} aria-label="Publish if eligible" />
                  Publish straight away (admin changes go live without the seller once the backend supports it)
                </label>
                <FormField label="Reason" htmlFor="le-reason" required hint="Kept in the listing's history.">
                  <Textarea id="le-reason" rows={2} maxLength={1000} value={f.reason} onChange={txt("reason")} />
                </FormField>
              </Section>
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
