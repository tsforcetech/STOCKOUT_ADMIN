import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DeliveriesPage from "../deliveries-page";
import DeliveryDetailPage, { toLocalInput } from "../delivery-detail-page";
import { parseAddress, providerLabel } from "../shared";
import { RequireAuth } from "@/lib/auth/guards";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";

afterEach(() => vi.unstubAllGlobals());

const SO = "aaaaaaaa-0000-4000-8000-000000000001";
const ORDER = "bbbbbbbb-0000-4000-8000-000000000001";
const EX = "cccccccc-0000-4000-8000-000000000001";

const item = {
  subOrderId: SO, orderId: ORDER, orderNumber: "ORD-10000006", subOrderNumber: "SO-10000006-S1", sellerOrganizationId: "org-s", sellerTradingName: "Sharaco",
  buyerUserId: "u-b", buyerOrganizationId: "org-b", subOrderStatus: "CONFIRMED", fulfillmentStatus: "PREPARING", fulfillmentMethod: "STOCKOUT_DELIVERY",
  scheduleConfirmationStatus: "UNSCHEDULED", confirmedCollectionAppointmentUtc: null, confirmedDeliveryAppointmentUtc: null, bookingId: null, providerName: null,
  environmentName: null, providerRequestId: null, providerOrderId: null, bookingStatus: null, providerStatus: null, reconciliationStatus: null, fareReconciliationStatus: null,
  carrierCancellationStatus: null, requiresManualReconciliation: false, manualReconciliationStatus: null, manualReconciliationReason: null, openExceptionCount: 1,
  estimatedPickupTimeUtc: null, physicalCollectionAtUtc: null, deliveredAtUtc: null, createdAtUtc: "2026-12-01T08:00:00", updatedAtUtc: "2026-12-02T08:00:00",
};
const summary = {
  pendingPreparation: 3, readyForCollection: 0, bookingPending: 0, awaitingDriver: 0, driverAssigned: 0, inTransit: 1, delivered: 4, cancelled: 0,
  deliveryExceptions: 1, manualReconciliationRequired: 0, fareReconciliationPending: 0, evaluatedAtUtc: "2026-12-09T08:00:00",
};
const exception = {
  exceptionId: EX, subOrderId: SO, orderId: ORDER, bookingId: null, exceptionType: "DELIVERY_DELAYED", source: "ADMIN", status: "OPEN", severity: "HIGH",
  summary: "Truck broke down on the way", recommendedAction: null, resolutionEvidenceSource: null, resolutionEvidenceRef: null, resolutionNotes: null,
  createdAtUtc: "2026-12-02T08:00:00", updatedAtUtc: "2026-12-02T08:00:00", resolvedAtUtc: null, resolvedByUserId: null, rowVersion: "AAAAAAAAB9E=",
};
const detail = {
  subOrderId: SO, orderId: ORDER, orderNumber: "ORD-10000006", subOrderNumber: "SO-10000006-S1", sellerOrganizationId: "org-s", sellerLegalName: "Sharaco LLC",
  sellerTradingName: "Sharaco", buyerUserId: "u-b", buyerOrganizationId: "org-b", subOrderStatus: "CONFIRMED", fulfillmentStatus: "PREPARING",
  fulfillmentMethod: "STOCKOUT_DELIVERY", collectionInstructions: null, collectionReference: null, collectionReadyAtUtc: null,
  deliveryAddressSnapshotJson: JSON.stringify({ contactName: "Ali", contactPhone: "+971500000000", street: "Sheikh Zayed Rd", area: "Al Quoz", city: "Dubai" }),
  deliverySchedule: {
    requestedCollectionWindowStartUtc: null, requestedCollectionWindowEndUtc: null, confirmedCollectionAppointmentUtc: null, requestedDeliveryWindowStartUtc: null,
    requestedDeliveryWindowEndUtc: null, confirmedDeliveryAppointmentUtc: null, scheduleSource: null, scheduleConfirmationStatus: "UNSCHEDULED", scheduleUpdatedAtUtc: null,
    requiresCarrierReconciliation: false, carrierReconciliationNote: null,
  },
  booking: null,
  financialBreakdown: {
    originalQuotedProviderFare: null, originalCustomerDeliveryCharge: 10, originalStockoutMarkup: null, bookedEstimatedProviderFare: null, finalActualProviderFare: null,
    actualVsBookedFareVariance: null, actualVsQuotedFareVariance: null, fareEvidenceSource: null, fareReconciliationStatus: null, originalInvoiceDeliveryComponent: 10,
    buyerDeliveryRefundEntitlement: 0, retainedDeliveryCharge: 0, sellerDeliveryLiability: 0, confirmedLiabilityRecovery: 0, outstandingLiability: 0,
    carrierCancellationStatus: null, financialReconciliationStatus: null,
  },
  exceptions: [exception],
  lifecycleTimeline: [],
  evidence: [],
  scheduleAudit: [],
};
const orderDetail = {
  order: {
    orderId: ORDER, orderNumber: "ORD-10000006", subOrders: [
      { subOrderId: SO, subOrderNumber: "SO-10000006-S1", status: "CONFIRMED", fulfillmentStatus: "PREPARING", fulfillmentMethod: "STOCKOUT_DELIVERY", rowVersion: "AAAAAAAAB9A=", items: [] },
    ],
  },
  buyer: null, payment: null, inventoryReservations: [], deliveryEvidence: [], claims: [], escalations: [], acceptanceEvents: [],
};

const routes = [
  { element: <RequireAuth />, children: [{ path: "/delivery", element: <DeliveriesPage /> }, { path: "/delivery/:subOrderId", element: <DeliveryDetailPage /> }] },
  { path: "/login", element: <div>login</div> },
];
const api = (extra: Parameters<typeof mockFetch>[0] = []) =>
  mockFetch([
    ...sessionRoutes([], [{ code: "PLATFORM_ADMIN", name: "Platform Admin" }]),
    { method: "GET", path: "/api/v1/admin/deliveries", respond: () => ({ body: { items: [item], page: 1, pageSize: 20, totalCount: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false } }) },
    { method: "GET", path: "/api/v1/admin/deliveries/summary", respond: () => ({ body: summary }) },
    { method: "GET", path: `/api/v1/admin/deliveries/suborders/${SO}`, respond: () => ({ body: detail }) },
    { method: "GET", path: `/api/v1/admin/orders/${ORDER}`, respond: () => ({ body: orderDetail }) },
    ...extra,
  ]);

describe("Deliveries dashboard", () => {
  it("lists shipments with summary tiles, labels manual delivery as the StockOut team and filters by exceptions", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = api();
    renderWithApp(routes, "/delivery");
    expect(await screen.findByText("SO-10000006-S1")).toBeInTheDocument();
    expect(screen.getByText("Manual (StockOut team)")).toBeInTheDocument();
    expect(screen.getByText("1 open exception")).toBeInTheDocument();
    expect(screen.getByText("Being prepared")).toBeInTheDocument();
    expect(screen.queryByText(/porter/i)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Open exceptions" }));
    await waitFor(() => expect(calls.some((c) => c.url.pathname === "/api/v1/admin/deliveries" && c.url.searchParams.get("hasException") === "true")).toBe(true));
    const first = calls.find((c) => c.url.pathname === "/api/v1/admin/deliveries");
    expect(first?.url.searchParams.get("hasException")).toBeNull();
  });

  it("shows the shipment detail: address from the checkout snapshot, manual handling, no carrier booking or tracking", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    api();
    renderWithApp(routes, `/delivery/${SO}`);
    expect(await screen.findByRole("heading", { name: "SO-10000006-S1" })).toBeInTheDocument();
    expect(screen.getByText("Manual (StockOut team)")).toBeInTheDocument();
    expect(screen.getByText(/Sheikh Zayed Rd/)).toBeInTheDocument();
    expect(screen.getByText("Ali · +971500000000")).toBeInTheDocument();
    expect(screen.queryByText("Carrier booking")).not.toBeInTheDocument();
    expect(screen.queryByText(/porter/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/tracking/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ORD-10000006" })).toHaveAttribute("href", `/orders/${ORDER}`);
    // fulfilment update reuses the order's sub-order (with its rowVersion)
    expect(await screen.findByRole("button", { name: /in transit/i })).toBeInTheDocument();
  });

  it("saves a schedule change with the reason and the sub-order rowVersion", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = api([{ method: "PUT", path: `/api/v1/admin/orders/suborders/${SO}/delivery-schedule`, respond: () => ({ body: detail.deliverySchedule }) }]);
    renderWithApp(routes, `/delivery/${SO}`);
    const edit = await screen.findByRole("button", { name: "Edit schedule" });
    await waitFor(() => expect(edit).toBeEnabled());
    await userEvent.click(edit);
    const dlg = await screen.findByRole("dialog");
    const save = within(dlg).getByRole("button", { name: "Save schedule" });
    expect(save).toBeDisabled(); // reason required
    await userEvent.type(within(dlg).getByLabelText(/Confirmed delivery/), "2026-12-12T10:30");
    await userEvent.type(within(dlg).getByLabelText(/Reason for change/), "Buyer asked for Friday");
    await userEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.body).toMatchObject({
      changeReason: "Buyer asked for Friday",
      expectedRowVersion: "AAAAAAAAB9A=",
      confirmedDeliveryAppointmentUtc: new Date("2026-12-12T10:30").toISOString(),
      requestedCollectionWindowStartUtc: null,
    });
  });

  it("acknowledges and resolves an exception with the exception's rowVersion; resolving needs evidence", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = api([
      { method: "POST", path: `/api/v1/admin/deliveries/exceptions/${EX}/acknowledge`, respond: () => ({ body: { ...exception, status: "ACKNOWLEDGED" } }) },
      { method: "POST", path: `/api/v1/admin/deliveries/exceptions/${EX}/resolve`, respond: () => ({ body: { ...exception, status: "RESOLVED" } }) },
    ]);
    renderWithApp(routes, `/delivery/${SO}`);
    await userEvent.click(await screen.findByRole("button", { name: "Acknowledge" }));
    let dlg = await screen.findByRole("dialog");
    await userEvent.click(within(dlg).getByRole("combobox"));
    await userEvent.click(await screen.findByRole("option", { name: "Under investigation" }));
    await userEvent.type(within(dlg).getByLabelText("Notes"), "Calling the driver");
    await userEvent.click(within(dlg).getByRole("button", { name: "Acknowledge" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const ack = calls.find((c) => c.url.pathname.endsWith("/acknowledge"))!;
    expect(ack.body).toEqual({ status: "UNDER_INVESTIGATION", notes: "Calling the driver", expectedRowVersion: "AAAAAAAAB9E=" });

    await userEvent.click(screen.getByRole("button", { name: "Resolve" }));
    dlg = await screen.findByRole("dialog");
    const save = within(dlg).getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    await userEvent.type(within(dlg).getByLabelText(/Evidence source/), "Delivery note");
    await userEvent.type(within(dlg).getByLabelText(/Evidence reference/), "DN-881");
    await userEvent.type(within(dlg).getByLabelText(/Notes/), "Delivered next morning");
    await userEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.url.pathname.endsWith("/resolve"))).toBe(true));
    const resolve = calls.find((c) => c.url.pathname.endsWith("/resolve"))!;
    expect(resolve.body).toEqual({ action: "RESOLVED", evidenceSource: "Delivery note", evidenceReference: "DN-881", resolutionNotes: "Delivered next morning", expectedRowVersion: "AAAAAAAAB9E=" });
  });
});

describe("delivery helpers", () => {
  it("never invents a carrier and tolerates bad address JSON", () => {
    expect(providerLabel(null, "STOCKOUT_DELIVERY")).toBe("Manual (StockOut team)");
    expect(providerLabel(null, "SELF_COLLECTION")).toBe("Buyer collection");
    expect(providerLabel("ACME", "STOCKOUT_DELIVERY")).toBe("ACME");
    expect(parseAddress("{not json")).toBeNull();
    expect(parseAddress(null)).toBeNull();
    expect(toLocalInput(null)).toBe("");
    expect(toLocalInput("2026-12-12T10:30:00Z")).toBe(toLocalInput(new Date("2026-12-12T10:30:00Z").toISOString()));
  });
});
