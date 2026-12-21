import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PaymentsPage from "../payments-page";
import { RequireAuth } from "@/lib/auth/guards";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch, type MockRoute } from "@/test/http";

afterEach(() => vi.unstubAllGlobals());

const OB = "0c0c0c0c-0000-4000-8000-000000000003";
const ORDER = "0a0a0a0a-0000-4000-8000-000000000001";
const P = "/api/v1/admin/payments";
const routes = [{ element: <RequireAuth />, children: [{ path: "/payments", element: <PaymentsPage /> }] }, { path: "/login", element: <div>login</div> }];
const summary = Object.fromEntries(
  ["awaitingBankTransferCount", "awaitingBankTransferAmount", "awaitingChequeCount", "awaitingChequeAmount", "evidenceSubmittedCount", "financeReviewPendingCount", "partialPaymentCount", "partialPaymentReceivedAmount", "clearedFundsCount", "clearedFundsAmount", "chequeDepositPendingCount", "chequeClearancePendingCount", "returnedChequesCount", "expiredUnpaidOrdersCount", "latePaymentsCount", "unmatchedReceiptsCount", "unmatchedReceiptsAmount", "excessPaymentsCount", "excessPaymentsAmount", "refundExecutionPendingCount", "reconciliationRequiredCount"].map((k) => [k, 0]),
);
const item = (over: object = {}) => ({
  obligationId: OB, orderId: ORDER, orderNumber: "ORD-3001", buyerOrganizationId: null, paymentMethod: "BANK_TRANSFER", expectedAmount: 500, confirmedReceivedAmount: 0, allocatedAmount: 0, outstandingAmount: 500, excessAmount: 0,
  currency: "AED", obligationStatus: "EVIDENCE_SUBMITTED", evidenceStatus: "SUBMITTED", chequeStatus: null, reconciliationStatus: null, paymentReference: "SOP-ABC123", reservationDeadlineUtc: "2026-12-09T10:00:00Z", clearedAtUtc: null, createdAtUtc: "2026-12-06T10:00:00Z", ...over,
});
const evidence = { evidenceId: "e1", obligationId: OB, orderId: ORDER, evidenceType: "BANK_TRANSFER_SLIP", documentAssetId: null, fileName: "slip.pdf", contentType: "application/pdf", claimedAmount: 500, currency: "AED", claimedReference: null, transferDateUtc: null, senderName: null, bankTransactionRef: null, chequeNumber: null, issuingBank: null, chequeDateUtc: null, remarks: null, verificationStatus: "SUBMITTED", rejectionReason: null, submittedAtUtc: "2026-12-06T11:00:00Z", verifiedAtUtc: null };
const cheque = (status: string) => ({ chequeId: "c1", chequeNumber: "000123", issuingBank: "ENBD", chequeDateUtc: "2026-12-05T00:00:00Z", faceAmount: 500, currency: "AED", beneficiaryLegalName: "StockOut FZ-LLC", status, receivedAtUtc: "2026-12-06T08:00:00Z", depositReference: null, depositedAtUtc: null, clearanceReference: null, clearedAtUtc: null, returnReason: null });
/** v1.2 §35: the server lists each allowed operation and its capability; the UI offers exactly those. */
const ready = { isEligible: true, isReady: true, isConfigured: true, isApproved: true, canExecute: true, executionStatus: "READY_FOR_EXECUTION", blockedReason: null };
const ops = (...names: string[]) => ({ allowedOperations: names, operationCapabilities: Object.fromEntries(names.map((n) => [n, ready])) });
const detail = (summaryOver: object = {}, over: object = {}) => ({ summary: item(summaryOver), instructionSnapshotJson: "{}", rowVersion: "AAAAAAAAB9E=", evidence: [evidence], receipts: [], cheque: null, auditTrail: [], executionStatus: "READY_FOR_EXECUTION", canExecuteOperation: true, ...ops("RECORD_BANK_RECEIPT", "ACKNOWLEDGE_EVIDENCE"), ...over });

function setup(extra: MockRoute[], d = detail(), unmatched: unknown[] = []) {
  sessionStorage.setItem("stockout.admin.rt", "rt-1");
  const m = mockFetch([
    ...extra,
    ...sessionRoutes(["catalog:listings:view"]),
    { method: "GET", path: `${P}/summary`, respond: () => ({ body: summary }) },
    { method: "GET", path: P, respond: () => ({ body: { items: [d.summary], totalCount: 1, page: 1, pageSize: 20 } }) },
    { method: "GET", path: `${P}/unmatched-receipts`, respond: () => ({ body: unmatched }) },
    { method: "GET", path: `${P}/${OB}`, respond: () => ({ body: d }) },
  ]);
  renderWithApp(routes, `/payments?view=noncard&obligation=${OB}`);
  return m;
}
const dialog = () => screen.findByRole("alertdialog");
const pick = (dlg: HTMLElement, index: number, value: string) => fireEvent.change(dlg.querySelectorAll("select")[index], { target: { value } });

describe("bank transfer and cheque Finance actions", () => {
  it("warns not to record a receipt when the payment's order is cancelled but the payment is still open", async () => {
    setup([{ method: "GET", path: `/api/v1/admin/orders/${ORDER}`, respond: () => ({ body: { order: { orderId: ORDER, status: "CANCELLED", subOrders: [{ status: "CANCELLED" }] } } }) }], detail({ obligationStatus: "AWAITING_TRANSFER" }));
    expect(await screen.findByText("Order cancelled: don't record a receipt")).toBeInTheDocument();
    expect(screen.getByText(/ORD-3001 is cancelled, but this payment is still awaiting transfer/)).toBeInTheDocument();
  });

  it("no cancelled-order warning for an order that is still going ahead", async () => {
    setup([{ method: "GET", path: `/api/v1/admin/orders/${ORDER}`, respond: () => ({ body: { order: { orderId: ORDER, status: "CONFIRMED", subOrders: [{ status: "CONFIRMED" }] } } }) }]);
    expect(await screen.findByRole("button", { name: /Record bank receipt/ })).toBeInTheDocument();
    expect(screen.queryByText("Order cancelled: don't record a receipt")).not.toBeInTheDocument();
  });

  it("evidence review sends the decision and reason", async () => {
    let body: unknown = null;
    setup([{ method: "POST", path: `${P}/${OB}/evidence/e1/verify`, respond: (r) => ((body = r.body), { body: { ...evidence, verificationStatus: "REJECTED" } }) }]);
    await userEvent.click(await screen.findByRole("button", { name: "Review" }));
    const dlg = await dialog();
    expect(within(dlg).getByText(/doesn't move money/)).toBeInTheDocument();
    pick(dlg, 0, "REJECTED");
    await userEvent.click(within(dlg).getByRole("button", { name: "Save decision" }));
    expect(await within(dlg).findByText("Add a reason for this decision.")).toBeInTheDocument();
    expect(body).toBeNull();
    await userEvent.type(within(dlg).getByLabelText(/Reason/), "Slip amount doesn't match");
    await userEvent.click(within(dlg).getByRole("button", { name: "Save decision" }));
    await waitFor(() => expect(body).toEqual({ decision: "REJECTED", reason: "Slip amount doesn't match" }));
  });

  it("a bank receipt restates amount and reference, and a retry reuses the same idempotency key", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    setup([{ method: "POST", path: `${P}/${OB}/bank-receipts`, respond: (r) => (bodies.push(r.body as Record<string, unknown>), bodies.length === 1 ? { status: 503, body: { status: 503, code: "SERVICE_UNAVAILABLE" } } : { body: detail() }) }]);
    await userEvent.click(await screen.findByRole("button", { name: "Record bank receipt" }));
    const dlg = await dialog();
    expect(within(dlg).getByText(/Records AED\s?500\.00 received on the bank statement against SOP-ABC123/)).toBeInTheDocument();
    await userEvent.type(within(dlg).getByLabelText(/Bank transaction reference/), "FT2612060001");
    await userEvent.type(within(dlg).getByLabelText(/Receiving account ID/), "ACC-STOCKOUT-1");
    await userEvent.type(within(dlg).getByLabelText(/^Bank\W*$/), "Emirates NBD");
    pick(dlg, 0, "e1");
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Matched on statement");
    await userEvent.click(within(dlg).getByRole("button", { name: "Record receipt" }));
    expect(await within(dlg).findByRole("alert")).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("button", { name: "Record receipt" }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[0]).toMatchObject({ externalTransactionRef: "FT2612060001", receivingAccountId: "ACC-STOCKOUT-1", providerOrBankName: "Emirates NBD", receivedAmount: 500, currency: "AED", verificationSource: "MANUAL_FINANCE", evidenceId: "e1", decisionReason: "Matched on statement", expectedRowVersion: "AAAAAAAAB9E=" });
    expect(String(bodies[0].valueDateUtc)).toMatch(/T00:00:00\+04:00$/);
    expect(bodies[0].idempotencyKey).toBeTruthy();
    expect(bodies[1].idempotencyKey).toBe(bodies[0].idempotencyKey);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("clicking Record receipt with empty fields names them next to the buttons and sends nothing", async () => {
    const bodies: unknown[] = [];
    setup([{ method: "POST", path: `${P}/${OB}/bank-receipts`, respond: (r) => (bodies.push(r.body), { body: detail() }) }]);
    await userEvent.click(await screen.findByRole("button", { name: "Record bank receipt" }));
    const dlg = await dialog();
    await userEvent.click(within(dlg).getByRole("button", { name: "Record receipt" }));
    expect(await within(dlg).findByText(/^Fill in: .*Bank transaction reference.*Reason\.$/)).toBeInTheDocument();
    expect(within(dlg).getByLabelText(/Bank transaction reference/)).toHaveFocus();
    expect(bodies).toHaveLength(0);
  });

  it("cheque steps follow the cheque status; nothing shows when the server says actions are off", async () => {
    setup([], detail({ paymentMethod: "CHEQUE", obligationStatus: "CHEQUE_RECEIVED", chequeStatus: "RECEIVED" }, { cheque: cheque("RECEIVED"), evidence: [], ...ops("MARK_CHEQUE_DEPOSITED", "MARK_CHEQUE_RETURNED") }));
    expect(await screen.findByRole("button", { name: "Record deposit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record return" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm clearance" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Record cheque received" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Record bank receipt" })).toBeNull();
  });

  it("fails closed: an operation is hidden when it's allowed but its capability isn't ready, or when the capability is missing", async () => {
    setup(
      [],
      detail(
        { paymentMethod: "CHEQUE", obligationStatus: "DEPOSITED", chequeStatus: "DEPOSITED" },
        {
          cheque: cheque("DEPOSITED"),
          evidence: [],
          allowedOperations: ["CONFIRM_CHEQUE_CLEARANCE", "MARK_CHEQUE_RETURNED"],
          operationCapabilities: { CONFIRM_CHEQUE_CLEARANCE: { ...ready, isReady: false, executionStatus: "EXECUTION_RESTRICTED", blockedReason: "Clearance needs the bank statement line first." } },
        },
      ),
    );
    expect(await screen.findByText(/Clearance needs the bank statement line first/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm clearance" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Record return" })).toBeNull();
  });

  it("when the server switches Finance verification off, a deposited cheque offers no clearance and says why", async () => {
    setup([], detail({ paymentMethod: "CHEQUE", obligationStatus: "DEPOSITED", chequeStatus: "DEPOSITED" }, { cheque: cheque("DEPOSITED"), evidence: [], executionStatus: "FEATURE_DISABLED", canExecuteOperation: false, executionBlockedReason: "Manual Finance verification is disabled pending operational approval.", allowedOperations: [], operationCapabilities: {} }));
    expect(await screen.findByText(/Finance verification is switched off on the server/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm clearance" })).toBeNull();
  });

  it("an unmatched receipt is allocated to a payment chosen by order number", async () => {
    let req: { path: string; body: unknown } | null = null;
    const receipt = { receiptId: "r1", obligationId: null, orderId: null, paymentMethod: "BANK_TRANSFER", providerOrBankName: "Emirates NBD", receivingAccountId: "ACC-1", externalTransactionRef: "FT999", receivedAmount: 500, allocatedAmount: 0, excessAmount: 0, currency: "AED", valueDateUtc: "2026-12-06T00:00:00Z", reconciliationStatus: "UNMATCHED", decisionReason: "x" };
    setup([{ method: "POST", path: `${P}/unmatched-receipts/r1/allocate`, respond: (r) => ((req = { path: r.url.pathname, body: r.body }), { body: detail() }) }], detail(), [receipt]);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(await screen.findByRole("button", { name: "Allocate" }));
    const dlg = await dialog();
    await waitFor(() => expect(dlg.querySelectorAll("select")[0].querySelectorAll("option").length).toBe(2));
    expect(dlg.querySelectorAll("select")[0].textContent).toMatch(/ORD-3001 · SOP-ABC123/);
    pick(dlg, 0, OB);
    expect(within(dlg).getByText(/Allocates AED\s?500\.00 \(bank ref FT999\) to ORD-3001, SOP-ABC123/)).toBeInTheDocument();
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Buyer used wrong reference");
    await userEvent.click(within(dlg).getByRole("button", { name: "Allocate" }));
    await waitFor(() => expect(req).not.toBeNull());
    expect(req!.body).toMatchObject({ obligationId: OB, decisionReason: "Buyer used wrong reference" });
    expect((req!.body as { idempotencyKey: string }).idempotencyKey).toBeTruthy();
  });

  it("the receiving account comes from the buyer's instructions, so it can't be mistyped", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const snap = JSON.stringify({ receivingAccountId: "ADCB-AED-1820001", bankName: "ADCB BANK" });
    setup([{ method: "POST", path: `${P}/${OB}/bank-receipts`, respond: (r) => (bodies.push(r.body as Record<string, unknown>), { body: detail() }) }], detail({}, { instructionSnapshotJson: snap }));
    await userEvent.click(await screen.findByRole("button", { name: "Record bank receipt" }));
    const dlg = await dialog();
    expect(within(dlg).getByLabelText(/Receiving account ID/)).toHaveTextContent("ADCB-AED-1820001");
    expect(within(dlg).getByLabelText(/^Bank\W*$/)).toHaveValue("ADCB BANK");
    await userEvent.type(within(dlg).getByLabelText(/Bank transaction reference/), "1213");
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "On statement");
    await userEvent.click(within(dlg).getByRole("button", { name: "Record receipt" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ receivingAccountId: "ADCB-AED-1820001", providerOrBankName: "ADCB BANK", externalTransactionRef: "1213" });
  });

  it("explains a receipt recorded against the wrong account instead of a raw server reason", async () => {
    const wrong = { receiptId: "r1", obligationId: OB, orderId: ORDER, paymentMethod: "BANK_TRANSFER", providerOrBankName: "ADCB", receivingAccountId: "1212", externalTransactionRef: "1213", receivedAmount: 500, allocatedAmount: 0, excessAmount: 0, currency: "AED", valueDateUtc: "2026-12-09T00:00:00+04:00", reconciliationStatus: "INCORRECT_ACCOUNT", decisionReason: "x" };
    setup([], detail({ obligationStatus: "RECONCILIATION_REQUIRED", reconciliationStatus: "INCORRECT_ACCOUNT" }, { instructionSnapshotJson: JSON.stringify({ receivingAccountId: "ADCB-AED-1820001" }), receipts: [wrong], ...ops("ALLOCATE_UNMATCHED_RECEIPT") }));
    expect(await screen.findByText(/this one can.t be voided here/)).toBeInTheDocument();
    expect(await screen.findByText("Receipt recorded against the wrong account")).toBeInTheDocument();
    expect(screen.getByText(/receiving account .1212., but this order's money goes to ADCB-AED-1820001/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record bank receipt" })).toBeNull();
  });

  it("E4: voids a voidable receipt with a reason and idempotency key, only when VOID_RECEIPT is allowed", async () => {
    const wrong = { receiptId: "r1", obligationId: OB, orderId: ORDER, paymentMethod: "BANK_TRANSFER", providerOrBankName: "ADCB", receivingAccountId: "1212", externalTransactionRef: "1213", receivedAmount: 500, allocatedAmount: 0, excessAmount: 0, currency: "AED", valueDateUtc: "2026-12-09T00:00:00+04:00", reconciliationStatus: "INCORRECT_ACCOUNT", decisionReason: "x", canVoid: true, isVoided: false };
    const bodies: unknown[] = [];
    setup(
      [{ method: "POST", path: "/api/v1/admin/payments/non-card/receipts/r1/void", respond: ({ body }) => (bodies.push(body), { body: { receiptId: "r1", obligationId: OB, voided: true, isIdempotentReplay: false, outcome: "VOIDED", obligation: null } }) }],
      detail({ obligationStatus: "RECONCILIATION_REQUIRED", reconciliationStatus: "INCORRECT_ACCOUNT" }, { receipts: [wrong], ...ops("VOID_RECEIPT") }),
    );
    expect(await screen.findByText(/Void the wrong receipt below/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Void" }));
    const dlg = await screen.findByRole("alertdialog");
    await userEvent.type(within(dlg).getByLabelText(/^Reason/), "Wrong receiving account");
    await userEvent.click(within(dlg).getByRole("button", { name: "Void receipt" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ reason: "Wrong receiving account" });
    expect((bodies[0] as { idempotencyKey: string }).idempotencyKey).toBeTruthy();
  });

  it("E4: no Void button when the receipt can't be voided", async () => {
    const r = { receiptId: "r1", obligationId: OB, orderId: ORDER, paymentMethod: "BANK_TRANSFER", providerOrBankName: "ADCB", receivingAccountId: "ADCB-AED-1820001", externalTransactionRef: "1213", receivedAmount: 500, allocatedAmount: 500, excessAmount: 0, currency: "AED", valueDateUtc: "2026-12-09T00:00:00+04:00", reconciliationStatus: "MATCHED", decisionReason: "x", canVoid: false };
    setup([], detail({}, { receipts: [r], ...ops("VOID_RECEIPT", "ACKNOWLEDGE_EVIDENCE") }));
    expect(await screen.findByText("1213")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Void" })).toBeNull();
  });
});
