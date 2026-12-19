import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ListingsPage from "../listings-page";
import { RequireAuth } from "@/lib/auth/guards";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch, type MockRoute } from "@/test/http";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const L1 = "11111111-1111-1111-1111-111111111111";
const L2 = "66666666-6666-6666-6666-666666666666";
const item = (listingId: string, title: string, ops: string[] = ["EDIT"]) => ({
  listingId, sellerId: "22222222-2222-2222-2222-222222222222", listingNumber: `LST-${listingId.slice(0, 8)}`, title, categoryId: "c", categoryName: "Pipes", status: "PUBLISHED",
  currentDraftVersionId: null, currentDraftVersionStatus: null, publishedVersionId: "55555555-5555-5555-5555-555555555555", primaryFileAssetId: null, requiresPhysicalInspection: false,
  isApprovedAwaitingPublication: false, isApprovedAwaitingInitialPublication: false, isApprovedAwaitingReplacementPublication: false, createdAtUtc: "2026-10-20T08:00:00", updatedAtUtc: null, publishedAtUtc: "2026-10-21T08:00:00",
  allowedOperations: ops,
});
const detail = {
  listingId: L1, sellerId: "s", listingNumber: "LST-11111111", status: "PUBLISHED", currentDraftVersionId: null, publishedVersionId: "v", expiresAtUtc: null, createdAtUtc: "2026-10-20T08:00:00", updatedAtUtc: null, publishedAtUtc: null,
  rowVersion: "AAAAAAAAB9E=", currentDraftVersion: null,
  publishedVersion: { listingVersionId: "v", versionNumber: 1, status: "PUBLISHED", requiresPhysicalInspection: false, categoryId: "c", title: "GI Pipe 2in", description: "Galvanised", pricingMode: "FIXED", currency: "AED", basePrice: 100, brandId: null, conditionId: null, gradeId: null, quantityUnitId: null, location: null },
  inventory: { listingId: L1, onHandQuantity: 50, reservedQuantity: 5, sellableQuantity: 45, quantityUnitId: null, rowVersion: null },
  attributes: [], media: [], auditHistory: [], allowedOperations: ["EDIT"],
};
const routes = [
  { element: <RequireAuth />, children: [{ path: "/listings", element: <ListingsPage /> }] },
  { path: "/login", element: <div>login</div> },
];
const ok = <T,>(data: T) => ({ body: { success: true, data } });

function api(extra: MockRoute[], listOps: string[] = ["BULK_EDIT"]) {
  return mockFetch([
    ...extra,
    ...sessionRoutes(["catalog:listings:view"]),
    { method: "GET", path: "/api/v1/admin/catalog/categories", respond: () => ok([]) },
    { method: "GET", path: "/api/v1/admin/catalog/listings", respond: () => ok({ items: [item(L1, "GI Pipe 2in"), item(L2, "GI Elbow", [])], page: 1, pageSize: 20, totalCount: 2, allowedOperations: listOps }) },
  ]);
}

describe("E9 admin listing edit", () => {
  it("legacy listing with an incomplete location: points at the empty City field and holds the save until it's filled", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const legacy = { ...detail, publishedVersion: { ...detail.publishedVersion, location: { countryCode: "AE", stateOrEmirate: "DUBAI", city: "" } } };
    api([{ method: "GET", path: `/api/v1/admin/listings/${L1}`, respond: () => ok(legacy) }]);
    renderWithApp(routes, "/listings");
    await screen.findByText("GI Elbow");
    await userEvent.click(screen.getByRole("button", { name: "Edit listing" }));
    const dlg = await screen.findByRole("dialog");
    await userEvent.type(await within(dlg).findByLabelText(/^Title/), " x");
    expect(within(dlg).getByText(/fill in country, emirate and city together/)).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Save changes" })).toBeDisabled();
    await userEvent.type(within(dlg).getByLabelText("City"), "Jebel Ali");
    expect(within(dlg).queryByText(/fill in country, emirate and city together/)).not.toBeInTheDocument();
  });

  it("edits only the changed fields with a reason and the listing rowVersion; shows the server's resulting state", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = api([
      { method: "GET", path: `/api/v1/admin/listings/${L1}`, respond: () => ok(detail) },
      { method: "PATCH", path: `/api/v1/admin/listings/${L1}`, respond: () => ok({ listingId: L1, status: "PUBLISHED", resultingState: "APPROVAL_REQUIRED", resultingStateMessage: "Approval required", draftVersionId: "d", publishedVersionId: "v", rowVersion: "AAAAAAAAB9I=", auditId: "a", allowedOperations: ["EDIT"] }) },
    ]);
    renderWithApp(routes, "/listings");
    await screen.findByText("GI Elbow");
    // EDIT only where the server allows it.
    expect(screen.getAllByRole("button", { name: "Edit listing" })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Edit listing" }));
    const dlg = await screen.findByRole("dialog");
    const price = await within(dlg).findByLabelText(/Price \(AED\)/);
    expect(price).toHaveValue(100);
    await userEvent.clear(price);
    await userEvent.type(price, "120");
    const save = within(dlg).getByRole("button", { name: "Save changes" });
    expect(save).toBeDisabled(); // reason missing
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Seller-confirmed correction");
    await userEvent.click(save);
    expect(await within(dlg).findByText("Approval required")).toBeInTheDocument();
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.body).toEqual({ price: 120, reason: "Seller-confirmed correction", rowVersion: "AAAAAAAAB9E=", publishIfEligible: true });
    expect(patch.headers.get("X-Idempotency-Key")).toBeTruthy();
  });

  it("FE18 LC08: a saved edit whose publish failed says so and keeps the edit", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    api([
      { method: "GET", path: `/api/v1/admin/listings/${L1}`, respond: () => ok(detail) },
      {
        method: "PATCH",
        path: `/api/v1/admin/listings/${L1}`,
        respond: () => ok({ listingId: L1, status: "DRAFT", resultingState: "PUBLICATION_REQUIRED", resultingStateMessage: "Publication required", draftVersionId: "d", publishedVersionId: "v", rowVersion: "x", auditId: "a", allowedOperations: ["EDIT"], editCommitted: true, publishAttempted: true, publishSucceeded: false, publishFailureCode: "PRIMARY_IMAGE_MISSING", publishFailureMessage: "Primary image missing." }),
      },
    ]);
    renderWithApp(routes, "/listings");
    await screen.findByText("GI Elbow");
    await userEvent.click(screen.getByRole("button", { name: "Edit listing" }));
    const dlg = await screen.findByRole("dialog");
    const price = await within(dlg).findByLabelText(/Price \(AED\)/);
    await userEvent.clear(price);
    await userEvent.type(price, "120");
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Fix price");
    await userEvent.click(within(dlg).getByRole("button", { name: "Save changes" }));
    expect(await within(dlg).findByText("Saved, but not published")).toBeInTheDocument();
    expect(within(dlg).getByText(/Primary image missing\. Your edit is kept/)).toBeInTheDocument();
  });

  it("BE-1: key features are sent only when changed, in order; removing all sends [] to clear", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const kf = { ...detail, publishedVersion: { ...detail.publishedVersion, keyFeatures: ["Hot-dip galvanised", "BS 1387 medium"] } };
    const { calls } = api([
      { method: "GET", path: `/api/v1/admin/listings/${L1}`, respond: () => ok(kf) },
      { method: "PATCH", path: `/api/v1/admin/listings/${L1}`, respond: () => ok({ listingId: L1, status: "PUBLISHED", resultingState: "APPROVAL_REQUIRED", resultingStateMessage: "Approval required", draftVersionId: "d", publishedVersionId: "v", rowVersion: "x", auditId: "a", allowedOperations: ["EDIT"] }) },
    ]);
    renderWithApp(routes, "/listings");
    await screen.findByText("GI Elbow");
    await userEvent.click(screen.getByRole("button", { name: "Edit listing" }));
    const dlg = await screen.findByRole("dialog");
    expect(await within(dlg).findByLabelText("Key feature 1")).toHaveValue("Hot-dip galvanised");
    await userEvent.click(within(dlg).getByRole("button", { name: "Remove key feature 2" }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Remove key feature 1" }));
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Seller asked to clear");
    await userEvent.click(within(dlg).getByRole("button", { name: "Save changes" }));
    expect(await within(dlg).findByText("Approval required")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ keyFeatures: [], reason: "Seller asked to clear", rowVersion: "AAAAAAAAB9E=", publishIfEligible: true });
  });

  it("v1.4 L4: compare-at price, minimum order, weight and fulfilment flags are sent only when changed; empty clears", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const l4 = { ...detail, publishedVersion: { ...detail.publishedVersion, compareAtPrice: 130, minOrderQty: null, weightPerUnitKg: null, selfCollectionEligible: null, deliveryEligible: true, collectionInstructions: null } };
    const { calls } = api([
      { method: "GET", path: `/api/v1/admin/listings/${L1}`, respond: () => ok(l4) },
      { method: "PATCH", path: `/api/v1/admin/listings/${L1}`, respond: () => ok({ listingId: L1, status: "PUBLISHED", resultingState: "APPROVAL_REQUIRED", resultingStateMessage: "Approval required", draftVersionId: "d", publishedVersionId: "v", rowVersion: "x", auditId: "a", allowedOperations: ["EDIT"] }) },
    ]);
    renderWithApp(routes, "/listings");
    await screen.findByText("GI Elbow");
    await userEvent.click(screen.getByRole("button", { name: "Edit listing" }));
    const dlg = await screen.findByRole("dialog");
    const compare = await within(dlg).findByLabelText(/Compare-at price/);
    expect(compare).toHaveValue(130);
    await userEvent.clear(compare);
    await userEvent.type(compare, "90");
    expect(within(dlg).getByText("Must be above the price")).toBeInTheDocument();
    await userEvent.clear(compare); // empty = remove it
    await userEvent.type(within(dlg).getByLabelText(/Minimum order/), "5");
    await userEvent.type(within(dlg).getByLabelText(/Weight per unit/), "2.5");
    await userEvent.click(within(dlg).getByRole("checkbox", { name: "Self-collection available" }));
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Approved listing terms");
    await userEvent.click(within(dlg).getByRole("button", { name: "Save changes" }));
    expect(await within(dlg).findByText("Approval required")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({
      compareAtPrice: null,
      minOrderQty: 5,
      weightPerUnitKg: 2.5,
      selfCollectionEligible: false,
      reason: "Approved listing terms",
      rowVersion: "AAAAAAAAB9E=",
      publishIfEligible: true,
    });
  });

  it("full edit: category (with its details), brand, unit and photos are sent as one PATCH of only what changed", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const CAT = "77777777-7777-7777-7777-777777777777";
    const BR = "88888888-8888-8888-8888-888888888888";
    const KG = "99999999-9999-9999-9999-999999999999";
    const ATT = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const full = {
      ...detail,
      publishedVersion: { ...detail.publishedVersion, quantityUnitId: "pc" },
      media: [
        { listingVersionMediaId: "m1", fileAssetId: "f1", mediaType: "IMAGE", displayOrder: 0, isPrimary: true, documentType: null },
        { listingVersionMediaId: "m2", fileAssetId: "f2", mediaType: "IMAGE", displayOrder: 1, isPrimary: false, documentType: null },
      ],
    };
    const { calls } = api([
      { method: "GET", path: `/api/v1/admin/listings/${L1}`, respond: () => ok(full) },
      { method: "GET", path: "/api/v1/admin/catalog/categories", respond: () => ok([{ categoryId: CAT, name: "GI Fittings" }, { categoryId: "c", name: "Pipes" }]) },
      { method: "GET", path: "/api/v1/admin/catalog/brands", respond: () => ok([{ brandId: BR, code: "AP", name: "Apollo", isActive: true }]) },
      { method: "GET", path: "/api/v1/admin/catalog/units", respond: () => ok([{ unitId: "pc", name: "Piece", symbol: "pc", isActive: true }, { unitId: KG, name: "Kilogram", symbol: "kg", isActive: true }]) },
      { method: "GET", path: "/api/v1/admin/catalog/conditions", respond: () => ok([]) },
      { method: "GET", path: `/api/v1/catalog/categories/${CAT}/attributes`, respond: () => ok([
        { attributeDefinitionId: ATT, code: "size", name: "Size", description: null, dataType: "TEXT", isRequired: true, displayOrder: 1, minLength: null, maxLength: null, minValue: null, maxValue: null, decimalPrecision: null, regexPattern: null, options: [], isInherited: false, sourceCategoryId: null },
      ]) },
      { method: "GET", path: "/api/v1/catalog/categories/c/attributes", respond: () => ok([]) },
      { method: "GET", path: `/api/v1/catalog/categories/${CAT}/brands`, respond: () => ok([]) },
      { method: "GET", path: "/api/v1/catalog/categories/c/brands", respond: () => ok([]) },
      { method: "PATCH", path: `/api/v1/admin/listings/${L1}`, respond: () => ok({ listingId: L1, status: "PUBLISHED", resultingState: "APPROVAL_REQUIRED", resultingStateMessage: "Approval required", draftVersionId: "d", publishedVersionId: "v", rowVersion: "x", auditId: "a", allowedOperations: ["EDIT"] }) },
    ]);
    renderWithApp(routes, "/listings");
    await screen.findByText("GI Elbow");
    await userEvent.click(screen.getByRole("button", { name: "Edit listing" }));
    const dlg = await screen.findByRole("dialog");
    await within(dlg).findByLabelText(/Price \(AED\)/);
    await userEvent.click(within(dlg).getByRole("combobox", { name: "Category" }));
    await userEvent.click(await screen.findByRole("option", { name: "GI Fittings" }));
    await userEvent.type(await within(dlg).findByLabelText(/^Size/), "2 inch");
    await userEvent.click(within(dlg).getByRole("combobox", { name: "Brand" }));
    await userEvent.click(await screen.findByRole("option", { name: "Apollo" }));
    await userEvent.click(within(dlg).getByRole("combobox", { name: /^Unit/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Kilogram (kg)" }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Make photo 2 the main photo" }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Remove photo 1" }));
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Recategorised");
    await userEvent.click(within(dlg).getByRole("button", { name: "Save changes" }));
    expect(await within(dlg).findByText("Approval required")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({
      categoryId: CAT,
      brandId: BR,
      quantityUnitId: KG,
      attributes: [{ attributeDefinitionId: ATT, values: ["2 inch"] }],
      media: { removeFileAssetIds: ["f1"], primaryFileAssetId: "f2" },
      reason: "Recategorised",
      rowVersion: "AAAAAAAAB9E=",
      publishIfEligible: true,
    });
  });

  it("bulk edit: previews on the server, applies exactly the preview token with an idempotency key, then follows the job", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    let jobPolls = 0;
    const { calls } = api([
      {
        method: "POST",
        path: "/api/v1/admin/listings/bulk-update",
        respond: ({ body }) =>
          (body as { dryRun: boolean }).dryRun
            ? ok({ dryRun: true, previewToken: "tok-1", previewExpiresAtUtc: "2999-01-01T00:00:00Z", jobId: null, jobStatus: null, totalSelected: 2, eligibleCount: 1, blockedCount: 1, items: [
                { listingId: L1, title: "GI Pipe 2in", oldPrice: 100, newPrice: 110, oldStockQuantity: null, newStockQuantity: null, oldStatus: null, newStatus: null, rowVersion: "r", requiredState: "APPROVAL_REQUIRED", canUpdate: true, blockedReason: null, validationErrors: [] },
                { listingId: L2, title: "GI Elbow", oldPrice: 50, newPrice: null, oldStockQuantity: null, newStockQuantity: null, oldStatus: null, newStatus: null, rowVersion: "r", requiredState: null, canUpdate: false, blockedReason: "Listing is archived", validationErrors: [] },
              ] })
            : ok({ dryRun: false, previewToken: "tok-1", previewExpiresAtUtc: null, jobId: "job-1", jobStatus: "QUEUED", totalSelected: 1, eligibleCount: 1, blockedCount: 0, items: [] }),
      },
      {
        method: "GET",
        path: "/api/v1/admin/listings/bulk-update/job-1",
        respond: () => (jobPolls++, ok({ jobId: "job-1", jobStatus: "COMPLETED", reason: "x", totalSelected: 1, pendingCount: 0, processedCount: 1, successfulCount: 1, failedCount: 0, skippedCount: 0, createdAtUtc: "2026-12-09T10:00:00Z", startedAtUtc: null, completedAtUtc: "2026-12-09T10:01:00Z", page: 1, pageSize: 50, items: [] })),
      },
    ]);
    renderWithApp(routes, "/listings");
    await screen.findByText("GI Elbow");
    for (const cb of screen.getAllByRole("checkbox", { name: "Select row" })) await userEvent.click(cb);
    await userEvent.click(screen.getByRole("button", { name: "Edit Selected" }));
    const dlg = await screen.findByRole("dialog");
    await userEvent.click(within(dlg).getByRole("combobox", { name: "Price" }));
    await userEvent.click(await screen.findByRole("option", { name: "Increase by %" }));
    await userEvent.type(within(dlg).getByLabelText(/Amount/), "10");
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Seasonal adjustment");
    await userEvent.click(within(dlg).getByRole("button", { name: "Preview changes" }));
    const table = await within(dlg).findByRole("table", { name: "Bulk edit preview" });
    expect(within(table).getByText("Listing is archived")).toBeInTheDocument();
    const bulk = () => calls.filter((c) => c.url.pathname.endsWith("/bulk-update"));
    const preview = bulk()[0]!;
    expect(preview.body).toEqual({ listingIds: [L1, L2], changes: { price: { increasePct: 10 } }, reason: "Seasonal adjustment", dryRun: true });
    await userEvent.click(within(dlg).getByRole("button", { name: "Apply to 1 listing" }));
    expect(await screen.findByText(/Bulk edit completed/)).toBeInTheDocument();
    const exec = bulk()[1]!;
    expect(exec.body).toEqual({ previewToken: "tok-1", reason: "Seasonal adjustment", dryRun: false });
    expect(exec.headers.get("X-Idempotency-Key")).toMatch(/^admin_lst_bulk_/);
    expect(localStorage.getItem("stockout.admin.listingBulkJob")).toBe("job-1");
    expect(jobPolls).toBeGreaterThan(0);
  });

  it("bulk edit v1.4: unit change needs reviewed price and stock per listing (no conversion); compare-at removal and delivery flag ride along", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const BOX = "99999999-9999-9999-9999-999999999999";
    const { calls } = api([
      { method: "GET", path: "/api/v1/admin/catalog/units", respond: () => ok([{ unitId: BOX, name: "Box", symbol: "box", isActive: true }]) },
      {
        method: "POST",
        path: "/api/v1/admin/listings/bulk-update",
        respond: () => ok({ dryRun: true, previewToken: "tok-3", previewExpiresAtUtc: "2999-01-01T00:00:00Z", jobId: null, jobStatus: null, totalSelected: 2, eligibleCount: 1, blockedCount: 1, items: [
          { listingId: L1, title: "GI Pipe 2in", oldPrice: 100, newPrice: 1200, oldStockQuantity: 50, newStockQuantity: 4, oldStatus: "PUBLISHED", newStatus: "PUBLISHED", oldQuantityUnitId: "pc", oldQuantityUnitName: "Piece", newQuantityUnitId: BOX, newQuantityUnitName: "Box", oldCompareAtPrice: 130, newCompareAtPrice: null, rowVersion: "r", requiredState: "APPROVAL_REQUIRED", canUpdate: true, blockedReason: null, validationErrors: [] },
          { listingId: L2, title: "GI Elbow", oldPrice: 50, newPrice: 50, rowVersion: "r", requiredState: null, canUpdate: false, blockedReason: "UNIT_CHANGE_BLOCKED_ACTIVE_RESERVATIONS", validationErrors: [] },
        ] }),
      },
    ]);
    renderWithApp(routes, "/listings");
    await screen.findByText("GI Elbow");
    for (const cb of screen.getAllByRole("checkbox", { name: "Select row" })) await userEvent.click(cb);
    await userEvent.click(screen.getByRole("button", { name: "Edit Selected" }));
    const dlg = await screen.findByRole("dialog");
    await userEvent.click(within(dlg).getByRole("combobox", { name: /^Unit/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Box (box)" }));
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Sold by the box now");
    const previewBtn = within(dlg).getByRole("button", { name: "Preview changes" });
    expect(within(dlg).getByText("Enter the new price and stock for every listing.")).toBeInTheDocument();
    expect(previewBtn).toBeDisabled();
    await userEvent.type(within(dlg).getByLabelText("New price for GI Pipe 2in"), "1200");
    await userEvent.type(within(dlg).getByLabelText("New stock for GI Pipe 2in"), "4");
    await userEvent.type(within(dlg).getByLabelText("New price for GI Elbow"), "600");
    await userEvent.type(within(dlg).getByLabelText("New stock for GI Elbow"), "2");
    await userEvent.type(within(dlg).getByLabelText("New minimum for GI Elbow"), "1");
    await userEvent.click(within(dlg).getByRole("combobox", { name: /^Compare-at price/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Remove" }));
    await userEvent.click(within(dlg).getByRole("combobox", { name: /^Delivery/ }));
    await userEvent.click(await screen.findByRole("option", { name: "No delivery" }));
    await userEvent.click(previewBtn);
    const table = await within(dlg).findByRole("table", { name: "Bulk edit preview" });
    expect(within(table).getByText("Box")).toBeInTheDocument();
    const preview = calls.find((c) => c.url.pathname.endsWith("/bulk-update"))!;
    expect(preview.body).toEqual({
      listingIds: [L1, L2],
      changes: {
        quantityUnitId: BOX,
        unitAdjustments: [
          { listingId: L1, basePrice: 1200, stockQuantity: 4 },
          { listingId: L2, basePrice: 600, stockQuantity: 2, minOrderQty: 1 },
        ],
        compareAtPrice: null,
        deliveryEligible: false,
      },
      reason: "Sold by the box now",
      dryRun: true,
    });
  });

  it("bulk edit: changes category and brand for all selected listings through the server preview", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const CAT = "77777777-7777-7777-7777-777777777777";
    const BR = "88888888-8888-8888-8888-888888888888";
    const { calls } = api([
      { method: "GET", path: "/api/v1/admin/catalog/categories", respond: () => ok([{ categoryId: CAT, name: "GI Fittings" }, { categoryId: "c", name: "Pipes" }]) },
      { method: "GET", path: "/api/v1/admin/catalog/brands", respond: () => ok([{ brandId: BR, code: "AP", name: "Apollo", isActive: true }, { brandId: "old", code: "X", name: "Retired", isActive: false }]) },
      {
        method: "POST",
        path: "/api/v1/admin/listings/bulk-update",
        respond: () => ok({ dryRun: true, previewToken: "tok-2", previewExpiresAtUtc: "2999-01-01T00:00:00Z", jobId: null, jobStatus: null, totalSelected: 2, eligibleCount: 2, blockedCount: 0, items: [
          { listingId: L1, title: "GI Pipe 2in", oldPrice: 100, newPrice: null, oldCategoryId: "c", newCategoryId: CAT, oldBrandId: null, newBrandId: BR, oldStockQuantity: null, newStockQuantity: null, oldStatus: null, newStatus: null, rowVersion: "r", requiredState: "APPROVAL_REQUIRED", canUpdate: true, blockedReason: null, validationErrors: [] },
        ] }),
      },
    ]);
    renderWithApp(routes, "/listings");
    await screen.findByText("GI Elbow");
    for (const cb of screen.getAllByRole("checkbox", { name: "Select row" })) await userEvent.click(cb);
    await userEvent.click(screen.getByRole("button", { name: "Edit Selected" }));
    const dlg = await screen.findByRole("dialog");
    await userEvent.click(within(dlg).getByRole("combobox", { name: "Category" }));
    await userEvent.click(await screen.findByRole("option", { name: "GI Fittings" }));
    await userEvent.click(within(dlg).getByRole("combobox", { name: "Brand" }));
    expect(screen.queryByRole("option", { name: "Retired" })).toBeNull(); // inactive brands aren't offered
    await userEvent.click(await screen.findByRole("option", { name: "Apollo" }));
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Recategorise GI items");
    await userEvent.click(within(dlg).getByRole("button", { name: "Preview changes" }));
    const table = await within(dlg).findByRole("table", { name: "Bulk edit preview" });
    expect(within(table).getByText("GI Fittings")).toBeInTheDocument();
    expect(within(table).getByText("Apollo")).toBeInTheDocument();
    expect(calls.find((c) => c.url.pathname.endsWith("/bulk-update"))!.body).toEqual({ listingIds: [L1, L2], changes: { categoryId: CAT, brandId: BR }, reason: "Recategorise GI items", dryRun: true });
  });

  it("no selection or Edit Selected when the server doesn't allow BULK_EDIT", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    api([], []);
    renderWithApp(routes, "/listings");
    await screen.findByText("GI Elbow");
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Select row" })).toBeNull());
  });
});
