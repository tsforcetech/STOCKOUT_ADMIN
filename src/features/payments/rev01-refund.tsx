import { showVat } from "@/lib/tax";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Badge } from "@/components/ui/misc";
import { FormField } from "@/components/forms/form-field";
import { SectionCard } from "@/components/common/section-card";
import { getErrorMessage, isApiError } from "@/lib/api/errors";
import { formatMoney } from "@/lib/utils/format";
import type { Rev01MatrixCase, Rev01RefundAdjustmentResult } from "@/api/types/payout-batches";
import { payoutBatchesService } from "@/services/payout-batches.service";

/**
 * Rev.01 refund matrix C1–C12 (PAY spec, backend evaluate-rev01-refund). Platform Admin works out the split for one
 * seller sub-order before deciding a claim. Evaluation only: no refund, credit note or payout change happens here.
 * Money moves only through the existing claim resolution and refund execution.
 */
export const REV01_CASES: Array<{ value: Rev01MatrixCase; label: string; amount?: boolean; delivery?: boolean }> = [
  { value: "C1", label: "C1 · Payment failed or cheque returned unpaid" },
  { value: "C2", label: "C2 · Buyer cancels before pickup is booked" },
  { value: "C3", label: "C3 · Buyer cancels after pickup booked, before collection", delivery: true },
  { value: "C4", label: "C4 · Seller cancels or doesn't confirm", delivery: true },
  { value: "C5", label: "C5 · Lost or not delivered", delivery: true },
  { value: "C6", label: "C6 · Damaged in transit", delivery: true },
  { value: "C7", label: "C7 · Short quantity", amount: true },
  { value: "C8", label: "C8 · Wrong item", amount: true },
  { value: "C9", label: "C9 · Worse grade or undisclosed defect", amount: true },
  { value: "C10", label: "C10 · Disclosed defect or matching Grade C" },
  { value: "C11", label: "C11 · Change of mind, sealed Grade A", amount: true },
  { value: "C12", label: "C12 · Late or non-refundable claim" },
];

const MESSAGES: Record<string, string> = {
  INVALID_MATRIX_CASE: "Choose a refund case.",
  FORBIDDEN: "Only a Platform Admin can run this check.",
  NOT_REV01_ORDER: "This order uses the older (Rev.00) rules, so the Rev.01 refund matrix doesn't apply.",
};
const message = (e: unknown) => (isApiError(e) && e.code && MESSAGES[e.code]) || getErrorMessage(e);
const money = /^\d+(\.\d{1,2})?$/;

export function Rev01RefundCheck({ orderId, subOrderId, currency = "AED" }: { orderId: string; subOrderId: string; currency?: string }) {
  const [matrixCase, setCase] = React.useState<Rev01MatrixCase | "">("");
  const [amount, setAmount] = React.useState("");
  const [delivery, setDelivery] = React.useState("");
  const [sellerAtFault, setSellerAtFault] = React.useState(true);
  const [carrierAtFault, setCarrierAtFault] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<Rev01RefundAdjustmentResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const meta = REV01_CASES.find((c) => c.value === matrixCase);
  const amountOk = !amount.trim() || money.test(amount.trim());
  const deliveryOk = !delivery.trim() || money.test(delivery.trim());
  React.useEffect(() => {
    setResult(null);
    setError(null);
  }, [orderId, subOrderId, matrixCase]);

  const run = async () => {
    if (!matrixCase || !amountOk || !deliveryOk) return;
    setBusy(true);
    setError(null);
    try {
      setResult(
        await payoutBatchesService.evaluateRev01Refund(orderId, subOrderId, {
          matrixCase,
          refundedMaterialAmount: amount.trim() ? Number(amount) : null,
          incurredDeliveryCost: delivery.trim() ? Number(delivery) : null,
          sellerAtFault,
          carrierAtFault,
        }),
      );
    } catch (e) {
      setResult(null);
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  const r = result;
  const fmt = (v: number | undefined) => formatMoney(v ?? 0, currency);
  return (
    <SectionCard>
      <h3 className="font-heading text-base font-bold text-foreground">Rev.01 refund case check</h3>
      <p className="mt-1 text-sm text-muted-foreground">Works out the buyer refund and seller adjustments for one case on this seller&apos;s part. It doesn&apos;t refund or change anything.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <FormField label="Case" htmlFor="rev01-case" required>
          <NativeSelect id="rev01-case" value={matrixCase} onChange={(e) => setCase(e.target.value as Rev01MatrixCase)}>
            <option value="">Choose a case</option>
            {REV01_CASES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label={`Materials refunded (${currency}, optional)`} htmlFor="rev01-amount" hint={meta?.amount ? "For a partial refund, enter the materials amount." : "Empty means the server's default for this case."} error={amountOk ? undefined : "Enter an amount like 2000 or 2000.50."}>
          <Input id="rev01-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </FormField>
        <FormField label={`Delivery cost already incurred (${currency}, optional)`} htmlFor="rev01-delivery" hint={meta?.delivery ? "Actual carrier cost for this case." : undefined} error={deliveryOk ? undefined : "Enter an amount like 45 or 45.50."}>
          <Input id="rev01-delivery" inputMode="decimal" value={delivery} onChange={(e) => setDelivery(e.target.value)} />
        </FormField>
        <fieldset className="space-y-1.5 text-sm">
          <legend className="mb-1 font-medium text-foreground">Who is at fault</legend>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={sellerAtFault} onChange={(e) => setSellerAtFault(e.target.checked)} /> Seller
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={carrierAtFault} onChange={(e) => setCarrierAtFault(e.target.checked)} /> Carrier
          </label>
        </fieldset>
      </div>
      <Button className="mt-4" size="sm" variant="secondary" loading={busy} disabled={!matrixCase || !amountOk || !deliveryOk} onClick={() => void run()}>
        Work out refund
      </Button>
      {error && (
        <p role="alert" className="mt-3 rounded-md bg-danger-soft p-2 text-sm text-danger-soft-foreground">
          {error}
        </p>
      )}
      {r && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2" data-testid="rev01-refund-result">
          <dl className="space-y-1 text-sm">
            <dt className="font-medium text-foreground">Buyer</dt>
            <Row label="Materials" value={fmt(r.buyerMaterialRefund)} />
            {showVat(r.buyerMaterialVatRefund) && <Row label="VAT on materials" value={fmt(r.buyerMaterialVatRefund)} />}
            <Row label="Delivery" value={fmt(r.buyerDeliveryRefund)} />
            {showVat(r.buyerDeliveryVatRefund) && <Row label="VAT on delivery" value={fmt(r.buyerDeliveryVatRefund)} />}
            {r.restockingFeeChargedToBuyer > 0 && <Row label="Restocking fee" value={`−${fmt(r.restockingFeeChargedToBuyer)}`} />}
            <Row label="Total refund" value={fmt(r.buyerTotalRefund)} strong />
          </dl>
          <dl className="space-y-1 text-sm">
            <dt className="flex items-center gap-2 font-medium text-foreground">
              Seller {r.preserveSellerPayout ? <Badge tone="success">Payout kept</Badge> : <Badge tone="warning">Payout adjusted</Badge>}
            </dt>
            <Row label="Materials credit" value={fmt(r.sellerMaterialCreditAdjustment)} />
            {showVat(r.sellerVatCreditAdjustment) && <Row label="VAT credit" value={fmt(r.sellerVatCreditAdjustment)} />}
            <Row label="Service charge credit" value={fmt(r.serviceChargeCreditAdjustment)} />
            {showVat(r.serviceChargeVatCreditAdjustment) && <Row label="Service charge VAT credit" value={fmt(r.serviceChargeVatCreditAdjustment)} />}
            {!!r.restockingFeeCreditedToSeller && <Row label="Restocking fee to seller" value={fmt(r.restockingFeeCreditedToSeller)} />}
            {!!r.sellerCarrierSetOffAmount && <Row label="Carrier cost set off" value={fmt(r.sellerCarrierSetOffAmount)} />}
          </dl>
          <p className="text-xs text-muted-foreground sm:col-span-2">Nothing has been refunded. Use claim resolution and the refund steps to act on this.</p>
        </div>
      )}
    </SectionCard>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between border-t border-border pt-1 font-bold text-foreground" : "flex justify-between"}>
      <dt className={strong ? "" : "text-muted-foreground"}>{label}</dt>
      <dd className="tabular-nums text-foreground">{value}</dd>
    </div>
  );
}
