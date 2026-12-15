import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";
import { RequireAuth } from "@/lib/auth/guards";
import { AdminLiveAlerts, inboxKind } from "../admin-alerts";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

const BUYER_ORG = "07785d5b-5afb-4719-a98f-daedeba521bb";
const order = (id: string, num: string, over: object = {}) => ({
  orderId: id, orderNumber: num, buyerUserId: "u-9", buyerOrganizationId: BUYER_ORG, buyerDisplayName: null, buyerEmail: "b@x.test", buyerAccountType: "BUSINESS",
  sellers: [{ subOrderId: "s", subOrderNumber: `${num}-S1`, sellerOrganizationId: "x", sellerLegalName: "Shalom Technicals Services LLC", sellerTradingName: "Shalom", subOrderTotal: 805.3, status: "PENDING_CONFIRMATION" }],
  totalPayableAmount: 805.3, currency: "AED", orderStatus: "PENDING_CONFIRMATION", paymentStatus: "AUTHORIZED", createdAtUtc: new Date().toISOString(), ...over,
});
const buyer = { buyerId: BUYER_ORG, legalName: "XYZ LLC", tradingName: "XYZ Company Dubai", fullName: "Person Name", verificationStatus: "VERIFIED", submittedAtUtc: null, requiresReverification: false };
const seller = (v: string) => ({ sellerId: "s-1", organizationType: "BUSINESS", legalName: "MENA Quality Building Materials LLC", displayName: "MENA", status: "ACTIVE", verificationStatus: v, onboardingStatus: "COMPLETED", submittedAtUtc: null, verifiedAtUtc: null });
const page = <T,>(items: T[]) => ({ items, page: 1, pageSize: 25, totalCount: items.length, totalPages: 1 });

function setup(state: { orders: unknown[]; sellers: unknown[]; buyers: unknown[] }) {
  return mockFetch([
    ...sessionRoutes(["buyers.view", "sellers.view"]),
    { method: "GET", path: "/api/v1/admin/orders", respond: () => ({ body: page(state.orders) }) },
    { method: "GET", path: "/api/v1/admin/marketplace/buyers", respond: () => ({ body: { success: true, data: state.buyers } }) },
    { method: "GET", path: "/api/v1/admin/marketplace/sellers", respond: () => ({ body: { success: true, data: state.sellers } }) },
    { method: "GET", path: "/api/v1/notifications", respond: () => ({ body: { success: true, data: { items: [], page: 1, pageSize: 20, totalCount: 0, unreadCount: 0 } } }) },
  ]);
}
const routes = [
  { element: <RequireAuth />, children: [{ path: "/", element: <AdminLiveAlerts><p>console</p></AdminLiveAlerts> }, { path: "/orders/:id", element: <AdminLiveAlerts><p>order page</p></AdminLiveAlerts> }] },
  { path: "/login", element: <p>login</p> },
];

describe("admin live alerts", () => {
  it("records silently on first visit, then pops a new order (company name, total) and a seller approval", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const state = { orders: [order("o-1", "SO-10000011")], sellers: [seller("PENDING")], buyers: [buyer] };
    setup(state);
    const first = renderWithApp(routes, "/");
    expect(await screen.findByText("console")).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem("stockout.admin.alerts.orders.u-1")).toContain("o-1"));
    await waitFor(() => expect(localStorage.getItem("stockout.admin.alerts.sellers.u-1")).toContain("PENDING"));
    expect(screen.queryByTestId("live-alert")).not.toBeInTheDocument();
    first.unmount();

    state.orders = [order("o-2", "SO-10000020"), ...state.orders];
    state.sellers = [seller("VERIFIED")];
    renderWithApp(routes, "/");
    const popup = await screen.findByTestId("live-alert");
    expect(await within(popup).findByText("1 of 2")).toBeInTheDocument();
    const user = userEvent.setup();
    // Both alerts are queued; read each one whichever arrived first.
    const seen: string[] = [];
    for (let i = 0; i < 2; i++) {
      const card = screen.getByTestId("live-alert");
      const heading = within(card).getByRole("heading").textContent ?? "";
      seen.push(heading);
      if (heading === "New order SO-10000020") {
        expect(within(card).getAllByText("XYZ LLC").length).toBeGreaterThan(0);
        expect(within(card).getByText("AED 805.30")).toBeInTheDocument();
      } else {
        expect(heading).toBe("Seller approved");
        expect(within(card).getByText(/MENA Quality Building Materials LLC is verified/)).toBeInTheDocument();
      }
      await user.click(within(card).getByRole("button", { name: "Later" }));
    }
    expect(seen.sort()).toEqual(["New order SO-10000020", "Seller approved"]);
  });

  it("pops a payment change on an existing order", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    localStorage.setItem("stockout.admin.alerts.orders.u-1", JSON.stringify({ "o-1": "PENDING_CONFIRMATION|AUTHORIZED" }));
    localStorage.setItem("stockout.admin.alerts.sellers.u-1", "{}");
    localStorage.setItem("stockout.admin.alerts.buyers.u-1", JSON.stringify({ [BUYER_ORG]: "VERIFIED" }));
    setup({ orders: [order("o-1", "SO-10000011", { paymentStatus: "CAPTURED" })], sellers: [], buyers: [buyer] });
    renderWithApp(routes, "/");
    const popup = await screen.findByTestId("live-alert");
    expect(within(popup).getByRole("heading", { name: "Payment captured · SO-10000011" })).toBeInTheDocument();
    expect(within(popup).getByText(/from Authorised \(on hold\) to Captured/)).toBeInTheDocument();
    await userEvent.setup().click(within(popup).getByRole("button", { name: /Open order/ }));
    expect(await screen.findByText("order page")).toBeInTheDocument();
  });

  it("maps admin notification types", () => {
    expect(inboxKind("ADMIN_NEW_ORDER_PLACED").kind).toBe("order");
    expect(inboxKind("PLATFORM_ADMIN_ORDER_ESCALATION").kind).toBe("attention");
    expect(inboxKind("SOMETHING_REFUND_DONE").kind).toBe("payment");
  });
});
