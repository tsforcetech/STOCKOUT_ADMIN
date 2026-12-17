import { describe, expect, it } from "vitest";
import type { AdminListingDetailResponse } from "@/api/types/admin-listing-edit";
import { COLUMNS, describeChanges, makeLookup, parseSheet, planRow, toRow, type Cell, type Lookups, type Schema } from "../sheet";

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

  describe("category details (attributes)", () => {
    const WARRANTY = "dddddddd-dddd-dddd-dddd-dddddddddddd";
    const FINISH = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";
    const GALV = "f1111111-1111-1111-1111-111111111111";
    const BLACK = "f2222222-2222-2222-2222-222222222222";
    const base = { description: null, isRequired: false, displayOrder: 1, minLength: null, maxLength: 100, minValue: null, maxValue: null, decimalPrecision: null, regexPattern: null, isInherited: false, sourceCategoryId: null };
    const schema = [
      { ...base, attributeDefinitionId: WARRANTY, code: "WARRANTY", name: "Warranty", dataType: "TEXT", options: [] },
      { ...base, attributeDefinitionId: FINISH, code: "FINISH", name: "Finish", dataType: "SINGLE_SELECT", options: [{ attributeOptionId: GALV, value: "Galvanised", displayOrder: 1, isActive: true, version: 1 }, { attributeOptionId: BLACK, value: "Black", displayOrder: 2, isActive: true, version: 1 }] },
    ] as unknown as Schema;
    const withAttrs = { ...detail, attributes: [{ attributeDefinitionId: FINISH, values: [GALV] }] } as unknown as AdminListingDetailResponse;
    const sheet = (cells: Record<string, Cell>, extraHead: string[]) => {
      const row = toRow(withAttrs, lookups, ["Finish"], schema);
      return [[...head, "Detail: Finish", ...extraHead], [...row, ...extraHead.map((h) => cells[h] ?? null)]] as Cell[][];
    };

    it("downloads details as readable labels", () => {
      expect(toRow(withAttrs, lookups, ["Finish", "Warranty"], schema).slice(-2)).toEqual(["Galvanised", null]);
    });

    it("a column the admin adds (Warranty) is matched by name and sent with the whole set of details", () => {
      const data = sheet({ Warranty: "2 years" }, ["Warranty"]);
      data[1][COLUMNS.length] = "black";
      const { rows } = parseSheet(data);
      expect(rows[0].details).toEqual({ Finish: "black", Warranty: "2 years" });
      const plan = planRow(withAttrs, rows[0], lookups, schema);
      expect(plan.errors).toEqual([]);
      expect(plan.changes).toEqual({ attributes: [{ attributeDefinitionId: WARRANTY, values: ["2 years"] }, { attributeDefinitionId: FINISH, values: [BLACK] }] });
      expect(describeChanges(withAttrs, plan.changes, lookups, schema)).toEqual(["Warranty: (empty) → 2 years", "Finish: Galvanised → Black"]);
    });

    it("unchanged details send nothing", () => {
      const { rows } = parseSheet(sheet({}, []));
      expect(planRow(withAttrs, rows[0], lookups, schema)).toEqual({ changes: {}, errors: [] });
    });

    it("old data the listing already has never blocks a row; only edited cells are checked", () => {
      const NEW = "c0000000-0000-0000-0000-000000000001";
      const PACKED = "c0000000-0000-0000-0000-000000000099";
      const TR = "abababab-abab-abab-abab-abababababab";
      const s3 = [{ ...base, attributeDefinitionId: TR, code: "TR", name: "Cooling capacity (TR)", dataType: "DECIMAL", options: [], decimalPrecision: 3 }] as unknown as Schema;
      const old = {
        ...detail,
        publishedVersion: { ...detail.publishedVersion, conditionId: PACKED, location: { countryCode: "AE", stateOrEmirate: "Dubai", city: null } },
        attributes: [{ attributeDefinitionId: TR, values: ["2.4990"] }],
      } as unknown as AdminListingDetailResponse;
      const lk = { ...lookups, condition: makeLookup([{ id: PACKED, name: "New, In Original Packing" }, { id: NEW, name: "New" }]) };
      const row = toRow(old, lk, ["Cooling capacity (TR)"], s3);
      row[col("condition")] = "New";
      row[COLUMNS.length] = 2.499; // Excel turns "2.4990" into a number
      const { rows } = parseSheet([[...head, "Detail: Cooling capacity (TR)"], row]);
      expect(planRow(old, rows[0], lk, s3)).toEqual({ changes: { conditionId: NEW }, errors: [] });
    });

    it("explains an unknown option and a detail the category doesn't have", () => {
      const data = sheet({ Voltage: "230 V" }, ["Voltage"]);
      data[1][COLUMNS.length] = "Chrome";
      const { rows } = parseSheet(data);
      const plan = planRow(withAttrs, rows[0], lookups, schema);
      expect(plan.changes).toEqual({});
      expect(plan.errors).toEqual([expect.stringMatching(/^Finish: “Chrome” isn't an option\. Use Galvanised, Black/), expect.stringMatching(/^“Voltage” isn't a detail of this listing's category/)]);
    });
  });
});
