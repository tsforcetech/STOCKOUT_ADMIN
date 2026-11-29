import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";
import { approvalState, previewSrcDoc } from "../template-governance";
import NotificationTemplatesPage from "../templates-page";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const BASE = "/api/v1/admin/notification-templates";
const T = "BUYER_ORDER_PLACED";
const ACTIVE = "11111111-1111-4111-8111-111111111111";
const DRAFT = "22222222-2222-4222-8222-222222222222";

const summary = {
  templateId: "t1", templateCode: T, channel: "EMAIL", purpose: "TRANSACTIONAL", activeVersionId: ACTIVE, activeVersionNumber: 1,
  draftVersionId: DRAFT, draftVersionNumber: 2, latestVersionNumber: 2, latestStatus: "DRAFT", hasDraft: true,
  createdAtUtc: "2026-11-28T10:00:00Z", createdByUserId: null, updatedAtUtc: "2026-11-28T11:00:00Z", updatedByUserId: null,
  securityClassification: "ORDINARY", producerReadiness: null, activationReady: false, aggregateRevision: 3, readinessEvaluationScope: "TEMPLATE_INTEGRATION_ONLY", activationBlockerCode: null,
};
const version = (id: string, n: number, status: string, extra: Record<string, unknown> = {}) => ({
  versionId: id, templateId: "t1", versionNumber: n, concurrencyVersion: 4, status, subject: `Order {{OrderNumber}} v${n}`, title: null, bodyText: "Hi", bodyHtml: "<p>Hi</p>", sourceFingerprint: null,
  parameters: [{ parameterId: "p1", versionId: id, name: "OrderNumber", dataType: "STRING", isRequired: true, description: null, displayOrder: 0, sensitivity: "ORDINARY", allowedContexts: null }],
  createdAtUtc: "2026-11-28T10:00:00Z", createdByUserId: null, updatedAtUtc: null, updatedByUserId: null, activatedAtUtc: null, activatedByUserId: null, retiredAtUtc: null, retiredByUserId: null,
  approvedAtUtc: null, approvedByUserId: null, approvedRevision: null, approvedFingerprint: null, revokedAtUtc: null, revokedByUserId: null, revocationReason: null, ...extra,
});
const validation = { isValidForSave: true, isPreviewReady: true, isActivationReady: false, securityClassification: "ORDINARY", issues: [], templateIntegrationStatus: null, missingProducerParameters: [], typeMismatchParameters: [], unsupportedFragments: [], operationalActivationEnabled: false, artifactStatus: null, isTechnicallyActivationReady: true, readinessEvaluationScope: "EXACT_DRAFT_VERSION", activationBlockerCode: null };

const PERMS = ["notification-templates.view", "notification-templates.create", "notification-templates.approve", "notification-templates.revoke"];

function routes(onCall?: (path: string, body: unknown) => void) {
  return [
    ...sessionRoutes(PERMS),
    { method: "GET", path: BASE, respond: () => ({ body: { success: true, data: { items: [summary], page: 1, pageSize: 20, totalCount: 1 } } }) },
    { method: "GET", path: `${BASE}/${T}/EMAIL/versions`, respond: () => ({ body: { success: true, data: [version(DRAFT, 2, "DRAFT"), version(ACTIVE, 1, "ACTIVE")] } }) },
    {
      method: "POST",
      path: `${BASE}/${T}/EMAIL/preview`,
      respond: () => ({
        body: { success: true, data: { templateCode: T, channel: "EMAIL", versionId: DRAFT, renderedSubject: "Order SO-000000 v2", renderedBodyText: "Hi", renderedBodyHtml: "<html><head></head><body><p id=\"rendered\">Rendered body</p></body></html>", sandboxIsolationRequired: true, recommendedIframeSandbox: "", recommendedCsp: "default-src 'none'; img-src https: data:; style-src 'unsafe-inline';", usedSyntheticValuesOnly: true, validation, warnings: [] } },
      }),
    },
    { method: "POST", path: `${BASE}/${T}/EMAIL/versions/${DRAFT}/approve`, respond: (req: { body?: unknown }) => (onCall?.("approve", req.body), { body: { success: true, data: { versionId: DRAFT, concurrencyVersion: 4, approved: true } } }) },
    { method: "POST", path: `${BASE}/${T}/EMAIL/versions/${DRAFT}/revoke`, respond: (req: { body?: unknown }) => (onCall?.("revoke", req.body), { body: { success: true, data: { versionId: DRAFT, concurrencyVersion: 5, status: "REVOKED" } } }) },
  ];
}

describe("template governance helpers", () => {
  it("adds the CSP inside <head> and treats approval as bound to the exact revision", () => {
    const doc = previewSrcDoc("<html><head><title>x</title></head><body>b</body></html>", "default-src 'none';");
    expect(doc).toMatch(/<head><meta http-equiv="Content-Security-Policy" content="default-src 'none';">/);
    expect(previewSrcDoc("<p>x</p>", null)).toMatch(/^<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline';">/);
    expect(approvalState({ approvedAtUtc: null, approvedRevision: null, concurrencyVersion: 3 })).toBe("none");
    expect(approvalState({ approvedAtUtc: "2026-11-28T10:00:00Z", approvedRevision: 3, concurrencyVersion: 3 })).toBe("approved");
    expect(approvalState({ approvedAtUtc: "2026-11-28T10:00:00Z", approvedRevision: 2, concurrencyVersion: 3 })).toBe("stale");
  });
});

describe("notification template detail (EMAIL-08)", () => {
  it("previews in a sandboxed iframe only, then approves the draft with its concurrency version", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const seen: Array<[string, unknown]> = [];
    mockFetch(routes((p, b) => seen.push([p, b])));
    renderWithApp([{ path: "/notifications", element: <NotificationTemplatesPage /> }], "/notifications");
    await userEvent.click(await screen.findByText(T));
    const dialog = await screen.findByRole("dialog");

    await userEvent.click(await within(dialog).findByRole("tab", { name: "Preview" }));
    const frame = await within(dialog).findByTitle(/Email preview/);
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).toContain("Rendered body");
    expect(frame.getAttribute("srcdoc")).toContain("Content-Security-Policy");
    expect(document.getElementById("rendered")).toBeNull();
    expect(within(dialog).getByText("Order SO-000000 v2")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: /Approve/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(() => expect(seen.find(([p]) => p === "approve")?.[1]).toEqual({ expectedVersion: 4 }));
  });

  it("needs a reason before revoking", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const seen: Array<[string, unknown]> = [];
    mockFetch(routes((p, b) => seen.push([p, b])));
    renderWithApp([{ path: "/notifications", element: <NotificationTemplatesPage /> }], "/notifications");
    await userEvent.click(await screen.findByText(T));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(await within(dialog).findByRole("button", { name: /Revoke/ }));
    const alert = await screen.findByRole("alertdialog");
    await userEvent.click(within(alert).getByRole("button", { name: "Revoke" }));
    expect(seen.some(([p]) => p === "revoke")).toBe(false);
    await userEvent.type(within(alert).getByLabelText(/Reason/), "Wrong wording");
    await userEvent.click(within(alert).getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(seen.find(([p]) => p === "revoke")?.[1]).toEqual({ expectedVersion: 4, reason: "Wrong wording" }));
  });
});
