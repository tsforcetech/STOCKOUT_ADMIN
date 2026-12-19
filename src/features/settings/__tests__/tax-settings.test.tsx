import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SettingsPage from "../settings-page";
import { RequireAuth } from "@/lib/auth/guards";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";
import { setVatEnabled } from "@/lib/tax";

afterEach(() => {
  vi.unstubAllGlobals();
  setVatEnabled(false);
});

const routes = [{ element: <RequireAuth />, children: [{ path: "/settings", element: <SettingsPage /> }] }, { path: "/login", element: <div>login</div> }];
const tax = (over: Record<string, unknown> = {}) => ({
  success: true,
  data: { vatEnabled: false, effectiveVatEnabled: false, vatRatePercent: 5, stockoutTrn: "", vatEffectiveFromUtc: null, version: 3, updatedAtUtc: "2026-12-19T06:00:00Z", ...over },
});

describe("Tax settings (FE18-07)", () => {
  it("shows VAT off with 0% applied, and saves with expectedVersion after confirmation", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["settings.view", "settings.update"]),
      { method: "GET", path: "/api/v1/platform/settings", respond: () => ({ body: { success: true, data: [] } }) },
      { method: "GET", path: "/api/v1/platform/tax-settings/admin", respond: () => ({ body: tax() }) },
      { method: "PUT", path: "/api/v1/platform/tax-settings", respond: ({ body }) => ({ body: tax({ ...(body as object), version: 4 }) }) },
    ]);
    renderWithApp(routes, "/settings");
    const card = await screen.findByTestId("tax-settings-card");
    expect(await within(card).findByText("Off")).toBeInTheDocument();
    expect(within(card).getByText(/0% applied while VAT is off/)).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: /Edit/ }));
    const rate = await screen.findByLabelText("VAT rate (%)");
    await userEvent.clear(rate);
    await userEvent.type(rate, "5");
    await userEvent.click(screen.getByRole("button", { name: "Review and save" }));
    expect(await screen.findByText(/will not charge VAT/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Tax settings saved.");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toMatchObject({ vatEnabled: false, vatRatePercent: 5, expectedVersion: 3 });
  });

  it("requires a start date to turn VAT on, and reloads on a version conflict", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["settings.view", "settings.update"]),
      { method: "GET", path: "/api/v1/platform/settings", respond: () => ({ body: { success: true, data: [] } }) },
      { method: "GET", path: "/api/v1/platform/tax-settings/admin", respond: () => ({ body: tax() }) },
      { method: "PUT", path: "/api/v1/platform/tax-settings", respond: () => ({ status: 409, body: { error: "VERSION_CONFLICT", message: "Version conflict." } }) },
    ]);
    renderWithApp(routes, "/settings");
    const card = await screen.findByTestId("tax-settings-card");
    await userEvent.click(await within(card).findByRole("button", { name: /Edit/ }));
    await userEvent.click(await screen.findByRole("switch", { name: "Charge VAT on new orders" }));
    expect(screen.getByRole("button", { name: "Review and save" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/VAT starts/), "2027-01-01T00:00");
    await userEvent.click(screen.getByRole("button", { name: "Review and save" }));
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(calls.filter((c) => c.url.pathname === "/api/v1/platform/tax-settings/admin").length).toBeGreaterThan(1));
  });

  it("hides the card without settings.view", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([...sessionRoutes(["feature-flags.view"]), { method: "GET", path: "/api/v1/platform/feature-flags", respond: () => ({ body: { success: true, data: [] } }) }]);
    renderWithApp(routes, "/settings");
    await screen.findByText("Settings");
    expect(screen.queryByTestId("tax-settings-card")).not.toBeInTheDocument();
  });
});
