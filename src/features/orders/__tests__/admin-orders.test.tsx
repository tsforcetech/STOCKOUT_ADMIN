import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import OrdersPage from "../orders-page";
import OrderDetailPage from "../order-detail-page";
import PaymentAuthorizationsPage from "../payment-authorizations-page";
import { RequireAuth } from "@/lib/auth/guards";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";

afterEach(() => vi.unstubAllGlobals());

const ORD = "7856fffe-b325-4810-998f-ebe873fbd7c8";
const BASE = "/api/v1/admin/orders";
const PAY = "/api/v1/admin/payment-authorizations";
const page = <T,>(items: T[]) => ({ items, page: 1, pageSize: 20, totalCount: items.length, totalPages: 1, hasNextPage: false, hasPreviousPage: false });
const summary = { ordersPlacedToday: 1, totalOrdersInPeriod: 3, awaitingSellerConfirmation: 1, sellerConfirmationOverdue: 1, inFulfillment: 1, completedOrders: 0, cancelledOrders: 1, paymentReconciliationRequired: 0, evaluatedAtUtc: "2026-11-21T12:25:00Z", fromUtc: null, toUtc: null };
const seller = { subOrderId: "s-1", subOrderNumber: "SO-10000001-S1", sellerOrganizationId: "416b15de-d308-49d5-a61a-c8274cc0ee08", sellerLegalName: "Test Seller LLC", sellerTradingName: "Test Seller", subOrderTotal: 41.35, status: "CONFIRMED", fulfillmentStatus: "NOT_STARTED", fulfillmentMethod: "SELF_COLLECTION", confirmationDeadlineUtc: "2026-11-22T11:40:00Z", isEscalated: false, isOverdue: false };
const row = (over: object = {}) => ({
  orderId: ORD, orderNumber: "SO-10000001", buyerUserId: "7cb13120-769d-4a34-ae96-84bca1606807", buyerOrganizationId: null, buyerDisplayName: "Hakeem", buyerEmail: null, buyerAccountType: "INDIVIDUAL",
  sellers: [seller], totalPayableAmount: 41.35, currency: "AED", orderStatus: "PENDING_CONFIRMATION", paymentStatus: "AUTHORIZED", paymentReference: "pi_1", paymentPreAuthAttemptId: "a-1",
  preAuthInternalStatus: "AUTHORIZED", preAuthRecoveryStatus: "NONE", authorizedAmount: 41.35, capturedAmount: 0, isPaymentCaptured: false, requiresPaymentReconciliation: false, createdAtUtc: "2026-11-21T11:45:00Z", earliestConfirmationDeadlineUtc: null, ...over,
});
const detail = (order: object = {}, payment: object = {}) => ({
  order: {
    orderId: ORD, orderNumber: "SO-10000001", buyerUserId: "7cb13120-769d-4a34-ae96-84bca1606807", buyerOrganizationId: null, orderDateUtc: "2026-11-21T11:45:00Z", currency: "AED", aggregateMaterialAmount: 39.38, applicableMaterialVat: 1.97,
    deliveryAmount: 0, deliveryVatAmount: 0, totalPayableAmount: 41.35, status: "PENDING_CONFIRMATION", paymentStatus: "AUTHORIZED", paymentReference: "pi_1", paymentAuthorizedAtUtc: null, rowVersion: "AAAAAAAACzw=", createdAtUtc: "2026-11-21T11:45:00Z", updatedAtUtc: null,
    subOrders: [{ ...seller, parentOrderId: ORD, materialSubtotal: 39.38, applicableMaterialVat: 1.97, claimStatus: "NONE", payoutEligibility: "NOT_ELIGIBLE", deliveredAtUtc: null, sellerConfirmedAtUtc: "2026-11-21T11:54:44Z", sellerRejectedAtUtc: null, sellerRejectionReason: null, timeRemainingSeconds: 82500, items: [{ orderLineId: "l-1", listingId: "x", titleSnapshot: "Industrial Steel Pipe Lot", thumbnailUrlSnapshot: "/api/v1/files/f1f1f1f1-0000-4000-8000-000000000001/download", quantity: 1, unitPrice: 39.38, currency: "AED", taxAmount: 1.97, lineSubtotal: 39.38, lineTotal: 41.35, isWholeLot: true }] }],
    ...order,
  },
  buyer: { buyerUserId: "7cb13120", buyerOrganizationId: null, buyerAccountType: "INDIVIDUAL", displayName: "Hakeem", email: null },
  payment: { attemptId: "a-1", paymentIntentId: "pi_3UeCgg", paymentProvider: "STRIPE", captureMethod: "manual", orderPaymentStatus: "AUTHORIZED", providerStatus: "requires_capture", internalStatus: "AUTHORIZED", recoveryStatus: "NONE", reservationStatus: "HELD_POST_AUTH", authorizedAmount: 41.35, capturableAmount: 41.35, capturedAmount: 0, refundedAmount: 0, currency: "AED", isProviderVerified: true, isPaymentCaptured: false, requiresReconciliation: false, paymentAuthorizedAtUtc: null, authorizationExpiresAtUtc: "2026-11-28T11:40:00Z", failureCode: null, failureMessage: null, ...payment },
  inventoryReservations: [], deliveryEvidence: [], claims: [], escalations: [], acceptanceEvents: [],
});
const timeline = { orderId: ORD, orderNumber: "SO-10000001", currentOrderStatus: "PENDING_CONFIRMATION", currentPaymentStatus: "AUTHORIZED", events: [{ eventId: "e1", eventType: "ORDER_PLACED", category: "ORDER_LIFECYCLE", description: "Order created.", actor: "u", source: "x", occurredAtUtc: "2026-11-21T11:45:00Z", subOrderNumber: null, fromStatus: "DRAFT", toStatus: "PENDING_CONFIRMATION", referenceId: null }] };

const routes = [
  { element: <RequireAuth />, children: [{ path: "/orders", element: <OrdersPage /> }, { path: "/orders/payments", element: <PaymentAuthorizationsPage /> }, { path: "/orders/:orderId", element: <OrderDetailPage /> }] },
  { path: "/login", element: <div>login</div> },
];

describe("BE-25 admin order monitoring", () => {
  it("shows the summary and the list; an authorised hold is never shown as captured", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/summary`, respond: () => ({ body: summary }) },
      { method: "GET", path: BASE, respond: () => ({ body: page([row(), row({ orderId: "o-2", orderNumber: "SO-10000002", paymentStatus: "CAPTURED", isPaymentCaptured: true, capturedAmount: 41.35, orderStatus: "COMPLETED" })]) }) },
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: detail() }) },
    ]);
    const { router } = renderWithApp(routes, "/orders");
    expect(within(await screen.findByRole("table")).getByText("SO-10000001")).toBeInTheDocument();
    // Phone layout: one card per order with its stage and payment up front.
    expect(within(screen.getByRole("list", { name: "Orders" })).getAllByText("SO-10000001")).toHaveLength(1);
    expect(screen.getByText("1 overdue")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("Authorised hold · not captured")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("Captured")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Awaiting seller/ }));
    await waitFor(() => expect(calls.filter((c) => c.url.pathname === BASE).at(-1)!.url.searchParams.get("status")).toBe("PENDING_CONFIRMATION"));
    // Default period is the last 30 days, sent to both the list and the summary.
    expect(calls.find((c) => c.url.pathname === BASE)!.url.searchParams.get("fromUtc")).toBeTruthy();
    expect(calls.find((c) => c.url.pathname === `${BASE}/summary`)!.url.searchParams.get("fromUtc")).toBeTruthy();
    // A row opens the quick view; "Open order" goes to the full page.
    await userEvent.click(within(await screen.findByRole("table")).getByText("SO-10000001"));
    const panel = await screen.findByRole("dialog");
    expect(await within(panel).findByText("Industrial Steel Pipe Lot")).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("link", { name: /Open order/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/orders/${ORD}`));
  });

  it("BE-3: filters by delivery mode on the server and shows each order's and seller part's mode", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/summary`, respond: () => ({ body: summary }) },
      { method: "GET", path: BASE, respond: () => ({ body: page([row({ deliveryMode: "MIXED", deliveryModeLabel: "Mixed Delivery Modes" })]) }) },
      {
        method: "GET",
        path: `${BASE}/${ORD}`,
        respond: () => {
          const d = detail({ status: "IN_FULFILLMENT" });
          d.order.subOrders = [{ ...d.order.subOrders[0], status: "IN_FULFILLMENT", fulfillmentStatus: "IN_TRANSIT", fulfillmentMethod: "STOCKOUT_DELIVERY", deliveryMode: "SELLER_DELIVERY", deliveryModeLabel: "Seller-Managed Delivery", carrierName: "Own truck", trackingNumber: "DXB-42", dispatchedAtUtc: "2026-12-16T08:00:00Z" } as never];
          return { body: d };
        },
      },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
      { method: "GET", path: /\/evidence$/, respond: () => ({ body: [] }) },
    ]);
    renderWithApp(routes, "/orders?mode=SELLER_DELIVERY");
    expect(within(await screen.findByRole("table")).getByTestId("order-delivery-mode")).toHaveTextContent("Mixed Delivery Modes");
    expect(calls.find((c) => c.url.pathname === BASE)!.url.searchParams.get("deliveryMode")).toBe("SELLER_DELIVERY");
    vi.unstubAllGlobals();
  });

  it("BE-3: seller-managed delivery has no StockOut freight buttons; the seller's dispatch details are shown", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      {
        method: "GET",
        path: `${BASE}/${ORD}`,
        respond: () => {
          const d = detail({ status: "IN_FULFILLMENT" });
          d.order.subOrders = [{ ...d.order.subOrders[0], status: "IN_FULFILLMENT", fulfillmentStatus: "IN_TRANSIT", fulfillmentMethod: "STOCKOUT_DELIVERY", deliveryMode: "SELLER_DELIVERY", deliveryModeLabel: "Seller-Managed Delivery", carrierName: "Own truck", trackingNumber: "DXB-42", dispatchedAtUtc: "2026-12-16T08:00:00Z" } as never];
          return { body: d };
        },
      },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
      { method: "GET", path: /\/evidence$/, respond: () => ({ body: [] }) },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    expect(await screen.findByTestId("seller-dispatch")).toHaveTextContent(/Own truck · Tracking DXB-42/);
    expect(screen.getByText(/Seller-Managed Delivery/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark delivered" })).not.toBeInTheDocument();
  });

  it("cancels an order only with a reason, the order rowVersion and one idempotency key; no automatic retry", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    let posts = 0;
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: detail() }) },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
      { method: "POST", path: `${BASE}/${ORD}/cancel`, respond: () => ((posts += 1), { status: 409, body: { status: 409, code: "ORDER_FULFILLMENT_IN_PROGRESS", title: "Conflict" } }) },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    expect(await screen.findByRole("heading", { name: "SO-10000001" })).toBeInTheDocument();
    expect(screen.getByText("Industrial Steel Pipe Lot")).toBeInTheDocument();
    expect(await screen.findByText("Order placed")).toBeInTheDocument();
    expect(screen.getByText(/Nothing has been charged yet/)).toBeInTheDocument();
    const cancel = screen.getByRole("button", { name: "Cancel order" });
    expect(cancel).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Reason for cancelling/), "Buyer asked to cancel");
    await userEvent.click(cancel);
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel order" }));
    expect(await screen.findByText(/already started fulfilling/)).toBeInTheDocument();
    const post = calls.find((c) => c.method === "POST" && c.url.pathname.endsWith("/cancel"))!.body as Record<string, string>;
    expect(post.reason).toBe("Buyer asked to cancel");
    expect(post.expectedRowVersion).toBe("AAAAAAAACzw=");
    expect(post.idempotencyKey).toMatch(/^admin_ord_cancel_/);
    expect(posts).toBe(1);
  });

  it("hides order cancel once the payment is captured", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: detail({ status: "CONFIRMED", paymentStatus: "CAPTURED" }, { isPaymentCaptured: true, capturedAmount: 41.35 }) }) },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    expect(await screen.findByText(/payment is captured, so this order can't be cancelled/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel order" })).not.toBeInTheDocument();
  });

  it("S11: shows what's actually issued for the order (none yet, no PDF) without calling recovery on load", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: detail({ status: "CONFIRMED", paymentStatus: "CAPTURED" }, { isPaymentCaptured: true, capturedAmount: 41.35 }) }) },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
      { method: "GET", path: "/api/v1/admin/invoices", respond: () => ({ body: { items: [], page: 1, pageSize: 20, totalCount: 0, totalPages: 0 } }) },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    expect(await screen.findByText("No invoice has been issued for this order yet (no PDF).")).toBeInTheDocument();
    expect(calls.some((c) => c.url.pathname.endsWith("/recover"))).toBe(false);
    expect(calls.find((c) => c.url.pathname === "/api/v1/admin/invoices")?.url.searchParams.get("orderId")).toBe(ORD);
  });

  it("R34: recovers invoices only after confirmation, and shows issued, waiting and blocked separately", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: detail({ status: "CONFIRMED", paymentStatus: "CAPTURED" }, { isPaymentCaptured: true, capturedAmount: 41.35 }) }) },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
      {
        method: "POST",
        path: `/api/v1/admin/invoices/orders/${ORD}/recover`,
        respond: () => ({ body: [
          { obligationId: "o1", orderId: ORD, subOrderId: "s-1", documentType: "SELLER_MATERIALS_TAX_INVOICE", eligibilityStatus: "ISSUED", blockerCode: null, blockerReason: null, issuedDocumentId: "inv-1", updatedAtUtc: "2026-12-09T10:00:00Z" },
          { obligationId: "o2", orderId: ORD, subOrderId: "s-1", documentType: "STOCKOUT_SERVICE_CHARGE_INVOICE", eligibilityStatus: "ELIGIBLE", blockerCode: null, blockerReason: null, issuedDocumentId: null, updatedAtUtc: "2026-12-09T10:00:00Z" },
          { obligationId: "o3", orderId: ORD, subOrderId: null, documentType: "STOCKOUT_DELIVERY_TAX_INVOICE", eligibilityStatus: "BLOCKED", blockerCode: "ISSUER_TRN_MISSING", blockerReason: "Stockout TRN is not configured.", issuedDocumentId: null, updatedAtUtc: "2026-12-09T10:00:00Z" },
        ] }),
      },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    await userEvent.click(await screen.findByRole("button", { name: "Recover invoices" }));
    expect(calls.some((c) => c.url.pathname.endsWith("/recover"))).toBe(false); // not before confirming
    const dlg = await screen.findByRole("alertdialog");
    await userEvent.click(within(dlg).getByRole("button", { name: "Recover invoices" }));
    expect(await screen.findByText("1 issued · 1 waiting to be issued · 1 blocked")).toBeInTheDocument();
    expect(screen.getByText("Stockout TRN is not configured.")).toBeInTheDocument();
    expect(calls.filter((c) => c.url.pathname.endsWith("/recover"))).toHaveLength(1);
  });

  it("cancels a stuck hold with a reason; holds tied to an order link to the order instead", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const stuck = { attemptId: "30d0148e-863a-4ae6-b687-cde8d3045e3f", checkoutCorrelationId: null, cartId: null, orderId: null, orderNumber: null, buyerUserId: "u", buyerOrganizationId: null, buyerAccountType: "INDIVIDUAL", paymentProvider: "STRIPE", paymentIntentId: "pi_stuck", authorizedAmount: 8349.09, capturableAmount: 8349.09, currency: "AED", providerStatus: "requires_capture", internalStatus: "RECONCILIATION_REQUIRED", recoveryStatus: "POST_AUTH_HOLD_FAILED", reservationStatus: "CONFLICT_OR_FAILED", isProviderVerified: true, failureCode: "POST_AUTH_HOLD_TRANSITION_FAILED", failureMessage: null, paymentAuthorizedAtUtc: null, authorizationExpiresAtUtc: null, cancelledAtUtc: null, createdAtUtc: "2026-11-21T11:24:42Z", updatedAtUtc: null };
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: PAY, respond: () => ({ body: page([stuck, { ...stuck, attemptId: "a-2", orderId: ORD, orderNumber: "SO-10000001", paymentIntentId: "pi_ord" }]) }) },
      { method: "POST", path: `${PAY}/${stuck.attemptId}/cancel`, respond: () => ({ body: { cancelled: true, isIdempotentReplay: false, code: "PAYMENT_PREAUTH_CANCELLED", message: "Payment pre-authorization cancelled." } }) },
    ]);
    renderWithApp(routes, "/orders/payments");
    expect(await screen.findByText("pi_stuck")).toBeInTheDocument();
    expect(calls.find((c) => c.url.pathname === PAY)!.url.searchParams.get("status")).toBe("RECONCILIATION_REQUIRED");
    expect(screen.getByRole("link", { name: "SO-10000001" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel hold" }));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel payment hold" }));
    expect(await within(dialog).findByText("Write the reason for cancelling.")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST" && c.url.pathname.endsWith("/cancel"))).toBe(false);
    await userEvent.type(within(dialog).getByLabelText(/Reason/), "Orphaned hold after hold failure");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel payment hold" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    const post = calls.find((c) => c.method === "POST" && c.url.pathname.endsWith("/cancel"))!.body as Record<string, string>;
    expect(post.reason).toBe("Orphaned hold after hold failure");
    expect(post.idempotencyKey).toMatch(/^admin_pay_cancel_/);
  });

  it("explains a 403 instead of showing an empty list", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const forbidden = () => ({ status: 403, body: { status: 403, code: "FORBIDDEN", title: "Forbidden", detail: "Platform administrator authorization is required." } });
    mockFetch([...sessionRoutes(["catalog:listings:view"]), { method: "GET", path: `${BASE}/summary`, respond: forbidden }, { method: "GET", path: BASE, respond: forbidden }]);
    renderWithApp(routes, "/orders");
    expect(await screen.findByText("Your admin account can't see orders yet")).toBeInTheDocument();
  });

  it("resolves the order's relative photo route against the API host", async () => {
    const { orderAssetUrl } = await import("../order-detail-page");
    const { env } = await import("@/config/env");
    expect(orderAssetUrl("/api/v1/files/f1/download")).toBe(`${env.apiBaseUrl}/api/v1/files/f1/download`);
    expect(orderAssetUrl("api/v1/files/f1/download")).toBe(`${env.apiBaseUrl}/api/v1/files/f1/download`);
    expect(orderAssetUrl("https://cdn.example/x.jpg")).toBe("https://cdn.example/x.jpg");
    expect(orderAssetUrl(null)).toBeNull();
  });
});

describe("order labels: payment records that disagree", () => {
  it("never says 'not captured' when a captured amount is recorded, and blocks cancel", async () => {
    const { paymentLabel, canCancelOrder, isNonCardMethod, paymentMethodLabel } = await import("../order-labels");
    expect(paymentLabel("AUTHORIZED", false, 1354).label).toBe("Check payment · records disagree");
    // Bank transfer: Finance's receipt sets capturedAmount; never a Stripe warning.
    expect(paymentLabel("PENDING_AUTHORIZATION", false, 273, true)).toEqual({ label: "Bank payment received", tone: "success" });
    expect(paymentLabel("PENDING_AUTHORIZATION", false, 0, true).label).toBe("Awaiting bank payment");
    expect(paymentLabel("RECONCILIATION_REQUIRED", false, 0, true).label).toBe("Reconciliation required");
    // Cancelled order: nothing is due even while the server leaves the payment open; money already received still shows.
    expect(paymentLabel("PENDING_AUTHORIZATION", false, 0, true, true)).toEqual({ label: "No payment due", tone: "neutral" });
    expect(paymentLabel("PENDING_AUTHORIZATION", false, 100, true, true).label).toBe("Bank payment received");
    // B2: the server's paymentMethod decides; the reference prefix is not used, and unknown is never "Card".
    expect(isNonCardMethod("BANK_TRANSFER")).toBe(true);
    expect(isNonCardMethod("CHEQUE")).toBe(true);
    expect(isNonCardMethod("CARD")).toBe(false);
    expect(paymentMethodLabel("CHEQUE")).toBe("Cheque");
    expect(paymentMethodLabel(null)).toBe("Method not recorded");
    expect(paymentMethodLabel("WIRE_LEGACY")).not.toBe("Card");
    expect(paymentLabel("AUTHORIZED", false, 0).label).toBe("Authorised hold · not captured");
    expect(canCancelOrder("CONFIRMED", false, 1354)).toBe(false);
    expect(canCancelOrder("CONFIRMED", false, 0)).toBe(true);
  });
});

describe("bank transfer order: buyer proof is reachable from the order page", () => {
  it("shows the bank payment with a link to review the proof, and hides the empty Stripe card", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const ob = { obligationId: "ob-1", orderId: ORD, orderNumber: "SO-10000001", buyerOrganizationId: null, paymentMethod: "BANK_TRANSFER", expectedAmount: 41.35, confirmedReceivedAmount: 0, allocatedAmount: 0, outstandingAmount: 41.35, excessAmount: 0, currency: "AED", obligationStatus: "EVIDENCE_SUBMITTED", evidenceStatus: "SUBMITTED", chequeStatus: null, reconciliationStatus: null, paymentReference: "STK-BT-1", reservationDeadlineUtc: "2026-12-14T12:00:00Z", clearedAtUtc: null, createdAtUtc: "2026-12-09T03:06:00Z" };
    mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: detail({ paymentReference: "STK-BT-1", paymentStatus: "PENDING_AUTHORIZATION" }, { paymentIntentId: null, paymentMethod: "BANK_TRANSFER", paymentProvider: "APPROVED_BANK_ARRANGEMENT" }) }) },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
      { method: "GET", path: "/api/v1/admin/payments", respond: () => ({ body: { items: [ob], totalCount: 1, page: 1, pageSize: 1 } }) },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    expect(await screen.findByText("Buyer sent payment proof")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review proof & record payment" })).toHaveAttribute("href", "/payments?view=noncard&obligation=ob-1");
    expect(screen.queryByText("Stripe payment")).not.toBeInTheDocument();
  });

  it("cancelled order with a payment still open: warns not to record a receipt and never offers to record one", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const ob = { obligationId: "ob-1", orderId: ORD, orderNumber: "SO-10000015", buyerOrganizationId: null, paymentMethod: "BANK_TRANSFER", expectedAmount: 805.3, confirmedReceivedAmount: 0, allocatedAmount: 0, outstandingAmount: 805.3, excessAmount: 0, currency: "AED", obligationStatus: "AWAITING_TRANSFER", evidenceStatus: "SUBMITTED", chequeStatus: null, reconciliationStatus: null, paymentReference: "STK-BT-1", reservationDeadlineUtc: "2026-12-22T12:00:00Z", clearedAtUtc: null, createdAtUtc: "2026-12-16T14:08:00Z" };
    const base = detail();
    mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: detail({ status: "CANCELLED", paymentReference: "STK-BT-1", paymentStatus: "PENDING_AUTHORIZATION", subOrders: [{ ...base.order.subOrders[0], status: "CANCELLED" }] }, { paymentIntentId: null, paymentMethod: "BANK_TRANSFER", paymentProvider: "APPROVED_BANK_ARRANGEMENT" }) }) },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
      { method: "GET", path: "/api/v1/admin/payments", respond: () => ({ body: { items: [ob], totalCount: 1, page: 1, pageSize: 1 } }) },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    expect(await screen.findByText("Order cancelled: don't record a receipt")).toBeInTheDocument();
    expect(screen.getByText("No payment due")).toBeInTheDocument();
    expect(screen.queryByText("Awaiting bank payment")).not.toBeInTheDocument();
    expect(screen.queryByText("Buyer sent payment proof")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View payment record" })).toHaveAttribute("href", "/payments?view=noncard&obligation=ob-1");
  });
});

describe("E5 accept / reject for the seller; E2 verify proof", () => {
  const pending = (over: object = {}) => detail({ subOrders: [{ ...detail().order.subOrders[0], status: "PENDING_CONFIRMATION", sellerConfirmedAtUtc: null, rowVersion: "AAAAAAAAB9E=", sellerContact: { sellerOrganizationId: "o", organizationName: "Test Seller", contactPersonName: "Ali", phoneNumber: "+971500000000", emailAddress: null }, ...over }] });

  it("accepts for the seller with how they were reached, a reason, the rowVersion and one idempotency key", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: pending({ allowedOperations: ["CONFIRM_FOR_SELLER", "REJECT_FOR_SELLER"] }) }) },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
      { method: "POST", path: `${BASE}/suborders/s-1/confirm`, respond: () => ({ body: {} }) },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    expect(await screen.findByRole("link", { name: "+971500000000" })).toHaveAttribute("href", "tel:+971500000000");
    await userEvent.click(screen.getByRole("button", { name: "Accept for seller" }));
    const form = screen.getByRole("form", { name: "Accept for seller" });
    const submit = within(form).getByRole("button", { name: "Accept for seller" });
    expect(submit).toBeDisabled();
    await userEvent.type(within(form).getByLabelText(/What did the seller say/), "Seller confirmed by phone");
    await userEvent.click(submit);
    await screen.findByText(/Accepted for the seller/);
    const post = calls.find((c) => c.url.pathname.endsWith("/confirm"))!;
    expect(post.headers.get("Idempotency-Key")).toMatch(/^admin_so_confirm_/);
    expect(post.body).toMatchObject({ reason: "Seller confirmed by phone", contactedSellerVia: "PHONE", rowVersion: "AAAAAAAAB9E=" });
    expect((post.body as { idempotencyKey: string }).idempotencyKey).toMatch(/^admin_so_confirm_/);
  });

  it("FE18-08C: accepts part of a Rev.02 unpaid order with per-line quantities and a reason", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const base = detail().order.subOrders[0];
    const item = { ...base.items[0], orderLineId: "l-1", quantity: 100, orderedQuantity: 100, isWholeLot: false, titleSnapshot: "York FCU" };
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: pending({ allowedOperations: ["CONFIRM_FOR_SELLER"], policyVersion: "STK-POL-BSP-001_R02", paidAtUtc: null, items: [item] }) }) },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
      { method: "POST", path: `${BASE}/suborders/s-1/confirm`, respond: () => ({ body: {} }) },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    await userEvent.click(await screen.findByRole("button", { name: "Accept for seller" }));
    const form = screen.getByRole("form", { name: "Accept for seller" });
    await userEvent.click(within(form).getByLabelText(/only part of the order/));
    const qty = within(form).getByLabelText("Accepted");
    await userEvent.clear(qty);
    await userEvent.type(qty, "20");
    await userEvent.type(within(form).getByLabelText(/What did the seller say/), "Only 20 in stock");
    const submit = within(form).getByRole("button", { name: "Accept part for seller" });
    expect(submit).toBeDisabled();
    await userEvent.type(within(form).getByLabelText(/Why less of York FCU/), "Only 20 units left");
    await userEvent.click(submit);
    await screen.findByText(/Part accepted for the seller/);
    const post = calls.find((c) => c.url.pathname.endsWith("/confirm"))!;
    expect(post.body).toMatchObject({ lines: [{ orderLineId: "l-1", acceptedQuantity: 20, partialReason: "Only 20 units left" }] });
  });

  it("FE18-08C: offers no part-acceptance for older or paid orders", async () => {
    const { canPartiallyConfirm, buildConfirmLines } = await import("../partial-confirm");
    expect(canPartiallyConfirm({ policyVersion: "STK-POL-BSP-001_R01", paidAtUtc: null })).toBe(false);
    expect(canPartiallyConfirm({ policyVersion: "STK-POL-BSP-001_R02", paidAtUtc: "2026-12-19T00:00:00Z" })).toBe(false);
    const lot = { orderLineId: "a", quantity: 5, isWholeLot: true } as never;
    expect(buildConfirmLines([lot], { a: { qty: "3", reason: "x" } }).errors.a).toMatch(/Whole lot/);
    expect(buildConfirmLines([lot], { a: { qty: "5", reason: "" } }).lines).toBeUndefined();
    expect(buildConfirmLines([lot], { a: { qty: "0", reason: "none" } }).allZero).toBe(true);
  });

  it("shows no buttons when the server doesn't allow acting for the seller", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: pending({ allowedOperations: [] }) }) },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    expect(await screen.findByText(/Ask the seller to accept or reject/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept for seller" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject for seller" })).not.toBeInTheDocument();
  });

  it("rejects with a free-text reason (no invented reason code)", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: pending({ allowedOperations: ["REJECT_FOR_SELLER"] }) }) },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
      { method: "POST", path: `${BASE}/suborders/s-1/reject`, respond: () => ({ body: {} }) },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    await userEvent.click(await screen.findByRole("button", { name: "Reject for seller" }));
    await userEvent.type(screen.getByLabelText(/Why is it rejected/), "Item sold elsewhere");
    await userEvent.click(within(screen.getByRole("form", { name: "Reject for seller" })).getByRole("button", { name: "Reject for seller" }));
    await screen.findByText(/Rejected for the seller/);
    expect(calls.find((c) => c.url.pathname.endsWith("/reject"))!.body).toMatchObject({ reasonCode: "", reason: "Item sold elsewhere", rowVersion: "AAAAAAAAB9E=" });
  });

  it("verifies recorded proof on a delivered part with the sub-order rowVersion as If-Match", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const delivered = detail({ subOrders: [{ ...detail().order.subOrders[0], status: "DELIVERED", fulfillmentStatus: "DELIVERED", rowVersion: "AAAAAAAAB9E=", isDeliveryProofVerified: false }] });
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: delivered }) },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
      { method: "GET", path: `${BASE}/suborders/s-1/evidence`, respond: () => ({ body: [{ evidenceId: "ev-1", subOrderId: "s-1", orderId: ORD, evidenceType: "STOCKOUT_DELIVERY_PROOF", fileAssetId: null, documentReference: "POD-1", recordedBy: "a", recordedAtUtc: "2026-12-01T09:00:00Z", verificationStatus: "VERIFIED", verifiedBy: "a", verifiedAtUtc: null, notes: null }] }) },
      { method: "POST", path: `${BASE}/suborders/s-1/evidence/ev-1/verify`, respond: () => ({ body: {} }) },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    await userEvent.click(await screen.findByRole("button", { name: "Verify proof" }));
    expect(calls.some((c) => c.url.pathname.endsWith("/verify"))).toBe(false);
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Verify proof" }));
    await waitFor(() => expect(calls.some((c) => c.url.pathname.endsWith("/verify"))).toBe(true));
    expect(calls.find((c) => c.url.pathname.endsWith("/verify"))!.headers.get("If-Match")).toBe("AAAAAAAAB9E=");
  });

  it("B3: rejects a placeholder proof (no file) with a reason and the sub-order rowVersion as If-Match", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const delivered = detail({ subOrders: [{ ...detail().order.subOrders[0], status: "DELIVERED", fulfillmentStatus: "DELIVERED", rowVersion: "AAAAAAAAB9E=", isDeliveryProofVerified: false }] });
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      { method: "GET", path: `${BASE}/${ORD}`, respond: () => ({ body: delivered }) },
      { method: "GET", path: `${BASE}/${ORD}/timeline`, respond: () => ({ body: timeline }) },
      { method: "GET", path: `${BASE}/suborders/s-1/evidence`, respond: () => ({ body: [{ evidenceId: "ev-9", subOrderId: "s-1", orderId: ORD, evidenceType: "STOCKOUT_DELIVERY_PROOF", fileAssetId: null, documentReference: "1234", recordedBy: "a", recordedAtUtc: "2026-12-09T09:00:00Z", verificationStatus: "VERIFIED", verifiedBy: "a", verifiedAtUtc: null, notes: null }] }) },
      { method: "POST", path: `${BASE}/suborders/s-1/evidence/ev-9/reject`, respond: () => ({ body: {} }) },
    ]);
    renderWithApp(routes, `/orders/${ORD}`);
    expect(await screen.findByText("no file attached")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reject proof" }));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.type(within(dialog).getByLabelText(/Why is this proof unsuitable/), "Placeholder reference, no file");
    await userEvent.click(within(dialog).getByRole("button", { name: "Reject proof" }));
    await waitFor(() => expect(calls.some((c) => c.url.pathname.endsWith("/ev-9/reject"))).toBe(true));
    const call = calls.find((c) => c.url.pathname.endsWith("/ev-9/reject"))!;
    expect(call.headers.get("If-Match")).toBe("AAAAAAAAB9E=");
    expect(call.body).toEqual({ reason: "Placeholder reference, no file" });
  });
});
