import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ListingsPage from "../listings-page";
import { RequireAuth } from "@/lib/auth/guards";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";

afterEach(() => vi.unstubAllGlobals());

const L1 = "11111111-1111-1111-1111-111111111111";
const L2 = "22222222-1111-1111-1111-111111111111";
const L3 = "33333333-1111-1111-1111-111111111111";
const V = (l: string) => `${l.slice(0, 8)}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;
const queueItem = (l: string, title: string, inspection = false) => ({
  listingId: l, listingVersionId: V(l), versionNumber: 1, title, categoryId: "c-1", categoryName: "Cables", sellerId: "s-1", pricingMode: "FIXED_PRICE",
  basePrice: 10, currency: "AED", submittedAtUtc: "2026-11-17T08:00:00", requiresPhysicalInspection: inspection,
});
const detail = (l: string, status: string) => ({ candidateVersion: { listingId: l, listingVersionId: V(l), versionStatus: status, listingRowVersion: `rv-${l.slice(0, 2)}`, categoryRequiresPhysicalInspection: l === L2 }, candidateAttributes: [], mediaAssets: [], publishedVersion: null, publishedAttributes: [], history: [] });
const routes = [
  { element: <RequireAuth />, children: [{ path: "/listings", element: <ListingsPage /> }] },
  { path: "/login", element: <div>login</div> },
];

describe("Listings → fast approval", () => {
  it("FE18 LC10: approves the selected queue items in one bulk-decide call and shows each row's server outcome", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:review", "catalog:listings:approve", "catalog:listings:publish"]),
      { method: "GET", path: "/api/v1/admin/catalog/listings/moderation/queue", respond: () => ({ body: { totalCount: 3, page: 1, pageSize: 20, items: [queueItem(L1, "Copper cable"), queueItem(L2, "Fire pump", true), queueItem(L3, "Old item")] } }) },
      {
        method: "POST",
        path: "/api/v1/admin/listings/moderation/bulk-decide",
        respond: () => ({
          body: {
            success: true,
            data: {
              jobId: "j", action: "APPROVE", totalRequested: 3, succeededCount: 2, skippedCount: 0, failedCount: 1,
              items: [
                { listingId: L1, versionId: V(L1), outcome: "done", code: null, message: null, rowVersion: "n", fieldErrors: null, publicationEligible: true, published: true, publicationBlockers: [] },
                { listingId: L2, versionId: V(L2), outcome: "done", code: null, message: null, rowVersion: "n", fieldErrors: null, publicationEligible: false, published: false, publicationBlockers: ["Inspection pending"] },
                { listingId: L3, versionId: V(L3), outcome: "failed", code: "VERSION_CONFLICT", message: "Listing was modified concurrently.", rowVersion: "n", fieldErrors: null, publicationEligible: false, published: false, publicationBlockers: [] },
              ],
            },
          },
        }),
      },
    ]);
    renderWithApp(routes, "/listings?tab=queue");
    await screen.findByText("Copper cable");
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all rows on this page" }));
    await userEvent.click(screen.getByRole("button", { name: "Approve Selected" }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText(/1 of these is in a category that needs a physical inspection/)).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("button", { name: "Approve 3" }));
    expect(await within(dlg).findByText(/Finished: 2 done, 1 failed/)).toBeInTheDocument();
    expect(within(dlg).getByText("Approved and published.")).toBeInTheDocument();
    expect(within(dlg).getByText("Approved, not published: Inspection pending.")).toBeInTheDocument();
    expect(within(dlg).getByText("Listing was modified concurrently.")).toBeInTheDocument();

    const bulk = calls.filter((c) => c.method === "POST" && c.url.pathname.endsWith("/bulk-decide"));
    expect(bulk).toHaveLength(1);
    expect(bulk[0].headers.get("X-Idempotency-Key")).toMatch(/^admin_lst_bulk_approve_/);
    expect(bulk[0].body).toEqual({ action: "APPROVE", reason: null, notes: null, publishIfEligible: true, items: [L1, L2, L3].map((l) => ({ listingId: l, versionId: V(l) })) });
    expect(calls.some((c) => c.url.pathname.endsWith("/decide") && !c.url.pathname.endsWith("bulk-decide"))).toBe(false);
  });

  it("rejects or returns the selected queue items with one reason in one call; the reason is required", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:review", "catalog:listings:approve"]),
      { method: "GET", path: "/api/v1/admin/catalog/listings/moderation/queue", respond: () => ({ body: { totalCount: 3, page: 1, pageSize: 20, items: [queueItem(L1, "Copper cable"), queueItem(L2, "Fire pump"), queueItem(L3, "Old item")] } }) },
      {
        method: "POST",
        path: "/api/v1/admin/listings/moderation/bulk-decide",
        respond: ({ body }) => {
          const items = (body as { items: { listingId: string; versionId: string }[] }).items;
          return { body: { success: true, data: { jobId: "j", action: "REQUEST_CHANGES", totalRequested: 3, succeededCount: 2, skippedCount: 1, failedCount: 0, items: items.map((i) => ({ ...i, outcome: i.listingId === L3 ? "skipped" : "done", code: i.listingId === L3 ? "NOT_UNDER_REVIEW" : null, message: i.listingId === L3 ? "No longer under review." : null, rowVersion: null, fieldErrors: null, publicationEligible: false, published: false, publicationBlockers: [] })) } } };
        },
      },
    ]);
    renderWithApp(routes, "/listings?tab=queue");
    await screen.findByText("Copper cable");
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all rows on this page" }));
    await userEvent.click(screen.getByRole("button", { name: "Reject Selected" }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByRole("button", { name: "Reject 3" })).toBeDisabled(); // reason code required
    await userEvent.click(within(dlg).getByRole("radio", { name: /Request changes/ }));
    await userEvent.type(within(dlg).getByRole("textbox", { name: /Reason code/ }), "WRONG_CATEGORY");
    await userEvent.type(within(dlg).getByRole("textbox", { name: /Notes to seller/ }), "Pick the right category.");
    await userEvent.click(within(dlg).getByRole("button", { name: "Request changes for 3" }));
    expect(await within(dlg).findByText(/Finished: 2 done, 1 skipped/)).toBeInTheDocument();
    expect(within(dlg).getByText("No longer under review.")).toBeInTheDocument();
    const bulk = calls.filter((c) => c.url.pathname.endsWith("/bulk-decide"));
    expect(bulk).toHaveLength(1);
    expect(bulk[0].body).toMatchObject({ action: "REQUEST_CHANGES", reason: "WRONG_CATEGORY", notes: "Pick the right category.", publishIfEligible: false });
  });

  it("without approve permission there is no selection or bulk action", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([
      ...sessionRoutes(["catalog:listings:review"]),
      { method: "GET", path: "/api/v1/admin/catalog/listings/moderation/queue", respond: () => ({ body: { totalCount: 1, page: 1, pageSize: 20, items: [queueItem(L1, "Copper cable")] } }) },
    ]);
    renderWithApp(routes, "/listings?tab=queue");
    await screen.findByText("Copper cable");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  const readyItem = (l: string, title: string) => ({
    listingId: l, sellerId: "s-1", listingNumber: `LST-${l.slice(0, 8)}`, title, categoryId: "c-1", categoryName: "Cables", status: "DRAFT", currentDraftVersionId: V(l), currentDraftVersionStatus: "APPROVED",
    publishedVersionId: null, primaryFileAssetId: null, requiresPhysicalInspection: true, isApprovedAwaitingPublication: true, isApprovedAwaitingInitialPublication: true, isApprovedAwaitingReplacementPublication: false,
    createdAtUtc: "2026-11-10T08:00:00", updatedAtUtc: null, publishedAtUtc: null,
  });
  const readyRoutes = () => [
    ...sessionRoutes(["catalog:listings:view", "catalog:listings:publish"]),
    { method: "GET", path: "/api/v1/admin/catalog/categories", respond: () => ({ body: { success: true, data: [] } }) },
    { method: "GET", path: "/api/v1/admin/catalog/listings", respond: () => ({ body: { success: true, data: { items: [readyItem(L1, "Inspected cable"), readyItem(L2, "Inspected pump")], page: 1, pageSize: 20, totalCount: 2 } } }) },
  ];
  const openPublish = async () => {
    renderWithApp(routes, "/listings?view=ready");
    await screen.findByText("Inspected cable");
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all rows on this page" }));
    await userEvent.click(screen.getByRole("button", { name: "Publish Selected" }));
    const dlg = await screen.findByRole("dialog");
    await userEvent.click(within(dlg).getByRole("button", { name: "Publish 2" }));
    return dlg;
  };
  const outcome = (l: string, over: Record<string, unknown>) => ({ listingId: l, versionId: V(l), outcome: "done", code: "PUBLISHED", message: null, rowVersion: "p", fieldErrors: null, publicationEligible: true, published: true, publicationBlockers: [], ...over });

  it("publishes the selection in ONE bulk-publish call and shows the server's blockers per row (FE19-08)", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...readyRoutes(),
      {
        method: "POST",
        path: "/api/v1/admin/listings/moderation/bulk-publish",
        respond: () => ({
          body: { success: true, data: { jobId: "j", totalRequested: 2, succeededCount: 1, skippedCount: 1, failedCount: 0, items: [outcome(L1, {}), outcome(L2, { outcome: "skipped", code: "PUBLICATION_BLOCKED", message: "Blocked", published: false, publicationEligible: false, publicationBlockers: ["Primary image missing", "Inspection not passed"] })] } },
        }),
      },
    ]);
    const dlg = await openPublish();
    expect(await within(dlg).findByText(/Finished: 1 done, 1 skipped/)).toBeInTheDocument();
    expect(within(dlg).getByText("Published.")).toBeInTheDocument();
    expect(within(dlg).getByText("Not published: Primary image missing; Inspection not passed.")).toBeInTheDocument();
    const bulk = calls.filter((c) => c.url.pathname === "/api/v1/admin/listings/moderation/bulk-publish");
    expect(bulk).toHaveLength(1);
    expect(bulk[0].body).toEqual({ items: [L1, L2].map((l) => ({ listingId: l, versionId: V(l) })) });
    expect(bulk[0].headers.get("X-Idempotency-Key")).toMatch(/^admin_lst_bulk_publish_/);
    // no per-listing publish / eligibility calls any more
    expect(calls.filter((c) => /\/publish$|publication-eligibility/.test(c.url.pathname))).toHaveLength(0);
  });

  it("retries an unknown (503) result with the SAME key and payload, and never on a key conflict", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    let n = 0;
    const { calls } = mockFetch([
      ...readyRoutes(),
      {
        method: "POST",
        path: "/api/v1/admin/listings/moderation/bulk-publish",
        respond: () =>
          ++n === 1
            ? { status: 503, body: { success: false, error: { code: "PUBLICATION_SERVICE_UNAVAILABLE", message: "Listing publication service is unavailable." } } }
            : { body: { success: true, data: { jobId: "j", totalRequested: 2, succeededCount: 2, skippedCount: 0, failedCount: 0, items: [outcome(L1, {}), outcome(L2, {})] } } },
      },
    ]);
    const dlg = await openPublish();
    expect(await within(dlg).findAllByText(/publication service is unavailable/)).toHaveLength(2);
    await userEvent.click(within(dlg).getByRole("button", { name: "Retry the same request" }));
    expect(await within(dlg).findByText(/Finished: 2 done/)).toBeInTheDocument();
    const bulk = calls.filter((c) => c.url.pathname === "/api/v1/admin/listings/moderation/bulk-publish");
    expect(bulk).toHaveLength(2);
    expect(bulk[1].headers.get("X-Idempotency-Key")).toBe(bulk[0].headers.get("X-Idempotency-Key"));
    expect(bulk[1].body).toEqual(bulk[0].body);
    expect(within(dlg).queryByRole("button", { name: "Retry the same request" })).not.toBeInTheDocument();
  });

  it("does not offer a retry on IDEMPOTENCY_KEY_CONFLICT", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([
      ...readyRoutes(),
      { method: "POST", path: "/api/v1/admin/listings/moderation/bulk-publish", respond: () => ({ status: 409, body: { success: false, error: { code: "IDEMPOTENCY_KEY_CONFLICT", message: "conflict" } } }) },
    ]);
    const dlg = await openPublish();
    expect(await within(dlg).findAllByText(/already used for a different selection/)).toHaveLength(2);
    expect(within(dlg).queryByRole("button", { name: "Retry the same request" })).not.toBeInTheDocument();
  });

  it("approves from All listings → Under review in the grid, and shows draft photos through the reviewer link", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const item = (l: string, title: string, over: object = {}) => ({
      listingId: l, sellerId: "s-1", listingNumber: `LST-${l.slice(0, 8)}`, title, categoryId: "c-1", categoryName: "GI fittings", status: "DRAFT", currentDraftVersionId: V(l), currentDraftVersionStatus: "UNDER_REVIEW",
      publishedVersionId: null, primaryFileAssetId: `f-${l.slice(0, 2)}`, requiresPhysicalInspection: false, isApprovedAwaitingPublication: false, isApprovedAwaitingInitialPublication: false, isApprovedAwaitingReplacementPublication: false,
      createdAtUtc: "2026-11-17T08:00:00", updatedAtUtc: null, publishedAtUtc: null, ...over,
    });
    const status: Record<string, string> = { [L1]: "UNDER_REVIEW", [L2]: "UNDER_REVIEW" };
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view", "catalog:listings:review", "catalog:listings:approve"]),
      { method: "GET", path: "/api/v1/admin/catalog/categories", respond: () => ({ body: { success: true, data: [] } }) },
      { method: "GET", path: "/api/v1/admin/catalog/listings", respond: () => ({ body: { success: true, data: { items: [item(L1, "1 GI TEE"), item(L2, "2 GI ELBOW")], page: 1, pageSize: 20, totalCount: 2 } } }) },
      {
        method: "GET",
        path: /\/versions\/[^/]+\/moderation$/,
        respond: ({ url }) => {
          const l = url.pathname.split("/")[6];
          return { body: { ...detail(l, status[l]), mediaAssets: [{ listingMediaAssetId: "m", fileAssetId: `f-${l.slice(0, 2)}`, isPrimary: true, displayOrder: 1, downloadUrl: `https://media.example/${l.slice(0, 2)}.jpg?sig=1`, expiresAtUtc: "2999-01-01T00:00:00Z" }] } };
        },
      },
      { method: "POST", path: "/api/v1/admin/listings/moderation/bulk-decide", respond: ({ body }) => ({ body: { success: true, data: { jobId: "j", action: "APPROVE", totalRequested: 1, succeededCount: 1, skippedCount: 0, failedCount: 0, items: (body as { items: { listingId: string; versionId: string }[] }).items.map((i) => ({ ...i, outcome: "done", code: null, message: null, rowVersion: null, fieldErrors: null, publicationEligible: true, published: false, publicationBlockers: [] })) } } }) },
    ]);
    const { container } = renderWithApp(routes, "/listings?view=review&layout=grid");
    await screen.findByText("1 GI TEE");
    // Draft photos aren't public: the card uses the reviewer's presigned URL instead of the public file route.
    await waitFor(() => expect(container.querySelector('img[src="https://media.example/11.jpg?sig=1"]')).not.toBeNull());
    expect(container.querySelector('img[src*="/api/v1/files/"]')).toBeNull();

    await userEvent.click(screen.getByRole("checkbox", { name: "Select 1 GI TEE" }));
    await userEvent.click(screen.getByRole("button", { name: "Approve Selected" }));
    const dlg = await screen.findByRole("dialog");
    await userEvent.click(within(dlg).getByRole("button", { name: "Approve 1" }));
    expect(await within(dlg).findByText(/Finished: 1 done/)).toBeInTheDocument();
    expect((calls.find((c) => c.url.pathname.endsWith("/bulk-decide"))?.body as { items: { listingId: string }[] }).items.map((i) => i.listingId)).toEqual([L1]);
  });
});
