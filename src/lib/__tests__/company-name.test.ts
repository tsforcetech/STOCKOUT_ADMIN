import { describe, expect, it } from "vitest";
import { companyName, otherCompanyName } from "../company-name";

describe("companyName", () => {
  it("prefers the registered company over a trading name typed as a person", () => {
    expect(companyName({ legalName: "STK TEST", tradingName: "MUHAMMED HAKEEM M", fullName: "MUHAMMED HAKEEM" })).toBe("STK TEST");
  });
  it("falls back to trading/display name, then the person, then the fallback", () => {
    expect(companyName({ legalName: " ", tradingName: "TAF" })).toBe("TAF");
    expect(companyName({ displayName: "MENA" })).toBe("MENA");
    expect(companyName({ fullName: "Hamed" })).toBe("Hamed");
    expect(companyName(null, "Unnamed buyer")).toBe("Unnamed buyer");
  });
  it("gives the other name only when it differs", () => {
    expect(otherCompanyName({ legalName: "TAF LLC", tradingName: "TAF" })).toBe("TAF");
    expect(otherCompanyName({ legalName: "Shalom LLC", displayName: "shalom llc" })).toBeNull();
  });
});
