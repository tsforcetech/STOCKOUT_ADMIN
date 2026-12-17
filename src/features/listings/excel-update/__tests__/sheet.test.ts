import { describe, expect, it } from "vitest";
import type { AdminListingDetailResponse } from "@/api/types/admin-listing-edit";
import { COLUMNS, makeLookup, parseSheet, planRow, toRow, type Cell, type Lookups } from "../sheet";

const L1 = "11111111-1111-1111-1111-111111111111";
const BRAND_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const BRAND_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const UNIT = "cccccccc-cccc-cccc-cccc-cccccccccccc";

const detail = {
  listingId: L1, sellerId: "s", listingNumber: "LST-11111111", status: "PUBLISHED", currentDraftVersionId: null, publishedVersionId: "v", expiresAtUtc: null,
  createdAtUtc: "2026-10-20T08:00:00", updatedAtUtc: null, publishedAtUtc: null, rowVersion: "AAAAAAAAB9E=", currentDraftVersion: null,
  publishedVersion: {
    listingVersionId: "v", versionNumber: 1, status: "PUBLISHED", requiresPhysicalInspection: false, categoryId: "c", title: "GI Pipe 2in", description: "Galvanised",
    pricingMode: "FIXED", currency: "AED", basePrice: 100, brandId: BRAND_A, conditionId: null, gradeId: null, quantityUnitId: UNIT, keyFeatures: ["Hot-dip galvanised"],
    location: { countryCode: "AE", stateOrEmirate: "Dubai", city: "Jebel Ali" },
  },
  inventory: { listingId: L1, onHandQuantity: 50, reservedQuantity: 5, sellableQuantity: 45, quantityUnitId: UNIT, rowVersion: null },
  attributes: [{ attributeDefinitionId: "attr", values: ["x"] }], media: [], auditHistory: [], allowedOperations: ["EDIT"],
} as unknown as AdminListingDetailResponse;

const lookups: Lookups = {
  brand: makeLookup([{ id: BRAND_A, name: "York" }, { id: BRAND_B, name: "Carrier" }]),
  condition: makeLookup([]),
  grade: makeLookup([]),
  unit: makeLookup([{ id: UNIT, name: "Piece (pc)", aliases: ["Piece", "pc"] }]),
};

const head = COLUMNS.map((c) => c.header);
const sheetWith = (edit: (row: Cell[]) => void): Cell[][] => {
  const row = toRow(detail, lookups);
  edit(row);
  return [head, row];
};
const col = (key: string) => COLUMNS.findIndex((c) => c.key === key);

describe("Excel listing update sheet", () => {
  it("writes the current values with names, not IDs", () => {
    const row = toRow(detail, lookups);
    expect(row[col("listingId")]).toBe(L1);
    expect(row[col("version")]).toBe("AAAAAAAAB9E=");
    expect(row[col("brand")]).toBe("York");
    expect(row[col("unit")]).toBe("Piece (pc)");
    expect(row[col("price")]).toBe(100);
    expect(row[col("stock")]).toBe(50);
    expect(row[col("keyFeatures")]).toBe("Hot-dip galvanised");
  });

  it("an unchanged sheet produces no changes", () => {
    const { rows, errors } = parseSheet(sheetWith(() => {}));
    expect(errors).toEqual([]);
    expect(planRow(detail, rows[0], lookups)).toEqual({ changes: {}, errors: [] });
  });

  it("sends only the edited fields, resolving names to IDs; attributes and photos are never sent", () => {
    const { rows } = parseSheet(
      sheetWith((r) => {
        r[col("description")] = "New long description";
        r[col("brand")] = "carrier";
        r[col("price")] = 120;
        r[col("stock")] = "60";
        r[col("keyFeatures")] = "Hot-dip galvanised\n- BS 1387 medium";
      }),
    );
    const plan = planRow(detail, rows[0], lookups);
    expect(plan.errors).toEqual([]);
    expect(plan.changes).toEqual({ description: "New long description", brandId: BRAND_B, price: 120, stockQuantity: 60, keyFeatures: ["Hot-dip galvanised", "BS 1387 medium"] });
  });

  it("matches columns by heading, so reordered or removed columns still work", () => {
    const full = sheetWith((r) => (r[col("title")] = "GI Pipe 2 inch"));
    const keep = [col("title"), col("version"), col("listingId")];
    const { rows, errors } = parseSheet(full.map((r) => keep.map((i) => r[i])));
    expect(errors).toEqual([]);
    expect(planRow(detail, rows[0], lookups).changes).toEqual({ title: "GI Pipe 2 inch" });
  });

  it("reports bad cells instead of sending them", () => {
    const { rows } = parseSheet(
      sheetWith((r) => {
        r[col("price")] = "abc";
        r[col("brand")] = "Unknown Co";
        r[col("delivery")] = "maybe";
        r[col("title")] = "";
      }),
    );
    const plan = planRow(detail, rows[0], lookups);
    expect(plan.changes).toEqual({});
    expect(plan.errors).toEqual(expect.arrayContaining([expect.stringMatching(/^Title can't be empty/), expect.stringMatching(/^Price:/), expect.stringMatching(/Brand “Unknown Co”/), expect.stringMatching(/^Delivery: write Yes or No/)]));
  });

  it("rejects a sheet without listing IDs, edited IDs and duplicate rows", () => {
    expect(parseSheet([["Title"], ["x"]]).errors[0]).toMatch(/Listing ID/);
    const row = toRow(detail, lookups);
    const bad = [...row];
    bad[col("listingId")] = "LST-1";
    const { rows, errors } = parseSheet([head, row, row, bad]);
    expect(rows).toHaveLength(1);
    expect(errors).toEqual([expect.stringMatching(/^Row 3: this listing is already on row 2/), expect.stringMatching(/^Row 4: the Listing ID/)]);
  });
});
