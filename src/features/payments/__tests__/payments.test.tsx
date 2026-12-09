import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PaymentsPage from "../payments-page";
import { RequireAuth } from "@/lib/auth/guards";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";

afterEach(() => vi.unstubAllGlobals());

const ORDER = "0a0a0a0a-0000-4000-8000-000000000001";
const SUB = "0b0b0b0b-0000-4000-8000-000000000002";
const BASE = "/api/v1/admin/financial";
const ORDERS = "/api/v1/admin/orders";
const PAYS = "/api/v1/admin/payment-authorizations";
const listRow = {
  orderId: ORDER, orderNumber: "ORD-2001", buyerUserId: "u1", buyerOrganizationId: null, buyerDisplayName: "Acme Buyer", buyerEmail: null, buyerAccountType: "BUSINESS",
  sellers: [{ subOrderId: SUB, subOrderNumber: "SO-2001-A", sellerOrganizationId: "s", sellerLegalName: "XYZ LLC", sellerTradingName: "XYZ", subOrderTotal: 1050, status: "CONFIRMED", fulfillmentStatus: "NOT_STARTED", fulfillmentMethod: null, confirmationDeadlineUtc: null }],
  totalPayableAmount: 1155, currency: "AED", orderStatus: "CONFIRMED", paymentStatus: "AUTHORIZED", paymentReference: null, paymentPreAuthAttemptId: null, preAuthInternalStatus: null, preAuthRecoveryStatus: null,
  authorizedAmount: 1155, capturedAmount: 0, isPaymentCaptured: false, requiresPaymentReconciliation: false, createdAtUtc: "2026-11-18T06:00:00Z", earliestConfirmationDeadlineUtc: null,
};
const attempt = (id: string, extra: object) => ({ attemptId: id, orderId: ORDER, orderNumber: "ORD-2001", buyerUserId: "u1", authorizedAmount: 100, capturableAmount: 100, currency: "AED", internalStatus: "AUTHORIZED", recoveryStatus: "NONE", isProviderVerified: true, createdAtUtc: "2026-11-18T06:00:00Z", capturedAmount: 0, ...extra });
const listRoutes = [
  { method: "GET", path: ORDERS, respond: () => ({ body: { items: [listRow], totalCount: 1, page: 1, pageSize: 20 } }) },
  { method: "GET", path: PAYS, respond: () => ({ body: { items: [attempt("a1", {}), attempt("a2", { capturedAmount: 50 }), attempt("a3", { orderId: null, isCapturedWithoutOrder: true, recoveryStatus: "MANUAL_RECONCILIATION_REQUIRED" })], totalCount: 3, page: 1, pageSize: 100 } }) },
];
const routes = [{ element: <RequireAuth />, children: [{ path: "/payments", element: <PaymentsPage /> }] }, { path: "/login", element: <div>login</div> }];
const commission = {
  orderId: ORDER, orderNumber: "ORD-2001", currency: "AED", aggregateMaterialAmount: 1000, aggregateMaterialVat: 50, aggregateDeliveryAmount: 100, aggregateDeliveryVat: 5, totalBuyerPayable: 1155,
  totalPlatformServiceCharge: 50, totalCommissionVat: 2.5, totalPlatformRetainedRevenue: 52.5, totalSellerPayoutAllocation: 997.5, roundingResidual: 0,
  subOrders: [{ subOrderId: SUB, sellerOrganizationId: "s", subOrderNumber: "SO-2001-A", materialSubtotal: 1000, applicableMaterialVat: 50, subOrderTotal: 1050, sellerFundedDiscount: 0, netMaterialValueBase: 1000, platformServiceCharge: 50, commissionVatAmount: 2.5, totalPlatformDeduction: 52.5, netSellerPayoutAllocation: 997.5 }],
};

describe("Payments & Payouts finance checks", () => {
  it("looks up an order: commission, capture readiness and a refund evaluation (nothing executed)", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      ...listRoutes,
      { method: "GET", path: `${BASE}/orders/${ORDER}/commission-breakdown`, respond: () => ({ body: commission }) },
      { method: "GET", path: `${BASE}/orders/${ORDER}/capture-readiness`, respond: () => ({ body: { orderId: ORDER, orderNumber: "ORD-2001", currentPaymentStatus: "AUTHORIZED", canCapture: false, requiresReconciliation: false, code: "SELLER_CONFIRMATION_PENDING", description: "Waiting for seller confirmation.", isProviderExecutionGated: false, executionStatus: "EXECUTION_RESTRICTED", canExecuteOperation: false, executionBlockedReason: "Capture not approved", evaluatedAtUtc: "2026-11-18T06:00:00Z" } }) },
      { method: "POST", path: `${BASE}/orders/${ORDER}/evaluate-refund`, respond: () => ({ body: { orderId: ORDER, orderNumber: "ORD-2001", canRefund: true, isPreCaptureCancellation: true, code: "PRE_CAPTURE_VOID", description: "Void the authorization.", eligibleRefundAmount: 200, commissionReversalAmount: 10, commissionVatReversalAmount: 0.5, isProviderExecutionGated: true, evaluatedAtUtc: "2026-11-18T06:00:00Z" } }) },
    ]);
    renderWithApp(routes, "/payments");
    expect(await screen.findByText("Need attention")).toBeInTheDocument();
    await userEvent.click(await screen.findByText("ORD-2001"));
    expect(await screen.findByText("Commission breakdown · ORD-2001")).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Sub-order commission" })).getByText("SO-2001-A")).toBeInTheDocument();
    expect(await screen.findByText("Not ready to capture")).toBeInTheDocument();
    expect(screen.getByText("Restricted (not approved)")).toBeInTheDocument();
    expect(screen.queryByText(/Live execution/)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Payout check for SO-2001-A" }));
    await waitFor(() => expect(calls.some((c) => c.url.pathname.endsWith(`/suborders/${SUB}/settlement-eligibility`))).toBe(true));
    await userEvent.type(screen.getByLabelText(/Amount \(AED\)/), "200");
    await userEvent.type(screen.getByLabelText("Reason"), "Damaged on arrival");
    await userEvent.click(screen.getByRole("button", { name: "Evaluate" }));
    expect(await screen.findByText(/Refund possible/)).toBeInTheDocument();
    expect(screen.getByText("Pre-capture cancellation (void)")).toBeInTheDocument();
    expect(screen.getByText("Status unavailable")).toBeInTheDocument();
    const post = calls.find((c) => c.method === "POST" && c.url.pathname.endsWith("/evaluate-refund"))!;
    expect(post.body).toEqual({ orderId: ORDER, requestedRefundAmount: 200, reason: "Damaged on arrival", subOrderId: null });
  });

  it("shows the seller settlement checklist and an unknown order clearly", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      ...listRoutes,
      { method: "GET", path: `${BASE}/suborders/${SUB}/settlement-eligibility`, respond: () => ({ body: { subOrderId: SUB, subOrderNumber: "SO-2001-A", sellerOrganizationId: "s", isEligible: false, payoutEligibilityStatus: "NOT_ELIGIBLE", netPayableAmount: 997.5, deductedCommission: 50, deductedCommissionVat: 2.5, settlementCurrency: "AED", isTransferExecutionGated: true, passingChecks: ["Seller payouts enabled"], failingChecks: ["Delivery not confirmed"], summary: "1 check not met.", evaluatedAtUtc: "2026-11-18T06:00:00Z" } }) },
      { method: "GET", path: /\/orders\/[^/]+\/(commission-breakdown|capture-readiness)$/, respond: () => ({ status: 404, body: { status: 404, code: "ORDER_NOT_FOUND", title: "Not Found" } }) },
    ]);
    renderWithApp(routes, `/payments?subOrder=${SUB}&order=${ORDER}`);
    expect(await screen.findByText("Not eligible yet")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Failing checks" })).getByText(/Delivery not confirmed/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText("No order with that ID.").length).toBe(2));
  });

  it("shows bank transfer and cheque payments read-only, with no money actions", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const OB = "0c0c0c0c-0000-4000-8000-000000000003";
    const item = { obligationId: OB, orderId: ORDER, orderNumber: "ORD-3001", buyerOrganizationId: null, paymentMethod: "BANK_TRANSFER", expectedAmount: 500, confirmedReceivedAmount: 0, allocatedAmount: 0, outstandingAmount: 500, excessAmount: 0, currency: "AED", obligationStatus: "EVIDENCE_SUBMITTED", evidenceStatus: "SUBMITTED", chequeStatus: null, reconciliationStatus: null, paymentReference: "SOP-ABC123", reservationDeadlineUtc: "2026-12-09T10:00:00Z", clearedAtUtc: null, createdAtUtc: "2026-12-06T10:00:00Z" };
    mockFetch([
      ...sessionRoutes(["catalog:listings:view"]),
      ...listRoutes,
      { method: "GET", path: "/api/v1/admin/payments/summary", respond: () => ({ body: { awaitingBankTransferCount: 1, awaitingBankTransferAmount: 500, awaitingChequeCount: 0, awaitingChequeAmount: 0, evidenceSubmittedCount: 1, financeReviewPendingCount: 0, partialPaymentCount: 0, partialPaymentReceivedAmount: 0, clearedFundsCount: 0, clearedFundsAmount: 0, chequeDepositPendingCount: 0, chequeClearancePendingCount: 0, returnedChequesCount: 0, expiredUnpaidOrdersCount: 0, latePaymentsCount: 0, unmatchedReceiptsCount: 0, unmatchedReceiptsAmount: 0, excessPaymentsCount: 0, excessPaymentsAmount: 0, refundExecutionPendingCount: 0, reconciliationRequiredCount: 0 } }) },
      { method: "GET", path: "/api/v1/admin/payments", respond: () => ({ body: { items: [item], totalCount: 1, page: 1, pageSize: 20 } }) },
      { method: "GET", path: `/api/v1/admin/payments/${OB}`, respond: () => ({ body: { summary: item, instructionSnapshotJson: "{}", rowVersion: "AAA=", evidence: [{ evidenceId: "e1", obligationId: OB, orderId: ORDER, evidenceType: "BANK_TRANSFER_SLIP", documentAssetId: null, fileName: "slip.pdf", contentType: "application/pdf", claimedAmount: 500, currency: "AED", claimedReference: null, transferDateUtc: null, senderName: null, bankTransactionRef: null, chequeNumber: null, issuingBank: null, chequeDateUtc: null, remarks: null, verificationStatus: "SUBMITTED", rejectionReason: null, submittedAtUtc: "2026-12-06T11:00:00Z", verifiedAtUtc: null }], receipts: [], cheque: null, auditTrail: [], executionStatus: "FEATURE_DISABLED", canExecuteOperation: false } }) },
    ]);
    renderWithApp(routes, "/payments?view=noncard");
    expect(await screen.findByText("Awaiting bank transfer")).toBeInTheDocument();
    await userEvent.click(within(await screen.findByRole("table")).getByText("ORD-3001"));
    expect(await screen.findByText("slip.pdf")).toBeInTheDocument();
    expect(screen.getByText("Switched off")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /verify|accept|record|clear|refund/i })).toBeNull();
  });
});
