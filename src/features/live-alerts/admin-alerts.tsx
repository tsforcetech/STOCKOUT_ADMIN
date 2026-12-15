import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth/auth-context";
import { useAccess } from "@/lib/auth/use-access";
import { PERMISSIONS as P } from "@/api/types/user-organization";
import type { AdminBuyerListItemDto, MarketplaceSellerDto } from "@/api/types/user-organization";
import type { AdminOrderListItemDto } from "@/api/types/admin-orders";
import type { UserNotificationDto } from "@/api/types/user-notifications";
import { adminOrdersService } from "@/services/admin-orders.service";
import { buyersService } from "@/services/buyers.service";
import { sellersService } from "@/services/sellers.service";
import { userNotificationKeys, userNotificationsService } from "@/services/user-notifications.service";
import { inboxHref } from "@/features/inbox/inbox-target";
import { companyName } from "@/lib/company-name";
import { humanize } from "@/lib/utils/format";
import { orderRef, SeenStore, type AlertKind, type LiveAlert } from "./live-alert";
import { LiveAlertProvider, useLiveAlerts } from "./live-alert-center";

const POLL = 30_000;
const money = (n: number, ccy: string) => `${ccy || "AED"} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");

/**
 * Remembers the last state this browser saw for a list (id → signature, per admin). The first run only records
 * (no flood of old items); afterwards, new ids and changed signatures become alerts, including what changed
 * while the admin was away.
 */
function useListWatcher<T>({
  name,
  enabled,
  queryKey,
  fetch,
  idOf,
  sigOf,
  toAlert,
}: {
  name: string;
  enabled: boolean;
  queryKey: readonly unknown[];
  fetch: (signal: AbortSignal) => Promise<T[]>;
  idOf: (t: T) => string;
  sigOf: (t: T) => string;
  toAlert: (t: T, previous: string | null) => LiveAlert | null;
}) {
  const { user } = useAuth();
  const { push } = useLiveAlerts();
  const q = useQuery({
    queryKey: [...queryKey, "live-alerts"],
    queryFn: ({ signal }) => fetch(signal),
    enabled: enabled && !!user?.userId,
    refetchInterval: POLL,
    refetchIntervalInBackground: true,
    staleTime: 10_000,
    retry: false,
  });
  React.useEffect(() => {
    if (!q.data || !user?.userId || !Array.isArray(q.data)) return;
    const key = `stockout.admin.alerts.${name}.${user.userId}`;
    let prev: Record<string, string> | null = null;
    try {
      const raw = localStorage.getItem(key);
      prev = raw ? (JSON.parse(raw) as Record<string, string>) : null;
    } catch {
      prev = null;
    }
    const next: Record<string, string> = { ...(prev ?? {}) };
    const alerts: LiveAlert[] = [];
    for (const item of q.data) {
      const id = idOf(item);
      const sig = sigOf(item);
      if (prev && prev[id] !== sig) {
        const a = toAlert(item, prev[id] ?? null);
        if (a) alerts.push(a);
      }
      next[id] = sig;
    }
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* blocked storage: alerts may repeat after reload */
    }
    if (alerts.length) push(alerts);
  }, [q.data, user?.userId, name, idOf, sigOf, toAlert, push]);
}

/* ---------------------------------------------------------------- orders: new orders + payment changes */

const PAYMENT_WORDS: Record<string, string> = {
  AUTHORIZED: "Authorised (on hold)",
  CAPTURED: "Captured",
  PAID: "Paid",
  PENDING: "Pending",
  AWAITING_PAYMENT: "Awaiting payment",
  FAILED: "Failed",
  REFUNDED: "Refunded",
  PARTIALLY_REFUNDED: "Partly refunded",
  CANCELLED: "Cancelled",
  VOIDED: "Voided",
};
const payWord = (s: string | null | undefined) => (s ? PAYMENT_WORDS[s.toUpperCase()] ?? humanize(s) : "—");

function useOrderAlerts(buyerNames: Map<string, string>, ready: boolean) {
  const names = React.useRef(buyerNames);
  names.current = buyerNames;
  const toAlert = React.useCallback((o: AdminOrderListItemDto, previous: string | null): LiveAlert | null => {
    const buyer = (o.buyerOrganizationId && names.current.get(o.buyerOrganizationId.toLowerCase())) || o.buyerDisplayName || o.buyerEmail || "A buyer";
    const sellers = o.sellers.map((s) => s.sellerLegalName || s.sellerTradingName).filter(Boolean).join(", ");
    const action = { label: "Open order", to: `/orders/${o.orderId}` };
    if (previous === null) {
      return {
        key: `order-new:${o.orderId}`,
        kind: "order",
        title: `New order ${o.orderNumber}`,
        message: `${buyer} placed an order${sellers ? ` with ${sellers}` : ""}. Check payment and make sure the seller confirms in time.`,
        facts: [
          { label: "Buyer", value: buyer },
          ...(sellers ? [{ label: "Seller", value: sellers }] : []),
          { label: "Total", value: money(o.totalPayableAmount, o.currency) },
          { label: "Payment", value: payWord(o.paymentStatus) },
        ],
        action,
        at: o.createdAtUtc,
      };
    }
    const [, before] = previous.split("|");
    if (before === (o.paymentStatus ?? "")) return null;
    const bad = /FAIL|REFUND|CANCEL|VOID/i.test(o.paymentStatus ?? "");
    return {
      key: `order-pay:${o.orderId}:${o.paymentStatus}`,
      kind: bad ? "attention" : "payment",
      title: `Payment ${payWord(o.paymentStatus).toLowerCase()} · ${o.orderNumber}`,
      message: `The payment for ${buyer}'s order changed from ${payWord(before)} to ${payWord(o.paymentStatus)}.`,
      facts: [
        { label: "Order", value: o.orderNumber },
        { label: "Buyer", value: buyer },
        { label: "Amount", value: money(o.totalPayableAmount, o.currency) },
        { label: "Now", value: payWord(o.paymentStatus) },
      ],
      action,
      at: new Date().toISOString(),
    };
  }, []);
  useListWatcher<AdminOrderListItemDto>({
    name: "orders",
    // Wait for the buyer list so alerts name the buyer company, not a placeholder.
    enabled: ready,
    queryKey: ["admin-orders", "latest"],
    fetch: async (signal) => (await adminOrdersService.list({ page: 1, pageSize: 25 }, signal)).items ?? [],
    idOf: React.useCallback((o: AdminOrderListItemDto) => o.orderId, []),
    sigOf: React.useCallback((o: AdminOrderListItemDto) => `${o.orderStatus ?? ""}|${o.paymentStatus ?? ""}`, []),
    toAlert,
  });
}

/* ---------------------------------------------------------------- buyers: registrations + verification */

function useBuyerAlerts(enabled: boolean) {
  const toAlert = React.useCallback((b: AdminBuyerListItemDto, previous: string | null): LiveAlert | null => {
    const name = companyName(b, "New buyer");
    const status = b.verificationStatus ?? "";
    const facts = [
      { label: "Company", value: name },
      ...(b.fullName && b.fullName !== name ? [{ label: "Contact", value: b.fullName }] : []),
      { label: "Status", value: humanize(status || "Registered") },
      ...(b.submittedAtUtc ? [{ label: "Submitted", value: when(b.submittedAtUtc) }] : []),
    ];
    const review = { label: "Review buyer", to: "/buyers?tab=review" };
    const view = { label: "View buyers", to: "/buyers?tab=all" };
    if (previous === null)
      return { key: `buyer-new:${b.buyerId}`, kind: "customer", title: "New customer registered", message: `${name} signed up as a buyer.${/SUBMITTED|UNDER_REVIEW/.test(status) ? " Their documents are waiting for your review." : ""}`, facts, action: /SUBMITTED|UNDER_REVIEW/.test(status) ? review : view, at: b.submittedAtUtc ?? new Date().toISOString() };
    if (previous === status) return null;
    if (/SUBMITTED|UNDER_REVIEW/.test(status) || b.requiresReverification)
      return { key: `buyer-review:${b.buyerId}:${status}`, kind: "attention", title: "Buyer waiting for verification", message: `${name} submitted documents. Review them so they can start buying.`, facts, action: review, at: b.submittedAtUtc ?? new Date().toISOString() };
    return { key: `buyer-status:${b.buyerId}:${status}`, kind: "customer", title: `Buyer ${humanize(status).toLowerCase()}`, message: `${name} is now ${humanize(status).toLowerCase()}.`, facts, action: view, at: new Date().toISOString() };
  }, []);
  useListWatcher<AdminBuyerListItemDto>({
    name: "buyers",
    enabled,
    queryKey: ["buyers"],
    fetch: (signal) => buyersService.list(signal),
    idOf: React.useCallback((b: AdminBuyerListItemDto) => b.buyerId, []),
    sigOf: React.useCallback((b: AdminBuyerListItemDto) => b.verificationStatus ?? "", []),
    toAlert,
  });
}

/* ---------------------------------------------------------------- sellers: registrations, KYC, approvals */

function useSellerAlerts(enabled: boolean) {
  const toAlert = React.useCallback((s: MarketplaceSellerDto, previous: string | null): LiveAlert | null => {
    const name = companyName(s, "New seller");
    const v = s.verificationStatus ?? "";
    const facts = [
      { label: "Company", value: name },
      { label: "Type", value: humanize(s.organizationType) },
      { label: "Verification", value: humanize(v) },
      ...(s.submittedAtUtc ? [{ label: "Submitted", value: when(s.submittedAtUtc) }] : []),
    ];
    const pending = { label: "Review KYC", to: "/sellers?tab=pending" };
    const view = { label: "View sellers", to: "/sellers?tab=all" };
    const isPending = /SUBMITTED|UNDER_REVIEW|PENDING/.test(v);
    if (previous === null)
      return { key: `seller-new:${s.sellerId}`, kind: isPending ? "attention" : "seller", title: "New seller registered", message: `${name} registered as a seller.${isPending ? " KYC documents are waiting for review." : ""}`, facts, action: isPending ? pending : view, at: s.submittedAtUtc ?? new Date().toISOString() };
    const [beforeV] = previous.split("|");
    if (beforeV === v && previous === `${v}|${s.status}`) return null;
    if (isPending) return { key: `seller-kyc:${s.sellerId}:${v}`, kind: "attention", title: "Seller KYC waiting for review", message: `${name} submitted business documents. Approve or reject so they can start selling.`, facts, action: pending, at: s.submittedAtUtc ?? new Date().toISOString() };
    if (v === "VERIFIED" && beforeV !== "VERIFIED") return { key: `seller-ok:${s.sellerId}`, kind: "seller", title: "Seller approved", message: `${name} is verified and can now sell on StockOut.`, facts, action: view, at: s.verifiedAtUtc ?? new Date().toISOString() };
    return { key: `seller-status:${s.sellerId}:${v}:${s.status}`, kind: "seller", title: `Seller ${humanize(s.status === "SUSPENDED" ? "suspended" : v).toLowerCase()}`, message: `${name}: verification ${humanize(v).toLowerCase()}, account ${humanize(s.status).toLowerCase()}.`, facts, action: view, at: new Date().toISOString() };
  }, []);
  useListWatcher<MarketplaceSellerDto>({
    name: "sellers",
    enabled,
    queryKey: ["sellers"],
    fetch: (signal) => sellersService.list(signal),
    idOf: React.useCallback((s: MarketplaceSellerDto) => s.sellerId, []),
    sigOf: React.useCallback((s: MarketplaceSellerDto) => `${s.verificationStatus ?? ""}|${s.status ?? ""}`, []),
    toAlert,
  });
}

/* ---------------------------------------------------------------- the admin's own inbox */

const INBOX: Record<string, { kind: AlertKind; action: string }> = {
  ADMIN_NEW_ORDER_PLACED: { kind: "order", action: "Open order" },
  PLATFORM_ADMIN_ORDER_ESCALATION: { kind: "attention", action: "Open escalation" },
  ADMIN_VERIFICATION_PENDING: { kind: "attention", action: "Review verification" },
  ADMIN_LISTINGS_PENDING_REVIEW: { kind: "attention", action: "Review listings" },
};
export function inboxKind(type: string): { kind: AlertKind; action: string } {
  const t = type.toUpperCase();
  if (INBOX[t]) return INBOX[t];
  if (/NEW_ORDER|ORDER_PLACED/.test(t)) return { kind: "order", action: "Open order" };
  if (/ESCALAT|CLAIM|DISPUTE|OVERDUE|FAIL|PENDING/.test(t)) return { kind: "attention", action: "Open" };
  if (/PAYMENT|PAYOUT|REFUND|INVOICE/.test(t)) return { kind: "payment", action: "Open" };
  if (/BUYER|CUSTOMER/.test(t)) return { kind: "customer", action: "Open" };
  if (/SELLER|KYC/.test(t)) return { kind: "seller", action: "Open" };
  return { kind: "info", action: "Open" };
}

function useInboxAlerts() {
  const { user } = useAuth();
  const { push } = useLiveAlerts();
  const store = React.useMemo(() => (user?.userId ? new SeenStore(`stockout.admin.alerts.inbox.${user.userId}`) : null), [user?.userId]);
  const q = useQuery({
    queryKey: [...userNotificationKeys.all, "live-alerts"],
    queryFn: ({ signal }) => userNotificationsService.list({ unreadOnly: true, page: 1, pageSize: 20 }, signal),
    enabled: !!store,
    refetchInterval: 20_000,
    refetchIntervalInBackground: true,
    staleTime: 10_000,
    retry: false,
  });
  React.useEffect(() => {
    if (!q.data || !store) return;
    const items = (Array.isArray(q.data.items) ? q.data.items : []).filter((n: UserNotificationDto) => n?.notificationId && !n.isRead);
    const seen = store.read();
    if (!seen) return store.write(items.map((n) => n.notificationId));
    const fresh = items.filter((n) => !seen.has(n.notificationId));
    if (!fresh.length) return;
    fresh.forEach((n) => seen.add(n.notificationId));
    store.write(seen);
    push(
      fresh.map((n) => {
        const { kind, action } = inboxKind(n.notificationType);
        const href = inboxHref(n);
        const ref = orderRef(n.title) ?? orderRef(n.message);
        // A new-order notice and the order watcher describe the same event: one shared key, one popup.
        const key = n.notificationType === "ADMIN_NEW_ORDER_PLACED" && n.relatedEntityId ? `order-new:${n.relatedEntityId}` : `n:${n.notificationId}`;
        return {
          key,
          kind,
          title: n.title,
          message: n.message,
          facts: [...(ref ? [{ label: "Order", value: ref }] : []), { label: "Received", value: when(n.createdAtUtc) }],
          action: href ? { label: action, to: href } : undefined,
          at: n.createdAtUtc,
          notificationId: n.notificationId,
        };
      }),
    );
  }, [q.data, store, push]);
}

/* ---------------------------------------------------------------- mount */

function Watchers() {
  const { can } = useAccess();
  const buyersOk = can(P.BUYERS_VIEW);
  const buyerQuery = useQuery({ queryKey: ["buyers", "live-alerts"], queryFn: ({ signal }) => buyersService.list(signal), enabled: buyersOk, staleTime: 30_000, retry: false });
  const buyerNames = React.useMemo(() => new Map((buyerQuery.data ?? []).map((b) => [b.buyerId.toLowerCase(), companyName(b, "")])), [buyerQuery.data]);
  useInboxAlerts();
  useOrderAlerts(buyerNames, !buyersOk || buyerQuery.isFetched);
  useBuyerAlerts(buyersOk);
  useSellerAlerts(can(P.SELLERS_VIEW));
  return null;
}

/**
 * Admin live alerts: a centred popup with a chime for new orders, payment changes, new customers, seller KYC and
 * approvals, and the admin's own inbox (escalations, pending reviews), so nothing waits unnoticed.
 */
export function AdminLiveAlerts({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const onOpen = React.useCallback(
    (a: LiveAlert) => {
      if (!a.notificationId) return;
      void userNotificationsService.markRead(a.notificationId).finally(() => void qc.invalidateQueries({ queryKey: userNotificationKeys.all }));
    },
    [qc],
  );
  return (
    <LiveAlertProvider inboxHref="/inbox" onOpen={onOpen}>
      <Watchers />
      {children}
    </LiveAlertProvider>
  );
}
