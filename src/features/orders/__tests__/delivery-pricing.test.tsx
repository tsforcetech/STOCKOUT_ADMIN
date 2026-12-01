import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { DeliveryPricing } from "../order-detail-page";

const b = {
  deliveryProvider: "QUIQUP", providerQuoteReference: "Q-100", providerDeliveryCharge: 100, stockoutMarkupPercent: 10, stockoutMarkupAmount: 10,
  customerDeliveryCharge: 110, deliveryFeeSubtotal: 104.76, deliveryVatAmount: 5.24, totalDeliveryGrossAmount: 110, currency: "AED",
  quoteTimestampUtc: "2026-11-30T13:00:00Z", quoteExpiresAtUtc: "2026-11-30T13:15:00Z", subOrders: [],
};

describe("admin delivery pricing breakdown (delivery pricing handoff 30 Nov)", () => {
  it("shows provider charge, the 10% markup and what the buyer pays", () => {
    render(<DeliveryPricing b={b} />);
    expect(screen.getByText(/QUIQUP/)).toBeInTheDocument();
    expect(screen.getByText("StockOut markup (10%)")).toBeInTheDocument();
    expect(screen.getByText(/100\.00/)).toBeInTheDocument();
    expect(screen.getByText(/110\.00/)).toBeInTheDocument();
  });

  it("hides on fixed-price orders that have no provider quote", () => {
    const { container } = render(<DeliveryPricing b={{ ...b, providerDeliveryCharge: null, customerDeliveryCharge: null }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the Porter vehicle, fare in fils and each seller's shipment", () => {
    const sub = (n: string, provider: number, markup: number, customer: number) => ({ subOrderId: n, subOrderNumber: n, sellerOrganizationId: "s", deliveryMode: "PLATFORM_ARRANGED_DELIVERY", fulfillmentMethod: "StockoutDelivery", deliveryProvider: "PORTER", providerQuoteReference: null, providerDeliveryCharge: provider, stockoutMarkupPercent: 10, stockoutMarkupAmount: markup, customerDeliveryCharge: customer, deliveryFeeSubtotal: 0, deliveryVatAmount: 0, quoteTimestampUtc: null, quoteExpiresAtUtc: null, selectedVehicleType: "Car" });
    render(<DeliveryPricing b={{ ...b, deliveryProvider: "PORTER", selectedVehicleType: "Pickup 1Ton", providerFareFils: 7138, subOrders: [sub("SO-1-S1", 50, 5, 55), sub("SO-1-S2", 80, 8, 88)] }} />);
    expect(screen.getByText(/Pickup 1Ton/)).toBeInTheDocument();
    expect(screen.getByText(/7,138 fils/)).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Delivery per seller shipment" })).toHaveTextContent("SO-1-S2");
  });
});
