import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";
import { approvalRequired } from "../template-rules";
import { importActionLabel, importFileEnvironment, parseImportFile } from "../template-tools";
import NotificationTemplatesPage from "../templates-page";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const BASE = "/api/v1/admin/notification-templates";
const T = "BUYER_ORDER_PLACED";
const ACTIVE = "11111111-1111-4111-8111-111111111111";
const DRAFT = "22222222-2222-4222-8222-222222222222";
const summary = (extra: Record<string, unknown> = {}) => ({
  templateId: "t1", templateCode: T, channel: "EMAIL", purpose: "TRANSACTIONAL", activeVersionId: ACTIVE, activeVersionNumber: 1,
  draftVersionId: DRAFT, draftVersionNumber: 2, latestVersionNumber: 2, latestStatus: "DRAFT", hasDraft: true,
  createdAtUtc: "2026-11-28T10:00:00Z", createdByUserId: null, updatedAtUtc: null, updatedByUserId: null,
  securityClassification: "ORDINARY", producerReadiness: "CANONICAL_WORKER_TESTED", activationReady: false, aggregateRevision: 3, readinessEvaluationScope: "TEMPLATE_INTEGRATION_ONLY", activationBlockerCode: null,
  templateReady: true, contractReady: true, businessTriggerConnected: false, enabled: true, ...extra,
});
const version = (id: string, n: number, status: string) => ({
  versionId: id, templateId: "t1", versionNumber: n, concurrencyVersion: 2, status, subject: "Order {{OrderNumber}}", title: null, bodyText: "Hi", bodyHtml: "<p>Hi</p>", sourceFingerprint: null,
  parameters: [{ parameterId: "p1", versionId: id, name: "OrderNumber", dataType: "STRING", isRequired: true, description: null, displayOrder: 0, sensitivity: "ORDINARY", allowedContexts: null }],
  createdAtUtc: "2026-11-28T10:00:00Z", createdByUserId: null, updatedAtUtc: null, updatedByUserId: null, activatedAtUtc: null, activatedByUserId: null, retiredAtUtc: null, retiredByUserId: null,
  approvedAtUtc: null, approvedByUserId: null, approvedRevision: null, approvedFingerprint: null, revokedAtUtc: null, revokedByUserId: null, revocationReason: null,
});
const PERMS = ["notification-templates.view", "notification-templates.approve", "notification-templates.test-email", "notification-templates.import"];

function routes(detailExtra: Record<string, unknown>) {
  return [
    ...sessionRoutes(PERMS),
    { method: "GET", path: BASE, respond: () => ({ body: { success: true, data: { items: [summary()], page: 1, pageSize: 20, totalCount: 1 } } }) },
    { method: "GET", path: `${BASE}/${T}/EMAIL`, respond: () => ({ body: { success: true, data: summary({ readinessEvaluationScope: "EXACT_DRAFT_VERSION", ...detailExtra }) } }) },
    { method: "GET", path: `${BASE}/${T}/EMAIL/versions`, respond: () => ({ body: { success: true, data: [version(DRAFT, 2, "DRAFT"), version(ACTIVE, 1, "ACTIVE")] } }) },
    {
      method: "GET",
      path: `${BASE}/${T}/EMAIL/deliveries`,
      respond: () => ({
        body: { success: true, data: { items: [{ deliveryId: "d1", sourceEventId: "e1aa0000-0000-4000-8000-000000000000", templateCode: T, channel: "EMAIL", templateVersion: 1, recipientEmail: "buyer@example.com", status: "RETRY", deliveryStatus: "RETRY_PENDING", attemptCount: 2, maxAttempts: 5, lastErrorCode: "SMTP_TIMEOUT", nextAttemptAtUtc: "2026-11-30T10:00:00Z", sentAtUtc: null, createdAtUtc: "2026-11-30T09:00:00Z", updatedAtUtc: "2026-11-30T09:05:00Z" }], page: 1, pageSize: 20, totalCount: 1 } },
      }),
    },
    { method: "POST", path: `${BASE}/${T}/EMAIL/test-email`, respond: () => ({ status: 403, body: { error: "TEST_EMAIL_RECIPIENT_NOT_ALLOWLISTED", message: "" } }) },
  ];
}

describe("email management handoff v1.0 rules", () => {
  it("only forces approval for protected / financial templates or when the server isn't ready", () => {
    expect(approvalRequired("AUTH_PASSWORD_RESET", true)).toBe(true);
    expect(approvalRequired("SELLER_PAYOUT_SENT", true)).toBe(true);
    expect(approvalRequired("BUYER_ORDER_PLACED", true)).toBe(false);
    expect(approvalRequired("BUYER_ORDER_PLACED", false)).toBe(true);
    expect(approvalRequired("BUYER_ORDER_PLACED", undefined)).toBe(true);
  });

  it("reads the backend drafts script output and names import actions", () => {
    const c = parseImportFile(JSON.stringify({ readyDrafts: [{ templateCode: T, purpose: "TRANSACTIONAL", subject: "s", bodyText: "t", bodyHtml: "<p>h</p>", parameters: [], sourceFingerprint: "ab" }] }));
    expect(c).toEqual([{ templateCode: T, channel: "EMAIL", purpose: "TRANSACTIONAL", subject: "s", bodyText: "t", bodyHtml: "<p>h</p>", parameters: [], expectedFingerprint: "ab" }]);
    expect(() => parseImportFile("[]")).toThrow(/No templates/);
    expect(importActionLabel(4)).toMatch(/conflict requires review/i);
    const payload = JSON.stringify({ dryRun: true, confirmExecution: false, targetEnvironment: "Production", candidates: [{ templateCode: T, channel: "EMAIL", purpose: "TRANSACTIONAL", subject: "s", bodyText: "t", bodyHtml: "h", parameters: [], expectedFingerprint: "f" }] });
    expect(parseImportFile(payload)).toHaveLength(1);
    expect(importFileEnvironment(payload)).toBe("Production");
    expect(importFileEnvironment("[]")).toBe("");
  });
});

describe("template detail (handoff v1.0)", () => {
  it("shows the four readiness signals, skips approval when the server says ready, and lists deliveries without a retry action", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch(routes({ activationReady: true }));
    renderWithApp([{ path: "/notifications", element: <NotificationTemplatesPage /> }], "/notifications");
    await userEvent.click(await screen.findByText(T));
    const dialog = await screen.findByRole("dialog");
    const strip = (await within(dialog).findAllByRole("list", { name: "Readiness" }))[0];
    expect(within(strip).getByText(/Trigger/)).toHaveTextContent(/not ready/);
    expect(within(strip).getByText(/Data contract/)).toHaveTextContent(/ready/);
    await waitFor(() => expect(within(dialog).queryByRole("button", { name: /Approve/ })).toBeNull());

    await userEvent.click(within(dialog).getByRole("tab", { name: "Deliveries" }));
    expect(await within(dialog).findByText("buyer@example.com")).toBeInTheDocument();
    expect(within(dialog).getByText("SMTP_TIMEOUT")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /retry/i })).toBeNull();
  });

  it("test email needs a valid address and confirmation, and explains an allowlist refusal", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch(routes({ activationReady: false }));
    renderWithApp([{ path: "/notifications", element: <NotificationTemplatesPage /> }], "/notifications");
    await userEvent.click(await screen.findByText(T));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(await within(dialog).findByRole("button", { name: /Send test email/ }));
    const testDialog = (await screen.findAllByRole("dialog")).at(-1)!;
    const send = within(testDialog).getByRole("button", { name: "Send test email" });
    await userEvent.type(within(testDialog).getByLabelText("Send to"), "qa@example.com");
    expect(send).toBeDisabled();
    await userEvent.click(within(testDialog).getByRole("checkbox"));
    await userEvent.click(send);
    expect(await within(testDialog).findByText(/isn't on the server's test allowlist/)).toBeInTheDocument();
  });
});

describe("legacy sensitivity (backend EM-02)", () => {
  it("sends ORDINARY parameters without a sensitivity so the server applies its default", async () => {
    const { TemplateFormDialog } = await import("../template-form-dialog");
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["notification-templates.view", "notification-templates.update"]),
      { method: "PUT", path: `${BASE}/${T}/EMAIL/versions/${DRAFT}`, respond: () => ({ body: { success: true, data: { versionId: DRAFT, concurrencyVersion: 3 } } }) },
    ]);
    const v = version(DRAFT, 2, "DRAFT") as unknown as { parameters: Array<Record<string, unknown>>; bodyText: string };
    v.parameters.push({ parameterId: "p2", versionId: DRAFT, name: "ResetUrl", dataType: "URL", isRequired: true, description: null, displayOrder: 1, sensitivity: "AUTH_SECRET_URL", allowedContexts: "HREF" });
    v.bodyText = "Hi {{OrderNumber}} {{ResetUrl}}";
    renderWithApp([{ path: "/", element: <TemplateFormDialog target={{ mode: "edit", templateCode: T, channel: "EMAIL", purpose: "TRANSACTIONAL", version: v as never }} onOpenChange={() => {}} /> }], "/");
    await userEvent.click(await screen.findByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const body = calls.find((c) => c.method === "PUT")!.body as { parameters: Array<Record<string, unknown>> };
    expect(body.parameters[0]).not.toHaveProperty("sensitivity");
    expect(body.parameters[1]).toMatchObject({ name: "ResetUrl", sensitivity: "AUTH_SECRET_URL", allowedContexts: ["HREF"] });
  });
});
