import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithApp, sessionRoutes } from "@/test/render";
import { mockFetch } from "@/test/http";
import InvoicesPage from "../invoices-page";

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const ID = "11111111-2222-4333-8444-555555555555";
const summary = { materialTaxInvoicesIssued: 1, commercialInvoicesIssued: 0, serviceChargeInvoicesIssued: 1, deliveryInvoicesIssued: 1, creditNotesIssued: 0, pendingObligations: 2, blockedMissingIssuerIdentity: 1, blockedMissingRecipientData: 0, pdfGenerationPendingOrFailed: 1, reconciliationExceptions: 0, sellerMaterialNetTotal: 1000, sellerMaterialVatTotal: 50, stockoutServiceRevenueTotal: 100, stockoutServiceVatTotal: 5, stockoutDeliveryRevenueTotal: 9.52, stockoutDeliveryVatTotal: 0.48 };
const item = { invoiceId: ID, invoiceNumber: "STK-DLV-0001", documentType: "STOCKOUT_DELIVERY_TAX_INVOICE", documentKind: "INVOICE", legalIssuerRole: "STOCKOUT", orderId: "o1", orderNumber: "SO-10000009", subOrderId: null, subOrderNumber: null, originalInvoiceId: null, originalInvoiceNumber: null, documentStatus: "ISSUED", pdfStatus: "FAILED", notificationStatus: "PENDING", reconciliationStatus: "UNRECONCILED", issueDateUtc: "2026-12-04T10:00:00Z", dateOfSupplyUtc: "2026-12-04T10:00:00Z", currency: "AED", issuerLegalName: "Stockout FZ-LLC", issuerVatStatus: "VAT_REGISTERED", issuerTrn: "100000000000003", recipientLegalName: "Buyer Co", recipientTrn: null, netSubtotal: 9.52, totalVat: 0.48, grossTotal: 10, creditedGrossTotal: 0, remainingGrossBalance: 10 };
const detail = { ...item, agencyStatement: null, originalIssueDateUtc: null, adjustmentReason: null, eInvoicingStatus: "NOT_APPLICABLE", issuerOrganizationId: null, issuerTradingName: null, issuerAddress: "Dubai", issuerTradeLicenceRef: null, recipientOrganizationId: null, recipientBillingAddress: "Deira, Dubai", recipientVatStatus: "NOT_REGISTERED", totalDiscount: 0, creditedNetTotal: 0, creditedVatTotal: 0, snapshotSha256: "a".repeat(64), lines: [{ invoiceLineId: "l1", lineNumber: 1, orderLineId: null, subOrderId: null, originalInvoiceLineId: null, lineType: "DELIVERY", itemCode: null, description: "Freight delivery", quantity: 1, unitOfMeasure: "trip", unitPrice: 9.52, discountAmount: 0, netAmount: 9.52, vatClassification: "STANDARD", vatRatePercent: 5, vatAmount: 0.48, grossAmount: 10, creditedNetAmount: 0, creditedVatAmount: 0, creditedGrossAmount: 0 }] };

describe("admin invoices (INVOICE-01-FINAL)", () => {
  it("summary keeps seller VAT apart from StockOut VAT; detail shows lines; a failed PDF can be regenerated", async () => {
    sessionStorage.setItem("stockout.admin.rt", "rt-1");
    const { calls } = mockFetch([
      ...sessionRoutes([]),
      { method: "GET", path: "/api/v1/admin/invoices/summary", respond: () => ({ body: summary }) },
      { method: "GET", path: "/api/v1/admin/invoices", respond: () => ({ body: { items: [item], page: 1, pageSize: 20, totalCount: 1, totalPages: 1 } }) },
      { method: "GET", path: `/api/v1/admin/invoices/${ID}`, respond: () => ({ body: detail }) },
      { method: "POST", path: `/api/v1/admin/invoices/${ID}/retry-pdf`, respond: () => ({ body: { ...detail, pdfStatus: "PENDING" } }) },
    ]);
    renderWithApp([{ path: "/invoices", element: <InvoicesPage /> }], "/invoices");
    expect(await screen.findByText("Seller materials (net)")).toBeInTheDocument();
    expect(await screen.findByText(/blocked by missing StockOut tax details/)).toBeInTheDocument();
    await userEvent.click(await screen.findByText("STK-DLV-0001"));
    const dlg = await screen.findByRole("dialog");
    expect(await within(dlg).findByText("Freight delivery")).toBeInTheDocument();
    expect(within(dlg).queryByRole("button", { name: /Issue credit note/i })).toBeNull();
    await userEvent.click(within(dlg).getByRole("button", { name: /Regenerate PDF/ }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url.pathname.endsWith("/retry-pdf"))).toBe(true));
  });
});
