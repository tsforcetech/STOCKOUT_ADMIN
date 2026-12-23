import { describe, expect, it } from "vitest";
import { locationChange } from "../edit-listing";

describe("admin listing location (CL079)", () => {
  it("sends only the filled parts, no made-up country; all emptied = explicit clear", () => {
    expect(locationChange("", "Dubai", "")).toEqual({ stateOrEmirate: "Dubai" });
    expect(locationChange("ae", "Dubai", "Jebel Ali")).toEqual({ countryCode: "AE", stateOrEmirate: "Dubai", city: "Jebel Ali" });
    expect(locationChange(" ", "", "")).toEqual({ countryCode: "", stateOrEmirate: "", city: "" });
  });
});
