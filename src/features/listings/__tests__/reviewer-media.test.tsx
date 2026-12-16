import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithApp } from "@/test/render";
import { mockFetch } from "@/test/http";
import type { ListingModerationDetailResponse } from "@/api/types/catalog-moderation";
import { AttributesComparison, MediaList, VersionComparison } from "../review/version-comparison";
import { SignedFileLink, urlFresh } from "../shared";

afterEach(() => vi.unstubAllGlobals());

const detail = {
  candidateVersion: { listingId: "l-1", listingVersionId: "v-1" },
  mediaAssets: [
    { listingMediaAssetId: "m-1", fileAssetId: "f-1", isPrimary: true, displayOrder: 1, downloadUrl: "https://media.example/f-1.jpg?sig=a", expiresAtUtc: "2999-01-01T00:00:00Z" },
    { listingMediaAssetId: "m-2", fileAssetId: "f-2", isPrimary: false, displayOrder: 2, downloadUrl: "https://media.example/f-2.jpg?sig=old", expiresAtUtc: "2000-01-01T00:00:00Z" },
  ],
} as unknown as ListingModerationDetailResponse;

describe("reviewer media (F2-E)", () => {
  it("treats URLs near expiry as stale", () => {
    expect(urlFresh("u", "2999-01-01T00:00:00")).toBe(true);
    expect(urlFresh("u", "2000-01-01T00:00:00")).toBe(false);
    expect(urlFresh("u", null)).toBe(true);
    expect(urlFresh(null, null)).toBe(false);
  });

  it("shows the signed URL and fetches a fresh one when it has expired or fails", async () => {
    const { calls } = mockFetch([
      {
        method: "GET",
        path: /\/media\/m-2\/download-url$/,
        respond: () => ({ body: { listingId: "l-1", listingVersionId: "v-1", listingMediaAssetId: "m-2", fileAssetId: "f-2", downloadUrl: "https://media.example/f-2.jpg?sig=new", expiresAtUtc: null } }),
      },
    ]);
    renderWithApp([{ path: "/", element: <MediaList detail={detail} /> }], "/");
    const first = await screen.findByAltText("Listing photo 1");
    expect(first).toHaveAttribute("src", "https://media.example/f-1.jpg?sig=a");
    // The second URL had expired, so a fresh one is requested before showing it.
    await waitFor(() => expect(screen.getByAltText("Listing photo 2")).toHaveAttribute("src", "https://media.example/f-2.jpg?sig=new"));
    expect(calls.some((c) => c.url.pathname.endsWith("/media/m-2/download-url"))).toBe(true);
    // A broken signed URL falls back to a refreshed one.
    fireEvent.error(first);
    await waitFor(() => expect(calls.some((c) => c.url.pathname.endsWith("/media/m-1/download-url"))).toBe(true));
  });

  it("SignedFileLink refreshes an expired link before opening it", async () => {
    const tab = { opener: {}, location: { href: "" }, close: vi.fn() } as unknown as Window;
    const openSpy = vi.spyOn(window, "open").mockReturnValue(tab);
    const refresh = vi.fn().mockResolvedValue({ downloadUrl: "https://media.example/doc.pdf?sig=new" });
    renderWithApp([{ path: "/", element: <SignedFileLink url="https://media.example/doc.pdf?sig=old" expiresAtUtc="2000-01-01T00:00:00Z" refresh={refresh} /> }], "/");
    await userEvent.click(await screen.findByRole("button", { name: "Open" }));
    await waitFor(() => expect(tab.location.href).toBe("https://media.example/doc.pdf?sig=new"));
    expect(refresh).toHaveBeenCalledOnce();
    openSpy.mockRestore();
  });

  it("BE-2: lists documents apart from photos, with their type label and a signed link", async () => {
    mockFetch([]);
    const withDocs = {
      ...detail,
      mediaAssets: [
        detail.mediaAssets[0],
        { listingMediaAssetId: "d-1", fileAssetId: "f-9", isPrimary: false, displayOrder: 3, mediaType: "DOCUMENT", documentType: "TEST_REPORT", downloadUrl: "https://media.example/r.pdf?sig=a", expiresAtUtc: "2999-01-01T00:00:00Z" },
        { listingMediaAssetId: "d-2", fileAssetId: "f-8", isPrimary: false, displayOrder: 4, mediaType: "DOCUMENT", documentType: "Datasheet", downloadUrl: null, expiresAtUtc: null },
      ],
    } as unknown as ListingModerationDetailResponse;
    renderWithApp([{ path: "/", element: <MediaList detail={withDocs} /> }], "/");
    expect(await screen.findByText("1 photo attached by the seller.")).toBeInTheDocument();
    expect(screen.queryByAltText("Listing photo 3")).not.toBeInTheDocument();
    const docs = screen.getByTestId("listing-documents");
    expect(docs).toHaveTextContent("Documents (2)");
    expect(docs).toHaveTextContent("Test report");
    expect(docs).toHaveTextContent("Datasheet");
    expect(screen.getAllByRole("button", { name: "Open" })).toHaveLength(2);
  });

  it("BE-1: compares key features and flags the row when they changed", async () => {
    const v = { listingId: "l-1", listingVersionId: "v-2", title: "T", description: null, pricingMode: "FIXED", basePrice: 1, currency: "AED", categoryId: "c", brandId: null, conditionId: null, gradeId: null, quantityUnitId: null, createdAtUtc: "2026-01-01T00:00:00", updatedAtUtc: null };
    const d = {
      ...detail,
      candidateVersion: { ...v, keyFeatures: ["Low noise fan", "R410A refrigerant"] },
      publishedVersion: { ...v, listingVersionId: "v-1", keyFeatures: ["Low noise fan"] },
      attributes: [],
    } as unknown as ListingModerationDetailResponse;
    renderWithApp([{ path: "/", element: <VersionComparison detail={d} /> }], "/");
    const row = (await screen.findByText("Key features")).closest("tr")!;
    expect(row).toHaveTextContent("R410A refrigerant");
    expect(row.querySelectorAll("li")).toHaveLength(3);
  });

  it("shows catalog names instead of IDs for brand, unit and attributes", async () => {
    const env = (data: unknown) => ({ body: { success: true, data } });
    mockFetch([
      { method: "GET", path: "/api/v1/admin/catalog/brands", respond: () => env([{ brandId: "b-1", code: "YORK", name: "York" }]) },
      { method: "GET", path: "/api/v1/admin/catalog/units", respond: () => env([{ unitId: "u-1", code: "PCS", name: "Pieces", symbol: "pcs" }]) },
      { method: "GET", path: "/api/v1/admin/catalog/conditions", respond: () => env([]) },
      { method: "GET", path: "/api/v1/admin/catalog/grades", respond: () => env([]) },
      { method: "GET", path: "/api/v1/admin/catalog/categories", respond: () => env([]) },
      { method: "GET", path: "/api/v1/admin/catalog/attributes", respond: () => env([{ attributeDefinitionId: "a-1", code: "MODEL", name: "Model number" }]) },
    ]);
    const v = { listingId: "l-1", listingVersionId: "v-2", title: "T", description: null, pricingMode: "FIXED", basePrice: 1, currency: "AED", categoryId: "c", brandId: "b-1", conditionId: null, gradeId: "g-unknown", quantityUnitId: "u-1", createdAtUtc: "2026-01-01T00:00:00", updatedAtUtc: null };
    const d = { ...detail, candidateVersion: v, publishedVersion: null, candidateAttributes: [{ attributeDefinitionId: "a-1", values: ["YDFC12"] }], publishedAttributes: [] } as unknown as ListingModerationDetailResponse;
    renderWithApp([{ path: "/", element: <><VersionComparison detail={d} /><AttributesComparison detail={d} /></> }], "/");
    await waitFor(() => expect(screen.getByText("Brand").closest("tr")).toHaveTextContent("York"));
    await waitFor(() => expect(screen.getByText("Quantity unit").closest("tr")).toHaveTextContent("Pieces (pcs)"));
    expect(await screen.findByText("Model number")).toBeInTheDocument();
    // An ID the catalog doesn't know still shows (as the ID) rather than disappearing.
    expect(screen.getByText("Grade").closest("tr")).toHaveTextContent("g-unkno");
  });
});
