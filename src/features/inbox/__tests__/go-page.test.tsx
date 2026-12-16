import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";
import { RequireAuth } from "@/lib/auth/guards";
import GoPage from "../go-page";
import { inboxHref } from "../inbox-target";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});
const ID = "15764048-0f3d-4da9-851b-813479f335ea";
const routes = [
  { element: <RequireAuth />, children: [
    { path: "/go/:kind/:id", element: <GoPage /> },
    { path: "/listings/:id/versions/:v", element: <p>listing review page</p> },
    { path: "/orders/:id", element: <p>order page</p> },
  ] },
  { path: "/login", element: <p>login</p> },
];

describe("admin notifications open their record", () => {
  it("maps every related record type to a screen", () => {
    const at = (type: string) => inboxHref({ navigationTarget: null, relatedEntityType: type, relatedEntityId: ID });
    expect(at("ORDER")).toBe(`/orders/${ID}`);
    expect(at("ESCALATION")).toBe(`/orders/escalations/${ID}`);
    expect(at("LISTING")).toBe(`/go/listing/${ID}`);
    expect(at("SUB_ORDER")).toBe(`/go/suborder/${ID}`);
    expect(at("SELLER_ORGANIZATION")).toBe(`/sellers?open=${ID}`);
    expect(at("BUYER_VERIFICATION")).toBe(`/buyers?open=${ID}`);
    expect(at("INVOICE")).toBe(`/invoices?open=${ID}`);
  });

  it("BE-7: navigationTarget first (relative only), then the record fallback", () => {
    const nav = (navigationTarget: string) => inboxHref({ navigationTarget, relatedEntityType: "ORDER", relatedEntityId: ID });
    expect(nav(`/go/suborder/${ID}`)).toBe(`/go/suborder/${ID}`);
    expect(nav(`/sellers?open=${ID}`)).toBe(`/sellers?open=${ID}`);
    expect(nav("/payments")).toBe("/payments");
    expect(nav(`/go/invoice/${ID}`)).toBe(`/invoices?open=${ID}`);
    // External or protocol-relative targets are never followed.
    expect(nav("https://evil.example/x")).toBe(`/orders/${ID}`);
    expect(nav("//evil.example/x")).toBe(`/orders/${ID}`);
    expect(nav(`/seller/orders/${ID}`)).toBe(`/orders/${ID}`);
  });

  it("a listing opens its review page (the pending version, else the live one)", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([...sessionRoutes(["catalog:listings:view"]), { method: "GET", path: `/api/v1/admin/listings/${ID}`, respond: () => ({ body: { success: true, data: { listingId: ID, currentDraftVersionId: null, publishedVersionId: "v-1" } } }) }]);
    const { router } = renderWithApp(routes, `/go/listing/${ID}`);
    expect(await screen.findByText("listing review page")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/listings/${ID}/versions/v-1`);
  });

  it("a seller sub-order opens the parent order", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([...sessionRoutes(["catalog:listings:view"]), { method: "GET", path: "/api/v1/admin/deliveries/suborders/s-1", respond: () => ({ body: { subOrderId: "s-1", orderId: "o-9", orderNumber: "SO-10000011" } }) }]);
    const { router } = renderWithApp(routes, "/go/suborder/s-1");
    expect(await screen.findByText("order page")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/orders/o-9");
  });

  it("explains when the record can't be opened", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([...sessionRoutes(["catalog:listings:view"]), { method: "GET", path: `/api/v1/admin/listings/${ID}`, respond: () => ({ status: 404, body: { error: "NOT_FOUND" } }) }]);
    renderWithApp(routes, `/go/listing/${ID}`);
    expect(await screen.findByText("This listing couldn't be opened")).toBeInTheDocument();
  });
});
