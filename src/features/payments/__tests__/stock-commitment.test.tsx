import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PaymentsPage from "../payments-page";
import { RequireAuth } from "@/lib/auth/guards";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch, type MockRoute } from "@/test/http";

afterEach(() => vi.unstubAllGlobals());

const OB = "0c0c0c0c-0000-4000-8000-000000000017";
const P = "/api/v1/admin/payments";
const routes = [{ element: <RequireAuth />, children: [{ path: "/payments", element: <PaymentsPage /> }] }, { path: "/login", element: <div>login</div> }];
const summary = { awaitingBankTransferCount: 0, clearedFundsCount: 1, clearedFundsAmount: 2850 };
const item = (over: object = {}) => ({
  obligationId: OB, orderId: "0a0a0a0a-0000-4000-8000-000000000017", orderNumber: "SO-10000017", buyerOrganizationId: null, paymentMethod: "BANK_TRANSFER", expectedAmount: 2850, confirmedReceivedAmount: 2850, allocatedAmount: 2850, outstandingAmount: 0, excessAmount: 0,
  currency: "AED", obligationStatus: "CLEARED", evidenceStatus: null, chequeStatus: null, reconciliationStatus: "MATCHED", paymentReference: "SOP-17", reservationDeadlineUtc: "2026-12-22T10:00:00Z", clearedAtUtc: "2026-12-19T13:30:00Z", createdAtUtc: "2026-12-19T11:41:00Z", ...over,
});
const link = (status: string, lastError: string | null = null) => ({ linkId: `l-${status}`, subOrderId: "s1", orderLineId: "ol1", listingId: "abcdef12-0000-4000-8000-000000000001", reservationId: "r1", quantity: 1, status, lastError, updatedAtUtc: "2026-12-19T13:31:00Z" });
const job = (status: string) => ({ sideEffectId: "se1", effectType: "COMMIT_INVENTORY", status, attemptCount: 3, lastError: status === "COMPLETED" ? null : "Catalog timeout", nextRetryAtUtc: null, leaseOwner: null, leaseExpiresAtUtc: null, createdAtUtc: "2026-12-19T13:30:00Z", updatedAtUtc: "2026-12-19T13:35:00Z" });
const detail = (over: object = {}, summaryOver: object = {}) => ({ summary: item(summaryOver), instructionSnapshotJson: "{}", rowVersion: "AAAA", evidence: [], receipts: [], cheque: null, auditTrail: [], allowedOperations: [], operationCapabilities: {}, ...over });

function setup(d: object, extra: MockRoute[] = []) {
  sessionStorage.setItem("stockout.admin.rt", "rt-1");
  const m = mockFetch([
    ...extra,
    ...sessionRoutes(["catalog:listings:view"]),
    { method: "GET", path: `${P}/summary`, respond: () => ({ body: summary }) },
    { method: "GET", path: P, respond: () => ({ body: { items: [(d as { summary: object }).summary], totalCount: 1, page: 1, pageSize: 20 } }) },
    { method: "GET", path: `${P}/unmatched-receipts`, respond: () => ({ body: [] }) },
    { method: "GET", path: `${P}/${OB}`, respond: () => ({ body: d }) },
  ]);
  renderWithApp(routes, `/payments?view=noncard&obligation=${OB}`);
  return m;
}

describe("stock lock panel (FE19-11)", () => {
  it("shows committed holds and a completed job with no repair button", async () => {
    setup(detail({ reservationLinks: [link("COMMITTED")], sideEffects: [job("COMPLETED")] }));
    const panel = await screen.findByTestId("stock-commitment");
    expect(within(panel).getByText("Committed")).toBeInTheDocument();
    expect(within(panel).getByText("Completed")).toBeInTheDocument();
    expect(within(panel).queryByTestId("stock-retry")).toBeNull();
    expect(within(panel).queryByTestId("stock-relink")).toBeNull();
  });

  it("hides the panel on servers that don't send stock data", async () => {
    setup(detail());
    await screen.findByText(/SO-10000017/);
    expect(screen.queryByTestId("stock-commitment")).toBeNull();
  });

  it("offers retry for a failed lock, sends the reason once and reloads", async () => {
    const bodies: unknown[] = [];
    setup(detail({ reservationLinks: [link("COMMIT_FAILED", "timeout")], sideEffects: [job("FAILED")] }), [
      { method: "POST", path: `${P}/${OB}/reconcile-inventory-commit`, respond: (r) => (bodies.push(r.body), { body: detail({ reservationLinks: [link("COMMITTED")], sideEffects: [job("COMPLETED")] }) }) },
    ]);
    await userEvent.click(await screen.findByTestId("stock-retry"));
    const dlg = await screen.findByRole("alertdialog");
    expect(within(dlg).getByText(/doesn't move or charge any money/)).toBeInTheDocument();
    await userEvent.type(within(dlg).getByLabelText(/Reason/), "Recover SO-10000017");
    await userEvent.click(within(dlg).getByRole("button", { name: "Retry stock lock" }));
    await waitFor(() => expect(bodies).toEqual([{ reason: "Recover SO-10000017" }]));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("shows a plain message on 409 RECONCILIATION_IN_PROGRESS and does not retry", async () => {
    let calls = 0;
    setup(detail({ reservationLinks: [link("HELD")], sideEffects: [job("FAILED_RECONCILIATION")] }), [
      { method: "POST", path: `${P}/${OB}/reconcile-inventory-commit`, respond: () => (calls++, { status: 409, body: { status: 409, code: "RECONCILIATION_IN_PROGRESS" } }) },
    ]);
    await userEvent.click(await screen.findByTestId("stock-retry"));
    const dlg = await screen.findByRole("alertdialog");
    await userEvent.click(within(dlg).getByRole("button", { name: "Retry stock lock" }));
    expect(await within(dlg).findByText(/already running/)).toBeInTheDocument();
    expect(calls).toBe(1);
  });

  it("shows the role message on 403", async () => {
    setup(detail({ reservationLinks: [link("HELD")], sideEffects: [] }), [
      { method: "POST", path: `${P}/${OB}/reconcile-inventory-commit`, respond: () => ({ status: 403, body: { status: 403, code: "FORBIDDEN" } }) },
    ]);
    await userEvent.click(await screen.findByTestId("stock-retry"));
    const dlg = await screen.findByRole("alertdialog");
    await userEvent.click(within(dlg).getByRole("button", { name: "Retry stock lock" }));
    expect(await within(dlg).findByText(/Only a Finance or Platform admin/)).toBeInTheDocument();
  });

  it("offers the link repair when a cleared payment has no holds, sending the order number", async () => {
    const bodies: unknown[] = [];
    setup(detail({ reservationLinks: [], sideEffects: [] }), [
      { method: "POST", path: `${P}/${OB}/reconcile-reservation-linkage`, respond: (r) => (bodies.push(r.body), { body: detail({ reservationLinks: [link("COMMITTED")], sideEffects: [job("COMPLETED")] }) }) },
    ]);
    await userEvent.click(await screen.findByTestId("stock-relink"));
    const dlg = await screen.findByRole("alertdialog");
    await userEvent.click(within(dlg).getByRole("button", { name: "Repair and lock" }));
    await waitFor(() => expect(bodies).toEqual([{ orderNumber: "SO-10000017", triggerInventoryCommit: true, reason: null }]));
  });

  it("offers no repair before the payment clears", async () => {
    setup(detail({ reservationLinks: [link("HELD")], sideEffects: [] }, { obligationStatus: "EVIDENCE_SUBMITTED", clearedAtUtc: null }));
    const panel = await screen.findByTestId("stock-commitment");
    expect(within(panel).getByText("Held")).toBeInTheDocument();
    expect(within(panel).queryByTestId("stock-retry")).toBeNull();
  });

  it("shows the stock release status and failure reason after a cancellation, with no repair buttons", async () => {
    const rel = { ...job("FAILED"), sideEffectId: "se2", effectType: "RELEASE_INVENTORY" };
    setup(detail({ inventoryReleaseStatus: "FAILED", inventoryReleaseFailureReason: "Catalog release timed out", reservationLinks: [link("RELEASE_FAILED")], sideEffects: [rel] }));
    const box = await screen.findByTestId("stock-release");
    expect(within(box).getByText("Failed")).toBeInTheDocument();
    expect(within(box).getByText("Catalog release timed out")).toBeInTheDocument();
    expect(within(box).getByText(/isn't complete/)).toBeInTheDocument();
    const panel = screen.getByTestId("stock-commitment");
    expect(within(panel).getByText("Stock release job")).toBeInTheDocument();
    expect(within(panel).queryByTestId("stock-retry")).toBeNull();
  });

  it("hides the release box when the server says it doesn't apply", async () => {
    setup(detail({ inventoryReleaseStatus: "NOT_APPLICABLE", reservationLinks: [link("COMMITTED")] }));
    await screen.findByTestId("stock-commitment");
    expect(screen.queryByTestId("stock-release")).toBeNull();
  });
});
