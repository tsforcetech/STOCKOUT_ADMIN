import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PayoutBatches } from "../payout-batches";
import { Rev01RefundCheck } from "../rev01-refund";
import { RequireAuth } from "@/lib/auth/guards";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch, type MockRoute } from "@/test/http";

afterEach(() => vi.unstubAllGlobals());

const B = "/api/v1/admin/financial/payout-batches";
const batch = (over: object = {}) => ({
  batchId: "b1000000-0000-4000-8000-000000000001", batchNumber: "PB-20261216-001", runDateUtc: "2026-12-16T00:00:00Z", scheduledDubaiRunAtUtc: "2026-12-16T02:00:00Z", status: "PREPARED", currency: "AED",
  totalGrossPayable: 10400, totalSetOffsApplied: 0, totalNetPayable: 10400, itemCount: 2, preparedByUserId: "u-other", preparedByActor: "SYSTEM", preparedAtUtc: "2026-12-16T02:00:00Z",
  checkedByUserId: null, checkedAtUtc: null, bankBatchReference: null, confirmedByUserId: null, confirmedAtUtc: null, failureReason: null, notes: null, ...over,
});

function setup(element: React.ReactNode, extra: MockRoute[]) {
  sessionStorage.setItem("stockout.admin.rt", "rt-1");
  const m = mockFetch([...extra, ...sessionRoutes(["catalog:listings:view"])]);
  renderWithApp([{ element: <RequireAuth />, children: [{ path: "/x", element }] }, { path: "/login", element: <div>login</div> }], "/x");
  return m;
}

describe("Rev.01 seller bank payouts (maker-checker)", () => {
  it("lists batches with their status and net amount; the checker approves with one confirmed call", async () => {
    const posts: string[] = [];
    setup(<PayoutBatches />, [
      { method: "GET", path: B, respond: () => ({ body: [batch()] }) },
      { method: "POST", path: `${B}/${batch().batchId}/approve`, respond: (r) => (posts.push(String(r.url)), { body: batch({ status: "APPROVED", checkedByUserId: "u-1" }) }) },
    ]);
    const row = (await screen.findByText("PB-20261216-001")).closest("tr")!;
    expect(within(row).getByText("Waiting for checker")).toBeInTheDocument();
    expect(within(row).getAllByText(/AED\s10,400\.00/).length).toBeGreaterThan(0);
    await userEvent.click(within(row).getByRole("button", { name: "Approve" }));
    expect(screen.getByText(/It doesn't send money/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Approve batch" }));
    await waitFor(() => expect(posts).toHaveLength(1));
  });

  it("the person who prepared a batch can't approve it", async () => {
    setup(<PayoutBatches />, [{ method: "GET", path: B, respond: () => ({ body: [batch({ preparedByUserId: "u-1" })] }) }]);
    expect(await screen.findByText(/another approver must check it/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("recording the bank payment needs the bank reference and sends only that (plus optional time)", async () => {
    const bodies: unknown[] = [];
    setup(<PayoutBatches />, [
      { method: "GET", path: B, respond: () => ({ body: [batch({ status: "APPROVED", checkedByUserId: "u-2", checkedAtUtc: "2026-12-16T05:00:00Z" })] }) },
      { method: "POST", path: `${B}/${batch().batchId}/confirm-paid`, respond: (r) => (bodies.push(r.body), { body: batch({ status: "PAID_OUT" }) }) },
    ]);
    await userEvent.click(await screen.findByRole("button", { name: "Record bank payment" }));
    await userEvent.click(screen.getByRole("button", { name: "Record payment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/required fields/);
    expect(bodies).toHaveLength(0);
    await userEvent.type(screen.getByLabelText(/Bank batch reference/), "ENBD-77812");
    await userEvent.click(screen.getByRole("button", { name: "Record payment" }));
    await waitFor(() => expect(bodies).toEqual([{ bankBatchReference: "ENBD-77812", paidAtUtc: null }]));
  });

  it("shows the server's maker-checker refusal in plain words", async () => {
    setup(<PayoutBatches />, [
      { method: "GET", path: B, respond: () => ({ body: [batch()] }) },
      { method: "POST", path: `${B}/${batch().batchId}/approve`, respond: () => ({ status: 403, body: { status: 403, code: "FINANCE_AUTHORIZATION_REQUIRED", title: "Forbidden" } }) },
    ]);
    await userEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await userEvent.click(screen.getByRole("button", { name: "Approve batch" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Finance\/Risk or Owner approver/);
  });
});

describe("Rev.01 refund case check", () => {
  it("sends the chosen case and amounts and shows the server's split without refunding", async () => {
    const bodies: unknown[] = [];
    setup(<Rev01RefundCheck orderId="o1" subOrderId="s1" />, [
      {
        method: "POST",
        path: "/api/v1/admin/financial/orders/o1/suborders/s1/evaluate-rev01-refund",
        respond: (r) => (
          bodies.push(r.body),
          { body: { matrixCase: "C7ShortQuantity", buyerMaterialRefund: 2000, buyerMaterialVatRefund: 100, buyerDeliveryRefund: 0, buyerDeliveryVatRefund: 0, restockingFeeChargedToBuyer: 0, buyerTotalRefund: 2100, sellerMaterialCreditAdjustment: 2000, sellerVatCreditAdjustment: 100, serviceChargeCreditAdjustment: 200, serviceChargeVatCreditAdjustment: 10, preserveSellerPayout: false } }
        ),
      },
    ]);
    await userEvent.click(await screen.findByRole("combobox"));
    await userEvent.click(await screen.findByRole("option", { name: /C7 · Short quantity/ }));
    await userEvent.type(screen.getByLabelText(/Materials refunded/), "2000");
    await userEvent.click(screen.getByRole("button", { name: "Work out refund" }));
    const out = await screen.findByTestId("rev01-refund-result");
    expect(bodies).toEqual([{ matrixCase: "C7", refundedMaterialAmount: 2000, incurredDeliveryCost: null, sellerAtFault: true, carrierAtFault: false }]);
    expect(out).toHaveTextContent(/Total refund.*2,100\.00/);
    expect(out).toHaveTextContent(/Payout adjusted/);
    expect(out).toHaveTextContent(/Nothing has been refunded/);
  });
});
