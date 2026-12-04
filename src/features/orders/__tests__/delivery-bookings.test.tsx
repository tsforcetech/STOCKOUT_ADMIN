import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";
import { DeliveryBookingsPanel } from "../delivery-bookings-panel";
import type { AdminShipmentBookingDto } from "@/api/types/admin-orders";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const ORD = "7856fffe-b325-4810-998f-ebe873fbd7c8";
const SUB = "9d1c1d2e-1111-4222-8333-444455556661";
const booking = (over: Partial<AdminShipmentBookingDto> = {}) =>
  ({
    bookingId: "b1", orderId: ORD, subOrderId: SUB, shipmentId: "sh1", providerName: "PORTER", environmentName: "Production", providerRequestId: "stk-req-1", providerOrderId: null,
    bookingStatus: "FAILED", previousBookingStatus: "PROCESSING", providerSubmissionState: "DEFINITIVELY_REJECTED", lastProviderHttpStatusCode: 422, providerStatus: null, selectedVehicleId: 3, selectedVehicleType: "Pickup 1Ton",
    estimatedPickupTimeUtc: null, driverName: null, driverVehicleNumber: null, driverVehicleType: null, driverAssignedAtUtc: null, physicalCollectionAtUtc: null, physicalCollectionEvidenceSource: null,
    deliveryCompletedAtUtc: null, deliveryCompletionEvidenceSource: null, originalQuotedProviderAmount: 71.38, bookedEstimatedProviderFare: null, bookedProviderFareFils: null, finalActualProviderFare: null,
    finalActualProviderFareFils: null, currency: "AED", originalCustomerDeliveryCharge: 78.52, originalStockoutMarkup: 7.14, fareVariance: null, actualVsBookedFareVariance: null, actualVsQuotedFareVariance: null,
    fareEvidenceSource: null, fareReconciliationStatus: null, fareReconciledAtUtc: null, webhookApproximateActualFareAed: null, trackingUrl: null, bookingConfirmedAtUtc: null, lastProviderEventType: null,
    lastProviderEventAtUtc: null, lastSuccessfulTrackAtUtc: null, nextReconciliationAtUtc: null, consecutiveReconciliationFailures: 0, reconciliationStatus: null, pendingReconciliationReason: null,
    isRetryExhausted: false, requiresManualReconciliation: false, manualReconciliationReason: null, attemptCount: 1, latestAttemptAtUtc: null, nextRetryAtUtc: null,
    lastErrorCode: "PORTER_INSUFFICIENT_WALLET_BALANCE", lastErrorMessage: "Top up the Porter wallet", cancellationRequestedAtUtc: null, carrierCancellationStatus: null, carrierCancelledAtUtc: null,
    createdAtUtc: "2026-12-01T12:00:00Z", updatedAtUtc: "2026-12-01T12:00:05Z", ...over,
  }) as AdminShipmentBookingDto;

describe("admin Porter delivery bookings (PORTER-BOOKING-01 v1.1 / TRACKING-01)", () => {
  it("failed booking: shows the error and fares; retry asks first and posts to the retry route", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes([]),
      { method: "GET", path: `/api/v1/admin/orders/${ORD}/delivery-timeline`, respond: () => ({ body: [] }) },
      { method: "POST", path: `/api/v1/admin/orders/suborders/${SUB}/delivery-booking/retry`, respond: () => ({ body: { bookingId: "b1", orderId: ORD, subOrderId: SUB, providerRequestId: "stk-req-1", bookingStatus: "QUEUED", code: "OK", message: "", booking: null } }) },
    ]);
    renderWithApp([{ path: "/", element: <DeliveryBookingsPanel orderId={ORD} bookings={[booking()]} /> }], "/");
    expect(screen.getByText("PORTER_INSUFFICIENT_WALLET_BALANCE")).toBeInTheDocument();
    expect(screen.getByText("71.38", { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Check with carrier/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Retry booking/ }));
    const dlg = await screen.findByRole("alertdialog");
    expect(dlg).toHaveTextContent(/same request ID/);
    await userEvent.click(within(dlg).getByRole("button", { name: "Retry booking" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url.pathname.endsWith("/delivery-booking/retry"))).toBe(true));
  });

  it("confirmed booking: no retry, a carrier check with the CRN, and the event timeline", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes([]),
      { method: "GET", path: `/api/v1/admin/orders/${ORD}/delivery-timeline`, respond: () => ({ body: [{ lifecycleEventId: "e1", bookingId: "b1", orderId: ORD, subOrderId: SUB, providerOrderId: "CRN-1", eventSource: "WEBHOOK", eventType: "ORDER_ACCEPTED", providerStatus: "accepted", driverName: "Ahmed", driverVehicleNumber: "D 12345", driverMobileMasked: null, providerEventAtUtc: "2026-12-01T12:05:00Z", observedAtUtc: "2026-12-01T12:05:01Z", notes: null }] }) },
      { method: "POST", path: `/api/v1/admin/orders/suborders/${SUB}/delivery-booking/reconcile`, respond: () => ({ body: booking({ bookingStatus: "CONFIRMED", providerOrderId: "CRN-1" }) }) },
    ]);
    renderWithApp([{ path: "/", element: <DeliveryBookingsPanel orderId={ORD} bookings={[booking({ bookingStatus: "CONFIRMED", providerOrderId: "CRN-1", lastErrorCode: null, lastErrorMessage: null })]} /> }], "/");
    expect(screen.queryByRole("button", { name: /Retry booking/ })).toBeNull();
    expect(await screen.findByText(/Carrier events \(1\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Check with carrier/ }));
    await waitFor(() => expect(calls.find((c) => c.url.pathname.endsWith("/reconcile"))?.url.searchParams.get("reason")).toBeTruthy());
  });
});
