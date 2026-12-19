import type { AdminConfirmLine, AdminOrderLineDto, AdminSubOrderDto } from "@/api/types/admin-orders";

/** OrderPolicyVersions.Rev02 — the only cohort that allows part-acceptance (SellerOrderService R16). */
export const REV02 = "STK-POL-BSP-001_R02";

/** Partial acceptance is allowed only for unpaid Rev.02 orders. The server re-checks and answers 409 PARTIAL_CONFIRMATION_NOT_ALLOWED. */
export function canPartiallyConfirm(so: Pick<AdminSubOrderDto, "policyVersion" | "paidAtUtc">, orderPaid = false): boolean {
  return so.policyVersion === REV02 && !so.paidAtUtc && !orderPaid;
}

export const orderedQty = (it: AdminOrderLineDto) => it.orderedQuantity ?? it.quantity;

export interface LineDraft {
  qty: string;
  reason: string;
}

/**
 * Validates the per-line decision like the server does (negative, above ordered, whole lot, minimum, reason) and builds
 * `lines`. Returns lines: undefined when every line is accepted in full, so the request stays a plain full confirmation.
 */
export function buildConfirmLines(items: AdminOrderLineDto[], drafts: Record<string, LineDraft>): { errors: Record<string, string>; lines?: AdminConfirmLine[]; allZero: boolean } {
  const errors: Record<string, string> = {};
  const lines: AdminConfirmLine[] = [];
  let reduced = false;
  let accepted = 0;
  for (const it of items) {
    const ordered = orderedQty(it);
    const d = drafts[it.orderLineId] ?? { qty: String(ordered), reason: "" };
    const raw = d.qty.trim();
    const qty = Number(raw);
    if (raw === "" || !Number.isFinite(qty) || qty < 0) errors[it.orderLineId] = "Enter 0 or more.";
    else if (qty > ordered) errors[it.orderLineId] = `At most ${ordered}.`;
    else if (it.isWholeLot && qty !== 0 && qty !== ordered) errors[it.orderLineId] = "Whole lot: accept all or none.";
    else if (qty > 0 && it.minOrderQuantity != null && qty < it.minOrderQuantity) errors[it.orderLineId] = `Minimum ${it.minOrderQuantity}.`;
    else if (qty < ordered && !d.reason.trim()) errors[it.orderLineId] = "Say why less is accepted.";
    if (Number.isFinite(qty) && qty < ordered) reduced = true;
    if (Number.isFinite(qty) && qty > 0) accepted += 1;
    lines.push({ orderLineId: it.orderLineId, acceptedQuantity: Number.isFinite(qty) ? qty : 0, partialReason: d.reason.trim() || null });
  }
  return { errors, lines: reduced ? lines : undefined, allZero: accepted === 0 };
}
