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
});
