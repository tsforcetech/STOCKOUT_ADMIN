import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import EmailDeliveriesPage from "../email-deliveries-page";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const BASE = "/api/v1/identity/admin/email-deliveries";
const row = (over: Record<string, unknown>) => ({
  deliveryId: "11111111-1111-1111-1111-111111111111",
  templateCode: "AUTH_PASSWORD_RESET",
  purpose: "PasswordReset",
  status: "SMTP_ACCEPTED",
  isSmtpAcceptedOnly: true,
  attemptCount: 1,
  maxAttempts: 3,
  lastAttemptAtUtc: "2026-12-23T05:00:00Z",
  nextEligibleRetryAtUtc: null,
  sanitizedErrorCode: null,
  correlationId: "corr-1",
  maskedRecipient: "h***@g***.com",
  expiresAtUtc: "2026-12-23T05:15:00Z",
  createdAtUtc: "2026-12-23T05:00:00Z",
  updatedAtUtc: "2026-12-23T05:00:01Z",
  ...over,
});
const FAILED = row({ deliveryId: "22222222-2222-2222-2222-222222222222", status: "FAILED_PERMANENT", attemptCount: 3, sanitizedErrorCode: "SMTP_AUTH_FAILED", correlationId: "corr-2" });
const routes = [{ path: "/email-deliveries", element: <EmailDeliveriesPage /> }];

describe("email delivery log", () => {
  it("lists the server's deliveries with masked recipients; retry only on failed rows, with the optional note", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["notification-templates.view", "identity.email-deliveries.retry"]),
      { method: "GET", path: BASE, respond: () => ({ body: { items: [row({}), FAILED], page: 1, pageSize: 20, totalCount: 2 } }) },
      { method: "POST", path: `${BASE}/${FAILED.deliveryId}/retry`, respond: () => ({ body: { deliveryId: FAILED.deliveryId, status: "RETRY", message: "Eligible delivery queued for immediate retry." } }) },
    ]);
    renderWithApp(routes, "/email-deliveries");
    const table = await screen.findByRole("table");
    expect(within(table).getAllByText("h***@g***.com")).toHaveLength(2);
    expect(within(table).getByText("Sent")).toBeInTheDocument();
    expect(within(table).getByText("Failed")).toBeInTheDocument();
    expect(within(table).getByText("SMTP_AUTH_FAILED")).toBeInTheDocument();
    const buttons = within(table).getAllByRole("button", { name: /Send again/ });
    expect(buttons).toHaveLength(1);
    await userEvent.click(buttons[0]);
    const dlg = await screen.findByRole("alertdialog");
    await userEvent.type(within(dlg).getByLabelText(/Note/), "customer called");
    await userEvent.click(within(dlg).getByRole("button", { name: "Send again" }));
    expect(await screen.findByText("Eligible delivery queued for immediate retry.")).toBeInTheDocument();
    const post = calls.find((c) => c.method === "POST" && c.url.pathname.endsWith("/retry"))!;
    expect(post.body).toEqual({ reason: "customer called" });
  });

  it("without retry permission there is no Send again; filters go to the server", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const asked: string[] = [];
    mockFetch([
      ...sessionRoutes(["notification-templates.view"]),
      { method: "GET", path: BASE, respond: (r) => (asked.push(r.url.searchParams.get("status") ?? ""), { body: { items: [FAILED], page: 1, pageSize: 20, totalCount: 1 } }) },
    ]);
    renderWithApp(routes, "/email-deliveries");
    const table = await screen.findByRole("table");
    await within(table).findByText("Failed");
    expect(within(table).queryByRole("button", { name: /Send again/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("combobox", { name: "Status" }));
    await userEvent.click(await screen.findByRole("option", { name: "Failed" }));
    await vi.waitFor(() => expect(asked).toContain("FAILED_PERMANENT"));
  });

  it("says so plainly when the backend hasn't published the log yet (404)", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([...sessionRoutes(["notification-templates.view"]), { method: "GET", path: BASE, respond: () => ({ status: 404, body: {} }) }]);
    renderWithApp(routes, "/email-deliveries");
    expect(await screen.findByTestId("email-log-unavailable")).toBeInTheDocument();
  });
});
