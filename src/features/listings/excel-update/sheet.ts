import type { AdminEditListingRequest, AdminListingDetailResponse } from "@/api/types/admin-listing-edit";
import { buildChanges, initial, type Form } from "../edit-listing";
import { keyFeatureErrors, keyFeaturesPayload } from "../key-features";

/**
 * Excel bulk update: the admin downloads the selected listings as a sheet, edits any cells, and uploads it again.
 * Each row is compared with the listing as it is now and only the changed fields are sent, through the same
 * single-listing admin edit (PATCH /admin/listings/{id}) and the same change rules as the Edit dialog.
 *
 * Attributes (category details), the category itself and photos are not in the sheet: they depend on the category
 * schema and on uploads, so they stay in the Edit dialog.
 */

export type Cell = string | number | boolean | Date | null | undefined;
export const SHEET_NAME = "Listings";
export const MAX_ROWS = 500;

type Key =
  | "listingNumber"
  | "listingId"
  | "version"
  | "title"
  | "description"
  | "keyFeatures"
  | "brand"
  | "condition"
  | "grade"
  | "unit"
  | "price"
  | "compareAt"
  | "moq"
  | "stock"
  | "weight"
  | "length"
  | "width"
  | "height"
  | "selfCollection"
  | "delivery"
  | "collectionNotes"
  | "emirate"
  | "city"
  | "expires";

/** Sheet columns, in order. `locked` columns identify the row and must not be edited. */
export const COLUMNS: { key: Key; header: string; locked?: boolean; width?: number }[] = [
  { key: "listingNumber", header: "Listing number (do not edit)", locked: true, width: 18 },
  { key: "listingId", header: "Listing ID (do not edit)", locked: true, width: 38 },
  { key: "version", header: "Version (do not edit)", locked: true, width: 16 },
  { key: "title", header: "Title", width: 40 },
  { key: "description", header: "Description", width: 60 },
  { key: "keyFeatures", header: "Key features (one per line)", width: 40 },
  { key: "brand", header: "Brand", width: 18 },
  { key: "condition", header: "Condition", width: 16 },
  { key: "grade", header: "Grade", width: 14 },
  { key: "unit", header: "Unit", width: 14 },
  { key: "price", header: "Price (AED)", width: 12 },
  { key: "compareAt", header: "Compare-at price (AED)", width: 14 },
  { key: "moq", header: "Minimum order", width: 12 },
  { key: "stock", header: "Stock", width: 10 },
  { key: "weight", header: "Weight per unit (kg)", width: 12 },
  { key: "length", header: "Length (cm)", width: 10 },
  { key: "width", header: "Width (cm)", width: 10 },
  { key: "height", header: "Height (cm)", width: 10 },
  { key: "selfCollection", header: "Self collection (Yes/No)", width: 12 },
  { key: "delivery", header: "Delivery (Yes/No)", width: 12 },
  { key: "collectionNotes", header: "Collection instructions", width: 30 },
  { key: "emirate", header: "Emirate", width: 14 },
  { key: "city", header: "City", width: 14 },
  { key: "expires", header: "Expires on (YYYY-MM-DD)", width: 14 },
];

/** Plain-words labels for the change list. */
export const FIELD_LABELS: Record<string, string> = {
  title: "Title",
  description: "Description",
  keyFeatures: "Key features",
  brandId: "Brand",
  conditionId: "Condition",
  gradeId: "Grade",
  quantityUnitId: "Unit",
  price: "Price",
  compareAtPrice: "Compare-at price",
  minOrderQty: "Minimum order",
  stockQuantity: "Stock",
  weightPerUnitKg: "Weight",
  lengthCm: "Length",
  widthCm: "Width",
  heightCm: "Height",
  selfCollectionEligible: "Self collection",
  deliveryEligible: "Delivery",
  collectionInstructions: "Collection instructions",
  location: "Location",
  expiresAtUtc: "Expiry",
};

/** id ↔ name for one catalog list. Names match case-insensitively; units also by symbol or "Name (symbol)". */
export interface Lookup {
  name: (id: string) => string | undefined;
  id: (name: string) => string | undefined;
}

export interface Lookups {
  brand: Lookup;
  condition: Lookup;
  grade: Lookup;
  unit: Lookup;
}

export function makeLookup(items: { id: string; name: string; aliases?: string[] }[]): Lookup {
  const names = new Map(items.map((i) => [i.id, i.name]));
  const ids = new Map<string, string>();
  for (const i of items) for (const n of [i.name, ...(i.aliases ?? [])]) if (n && !ids.has(n.trim().toLowerCase())) ids.set(n.trim().toLowerCase(), i.id);
  return { name: (id) => names.get(id), id: (name) => ids.get(name.trim().toLowerCase()) };
}

const yesNo = (b: boolean) => (b ? "Yes" : "No");
const numOrNull = (v: string): number | null => (v.trim() === "" ? null : Number(v));

/** One sheet row for a listing, with the values it has now (the candidate version when there is one). */
export function toRow(d: AdminListingDetailResponse, lookups: Lookups): Cell[] {
  const o = initial(d);
  const byId = (l: Lookup, id: string) => (id ? (l.name(id) ?? id) : null);
  const v: Record<Key, Cell> = {
    listingNumber: d.listingNumber,
    listingId: d.listingId,
    version: d.rowVersion,
    title: o.title,
    description: o.description || null,
    keyFeatures: o.keyFeatures.length ? o.keyFeatures.join("\n") : null,
    brand: byId(lookups.brand, o.brandId),
    condition: byId(lookups.condition, o.conditionId),
    grade: byId(lookups.grade, o.gradeId),
    unit: byId(lookups.unit, o.unitId),
    price: numOrNull(o.price),
    compareAt: numOrNull(o.compareAt),
    moq: numOrNull(o.moq),
    stock: numOrNull(o.stock),
    weight: numOrNull(o.weight),
    length: numOrNull(o.length),
    width: numOrNull(o.width),
    height: numOrNull(o.height),
    selfCollection: yesNo(o.selfCollection),
    delivery: yesNo(o.delivery),
    collectionNotes: o.collectionNotes || null,
    emirate: o.emirate || null,
    city: o.city || null,
    expires: o.expires || null,
  };
  return COLUMNS.map((c) => v[c.key]);
}

export interface SheetRow {
  /** 1-based row number in Excel. */
  rowNumber: number;
  listingId: string;
  version: string;
  /** Only the columns present in the sheet; values as text. */
  values: Partial<Record<Key, string>>;
}

export interface ParsedSheet {
  rows: SheetRow[];
  /** Problems with the file itself (missing ID column, duplicates, too many rows). */
  errors: string[];
}

const norm = (s: unknown) =>
  String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

function cellText(c: Cell): string {
  if (c == null) return "";
  if (c instanceof Date) return Number.isNaN(c.getTime()) ? "" : c.toISOString().slice(0, 10);
  if (typeof c === "boolean") return c ? "Yes" : "No";
  return String(c).replace(/\r\n?/g, "\n").trim();
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads the uploaded rows (first row = headings). Columns are matched by heading, so the order may change. */
export function parseSheet(data: Cell[][]): ParsedSheet {
  const head = (data[0] ?? []).map(norm);
  // A heading matches its full text or the text before " (".
  const index = new Map<Key, number>();
  for (const c of COLUMNS) {
    const full = norm(c.header);
    const short = norm(c.header.replace(/\s*\(.*\)\s*$/, ""));
    const i = head.findIndex((h) => h === full || h === short || h.replace(/\s*\(.*\)\s*$/, "") === short);
    if (i >= 0) index.set(c.key, i);
  }
  const errors: string[] = [];
  if (!index.has("listingId")) return { rows: [], errors: ["This isn't the listings update sheet: the “Listing ID” column is missing. Download the sheet from StockOut first."] };
  if (!index.has("version")) errors.push("The “Version” column is missing, so changes made by others since the download can't be detected. Download the sheet again.");

  const rows: SheetRow[] = [];
  const seen = new Map<string, number>();
  data.slice(1).forEach((r, i) => {
    if (!r || r.every((c) => cellText(c) === "")) return;
    const rowNumber = i + 2;
    const listingId = cellText(r[index.get("listingId")!]);
    if (!GUID.test(listingId)) {
      errors.push(`Row ${rowNumber}: the Listing ID is missing or was changed. Don't edit that column.`);
      return;
    }
    if (seen.has(listingId.toLowerCase())) {
      errors.push(`Row ${rowNumber}: this listing is already on row ${seen.get(listingId.toLowerCase())}. Keep one row per listing.`);
      return;
    }
    seen.set(listingId.toLowerCase(), rowNumber);
    const values: Partial<Record<Key, string>> = {};
    for (const [k, col] of index) if (!COLUMNS.find((c) => c.key === k)?.locked) values[k] = cellText(r[col]);
    rows.push({ rowNumber, listingId, version: index.has("version") ? cellText(r[index.get("version")!]) : "", values });
  });
  if (rows.length > MAX_ROWS) errors.push(`The sheet has ${rows.length} listings. Upload up to ${MAX_ROWS} at a time.`);
  return { rows, errors };
}

export type RowChanges = Omit<AdminEditListingRequest, "reason" | "rowVersion">;

export interface RowPlan {
  changes: RowChanges;
  /** Cell problems; when present the row is not sent. */
  errors: string[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Turns one sheet row into the changes for its listing (only what differs from the listing now). */
export function planRow(d: AdminListingDetailResponse, row: SheetRow, lookups: Lookups): RowPlan {
  const f: Form = { ...initial(d), status: "", reason: "", publish: false };
  const errors: string[] = [];
  const v = row.values;
  const has = (k: Key) => v[k] !== undefined;

  const required = (k: "title" | "price" | "stock", label: string) => {
    if (has(k) && v[k] === "") errors.push(`${label} can't be empty.`);
  };
  required("title", "Title");
  required("price", "Price");
  required("stock", "Stock");
  if (has("title") && v.title) f.title = v.title;
  if (has("description")) f.description = v.description!;
  if (has("collectionNotes")) f.collectionNotes = v.collectionNotes!;

  if (has("keyFeatures")) {
    const list = v.keyFeatures!.split("\n").map((s) => s.replace(/^\s*[-•*]\s*/, "").trim());
    const kf = keyFeatureErrors(list);
    if (kf.list) errors.push(`Key features: ${kf.list}`);
    for (const [i, msg] of Object.entries(kf.rows)) errors.push(`Key feature ${Number(i) + 1}: ${msg}`);
    f.keyFeatures = keyFeaturesPayload(list);
  }

  const named = (k: "brand" | "condition" | "grade" | "unit", field: "brandId" | "conditionId" | "gradeId" | "unitId", label: string) => {
    if (!has(k)) return;
    const name = v[k]!;
    if (name === "") {
      // A listing without a unit exports an empty cell; only clearing an existing unit is an error.
      if (k === "unit") {
        if (f[field]) errors.push("Unit can't be empty.");
      }
      else f[field] = "";
      return;
    }
    // Unchanged text keeps the current ID even if the catalog name can't be resolved (e.g. a deactivated item).
    const current = f[field] ? lookups[k].name(f[field]) : undefined;
    if (current !== undefined && norm(current) === norm(name)) return;
    if (f[field] && norm(name) === norm(f[field])) return;
    const id = lookups[k].id(name);
    if (!id) errors.push(`${label} “${name}” isn't in the catalog. Use the name exactly as it appears in Catalog.`);
    else f[field] = id;
  };
  named("brand", "brandId", "Brand");
  named("condition", "conditionId", "Condition");
  named("grade", "gradeId", "Grade");
  named("unit", "unitId", "Unit");

  const numeric = (k: "price" | "compareAt" | "moq" | "stock" | "weight" | "length" | "width" | "height", label: string, rule: (n: number) => boolean, ruleText: string) => {
    if (!has(k) || v[k] === "") {
      if (has(k) && k !== "price" && k !== "stock") f[k] = "";
      return;
    }
    const n = Number(v[k]!.replace(/,/g, ""));
    if (!Number.isFinite(n) || !rule(n)) errors.push(`${label}: ${ruleText}`);
    else f[k] = String(n);
  };
  numeric("price", "Price", (n) => n > 0, "enter a number above zero.");
  numeric("compareAt", "Compare-at price", (n) => n > 0, "enter a number above zero, or leave it empty for none.");
  numeric("moq", "Minimum order", (n) => n > 0, "enter a number above zero, or leave it empty.");
  numeric("stock", "Stock", (n) => n >= 0, "enter zero or more.");
  numeric("weight", "Weight", (n) => n > 0, "enter a number above zero, or leave it empty.");
  numeric("length", "Length", (n) => n > 0, "enter a number above zero, or leave it empty.");
  numeric("width", "Width", (n) => n > 0, "enter a number above zero, or leave it empty.");
  numeric("height", "Height", (n) => n > 0, "enter a number above zero, or leave it empty.");
  if (f.compareAt !== "" && f.price !== "" && Number(f.compareAt) <= Number(f.price) && (has("compareAt") || has("price")))
    errors.push("Compare-at price must be above the price. Leave it empty for none.");

  const bool = (k: "selfCollection" | "delivery", label: string) => {
    if (!has(k) || v[k] === "") return;
    const t = norm(v[k]);
    if (["yes", "y", "true", "1"].includes(t)) f[k] = true;
    else if (["no", "n", "false", "0"].includes(t)) f[k] = false;
    else errors.push(`${label}: write Yes or No.`);
  };
  bool("selfCollection", "Self collection");
  bool("delivery", "Delivery");
  if ((has("selfCollection") || has("delivery")) && !f.selfCollection && !f.delivery) errors.push("Allow self collection, delivery or both.");

  if (has("emirate")) f.emirate = v.emirate!;
  if (has("city")) f.city = v.city!;
  if ((has("emirate") || has("city")) && (f.emirate || f.city) && !(f.emirate && f.city)) errors.push("Fill in both emirate and city, or clear both.");
  if ((has("emirate") || has("city")) && f.emirate && f.city && !f.country) f.country = "AE";
  const o = initial(d);
  // Clearing both removes the location; a listing that had none (or only a country) stays as it was.
  if ((has("emirate") || has("city")) && !f.emirate && !f.city && (o.emirate || o.city)) f.country = "";

  if (has("expires")) {
    if (v.expires === "") f.expires = "";
    else if (!DATE.test(v.expires!) || Number.isNaN(Date.parse(v.expires!))) errors.push("Expires on: use the date format YYYY-MM-DD.");
    else f.expires = v.expires!;
  }

  // Attributes and photos aren't in the sheet: buildChanges sees them as unchanged and leaves them out.
  return { changes: errors.length ? {} : buildChanges(d, f, null), errors };
}

/** The changed fields as "Label: old → new" lines for the review table. */
export function describeChanges(d: AdminListingDetailResponse, c: RowChanges, lookups: Lookups): string[] {
  const o = initial(d);
  const show = (x: unknown) => (x == null || x === "" ? "(empty)" : Array.isArray(x) ? (x.length ? x.join(" · ") : "(none)") : typeof x === "boolean" ? (x ? "Yes" : "No") : String(x));
  const cut = (s: string) => (s.length > 80 ? `${s.slice(0, 77)}…` : s);
  const name = (l: Lookup, id: string | null | undefined) => (id ? (l.name(id) ?? id) : null);
  const before: Record<string, unknown> = {
    title: o.title,
    description: o.description,
    keyFeatures: o.keyFeatures,
    brandId: name(lookups.brand, o.brandId),
    conditionId: name(lookups.condition, o.conditionId),
    gradeId: name(lookups.grade, o.gradeId),
    quantityUnitId: name(lookups.unit, o.unitId),
    price: o.price,
    compareAtPrice: o.compareAt,
    minOrderQty: o.moq,
    stockQuantity: o.stock,
    weightPerUnitKg: o.weight,
    lengthCm: o.length,
    widthCm: o.width,
    heightCm: o.height,
    selfCollectionEligible: o.selfCollection,
    deliveryEligible: o.delivery,
    collectionInstructions: o.collectionNotes,
    location: o.emirate || o.city ? `${o.city}, ${o.emirate}` : null,
    expiresAtUtc: o.expires,
  };
  const after = (k: string, val: unknown): unknown => {
    if (k === "brandId") return name(lookups.brand, val as string | null);
    if (k === "conditionId") return name(lookups.condition, val as string | null);
    if (k === "gradeId") return name(lookups.grade, val as string | null);
    if (k === "quantityUnitId") return name(lookups.unit, val as string | null);
    if (k === "location") return val ? `${(val as { city: string }).city}, ${(val as { stateOrEmirate: string }).stateOrEmirate}` : null;
    if (k === "expiresAtUtc") return typeof val === "string" ? val.slice(0, 10) : val;
    return val;
  };
  return Object.entries(c).map(([k, val]) => `${FIELD_LABELS[k] ?? k}: ${cut(show(before[k]))} → ${cut(show(after(k, val)))}`);
}

/** Runs `fn` over `items` with at most `limit` in flight; results keep the input order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
