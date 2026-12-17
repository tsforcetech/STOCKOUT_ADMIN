import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ListingsPage from "../../listings-page";
import { RequireAuth } from "@/lib/auth/guards";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch, type MockRoute } from "@/test/http";
import type { AdminListingDetailResponse } from "@/api/types/admin-listing-edit";
import { COLUMNS, makeLookup, toRow, type Cell } from "../sheet";

const sheet = vi.hoisted(() => ({ data: [] as unknown[][] }));
vi.mock("read-excel-file/universal", () => ({ default: async () => [{ sheet: "Listings", data: sheet.data }] }));

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const L1 = "11111111-1111-1111-1111-111111111111";
const L2 = "66666666-6666-6666-6666-666666666666";
const item = (listingId: string, title: string) => ({
  listingId, sellerId: "22222222-2222-2222-2222-222222222222", listingNumber: `LST-${listingId.slice(0, 8).toUpperCase()}`, title, categoryId: "c", categoryName: "Pipes", status: "PUBLISHED",
  currentDraftVersionId: null, currentDraftVersionStatus: null, publishedVersionId: "55555555-5555-5555-5555-555555555555", primaryFileAssetId: null, requiresPhysicalInspection: false,
  isApprovedAwaitingPublication: false, isApprovedAwaitingInitialPublication: false, isApprovedAwaitingReplacementPublication: false, createdAtUtc: "2026-10-20T08:00:00", updatedAtUtc: null, publishedAtUtc: "2026-10-21T08:00:00",
  allowedOperations: ["EDIT"],
});
const detail = (listingId: string, title: string, rowVersion: string) =>
  ({
    listingId, sellerId: "s", listingNumber: `LST-${listingId.slice(0, 8).toUpperCase()}`, status: "PUBLISHED", currentDraftVersionId: null, publishedVersionId: "v", expiresAtUtc: null,
    createdAtUtc: "2026-10-20T08:00:00", updatedAtUtc: null, publishedAtUtc: null, rowVersion, currentDraftVersion: null,
    publishedVersion: { listingVersionId: "v", versionNumber: 1, status: "PUBLISHED", requiresPhysicalInspection: false, categoryId: "c", title, description: "Old", pricingMode: "FIXED", currency: "AED", basePrice: 100, brandId: null, conditionId: null, gradeId: null, quantityUnitId: null, location: null },
    inventory: { listingId, onHandQuantity: 50, reservedQuantity: 0, sellableQuantity: 50, quantityUnitId: null, rowVersion: null },
    attributes: [], media: [], auditHistory: [], allowedOperations: ["EDIT"],
  }) as unknown as AdminListingDetailResponse;

const routes = [
  { element: <RequireAuth />, children: [{ path: "/listings", element: <ListingsPage /> }] },
  { path: "/login", element: <div>login</div> },
];
const ok = <T,>(data: T) => ({ body: { success: true, data } });
const none = makeLookup([]);
const lookups = { brand: none, condition: none, grade: none, unit: none };

function api(extra: MockRoute[]) {
  return mockFetch([
    ...extra,
    ...sessionRoutes(["catalog:listings:view", "catalog:listings:edit"]),
    { method: "GET", path: /\/api\/v1\/admin\/catalog\/(brands|units|conditions|grades|categories)$/, respond: () => ok([]) },
    { method: "GET", path: "/api/v1/admin/catalog/listings", respond: () => ok({ items: [item(L1, "GI Pipe 2in"), item(L2, "GI Elbow")], page: 1, pageSize: 20, totalCount: 2, allowedOperations: ["BULK_EDIT"] }) },
  ]);
}

describe("Excel listing update", () => {
  it("uploads an edited sheet, shows the changes, skips a row changed since the download, and saves the rest with the reason", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const d1 = detail(L1, "GI Pipe 2in", "AAAAAAAAB9E=");
    const d2Old = detail(L2, "GI Elbow", "AAAAAAAAB9A=");
    const d2Now = detail(L2, "GI Elbow", "AAAAAAAAC00="); // the seller saved after the download
    const r1 = toRow(d1, lookups);
    r1[COLUMNS.findIndex((c) => c.key === "description")] = "New description from Excel";
    const r2 = toRow(d2Old, lookups);
    r2[COLUMNS.findIndex((c) => c.key === "price")] = 90;
    sheet.data = [COLUMNS.map((c) => c.header), r1, r2] as Cell[][];

    const { calls } = api([
      { method: "GET", path: `/api/v1/admin/listings/${L1}`, respond: () => ok(d1) },
      { method: "GET", path: `/api/v1/admin/listings/${L2}`, respond: () => ok(d2Now) },
      { method: "PATCH", path: `/api/v1/admin/listings/${L1}`, respond: () => ok({ listingId: L1, status: "PUBLISHED", resultingState: "APPROVAL_REQUIRED", resultingStateMessage: "Approval required", draftVersionId: "d", publishedVersionId: "v", rowVersion: "x", auditId: "a", allowedOperations: [] }) },
    ]);
    renderWithApp(routes, "/listings");
    await screen.findByText("GI Elbow");
    await userEvent.click(screen.getByRole("button", { name: /Excel update/ }));
    const dlg = await screen.findByRole("dialog");
    const file = new File(["x"], "listings.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    await userEvent.upload(within(dlg).getByLabelText("Upload edited Excel file"), file);

    expect(await within(dlg).findByText("Description: Old → New description from Excel")).toBeInTheDocument();
    expect(within(dlg).getByText("Changed since download")).toBeInTheDocument();
    const update = within(dlg).getByRole("button", { name: "Update 1 listing" });
    expect(update).toBeDisabled(); // reason missing
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Catalogue clean-up");
    await userEvent.click(update);

    expect(await within(dlg).findByText("Updated")).toBeInTheDocument();
    const patches = calls.filter((c) => c.method === "PATCH");
    expect(patches).toHaveLength(1);
    expect(patches[0].body).toEqual({ description: "New description from Excel", reason: "Catalogue clean-up", rowVersion: "AAAAAAAAB9E=", publishIfEligible: true });
    expect(patches[0].headers.get("X-Idempotency-Key")).toBeTruthy();
  });

  it("a Warranty column added by the admin updates that category detail; a column that matches no detail is reported and ignored", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const WARRANTY = "dddddddd-dddd-dddd-dddd-dddddddddddd";
    const d1 = detail(L1, "GI Pipe 2in", "AAAAAAAAB9E=");
    sheet.data = [
      [...COLUMNS.map((c) => c.header), "Warranty", "Colour code"],
      [...toRow(d1, lookups), "2 years", "RAL 9010"],
    ] as Cell[][];
    const schema = [{ attributeDefinitionId: WARRANTY, code: "WARRANTY", name: "Warranty", description: null, dataType: "TEXT", isRequired: false, displayOrder: 1, minLength: null, maxLength: 100, minValue: null, maxValue: null, decimalPrecision: null, regexPattern: null, options: [], isInherited: false, sourceCategoryId: null }];
    const { calls } = api([
      { method: "GET", path: `/api/v1/admin/listings/${L1}`, respond: () => ok(d1) },
      { method: "GET", path: "/api/v1/catalog/categories/c/attributes", respond: () => ok(schema) },
      { method: "PATCH", path: `/api/v1/admin/listings/${L1}`, respond: () => ok({ listingId: L1, status: "PUBLISHED", resultingState: "PUBLISHED_ACTIVE", resultingStateMessage: "Published change active", draftVersionId: null, publishedVersionId: "v2", rowVersion: "x", auditId: "a", allowedOperations: [] }) },
    ]);
    renderWithApp(routes, "/listings");
    await screen.findByText("GI Elbow");
    await userEvent.click(screen.getByRole("button", { name: /Excel update/ }));
    const dlg = await screen.findByRole("dialog");
    await userEvent.upload(within(dlg).getByLabelText("Upload edited Excel file"), new File(["x"], "listings.xlsx"));

    expect(await within(dlg).findByText("Warranty: (empty) → 2 years")).toBeInTheDocument();
    expect(within(dlg).getByText(/Column “Colour code” isn't a category detail of these listings/)).toBeInTheDocument();
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Add warranty");
    await userEvent.click(within(dlg).getByRole("button", { name: "Update 1 listing" }));
    expect(await within(dlg).findByText("Updated")).toBeInTheDocument();
    expect(within(dlg).getByText("Saved. The change is live.")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ attributes: [{ attributeDefinitionId: WARRANTY, values: ["2 years"] }], reason: "Add warranty", rowVersion: "AAAAAAAAB9E=", publishIfEligible: true });
  });
});
