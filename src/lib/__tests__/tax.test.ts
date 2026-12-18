import { describe, expect, it } from "vitest";
import { showVat, VAT_ENABLED } from "@/lib/tax";

describe("VAT display switch (StockOut not VAT registered yet)", () => {
  it("is off, hides zero VAT, and keeps VAT the API recorded", () => {
    expect(VAT_ENABLED).toBe(false);
    expect(showVat(0)).toBe(false);
    expect(showVat(null)).toBe(false);
    expect(showVat(265.05)).toBe(true);
  });
});
