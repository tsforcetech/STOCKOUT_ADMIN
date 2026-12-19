import { afterEach, describe, expect, it } from "vitest";
import { isVatEnabled, loadTaxSettings, setVatEnabled, showVat } from "@/lib/tax";
import { mockFetch } from "@/test/http";

afterEach(() => setVatEnabled(false));

describe("VAT display switch (platform tax settings)", () => {
  it("is off by default, hides zero VAT, and keeps VAT the API recorded", () => {
    expect(isVatEnabled()).toBe(false);
    expect(showVat(0)).toBe(false);
    expect(showVat(null)).toBe(false);
    expect(showVat(265.05)).toBe(true);
  });

  it("follows vatEnabled from the public tax settings, not the rate", async () => {
    mockFetch([{ method: "GET", path: "/api/v1/platform/tax-settings", respond: () => ({ body: { success: true, data: { vatEnabled: false, vatRatePercent: 5, vatEffectiveFromUtc: null } } }) }]);
    await loadTaxSettings();
    expect(isVatEnabled()).toBe(false);
    mockFetch([{ method: "GET", path: "/api/v1/platform/tax-settings", respond: () => ({ body: { success: true, data: { vatEnabled: true, vatRatePercent: 5, vatEffectiveFromUtc: null } } }) }]);
    await loadTaxSettings();
    expect(isVatEnabled()).toBe(true);
    expect(showVat(0)).toBe(true);
  });
});
