import type { ChimeTone } from "./sound";

/** What the alert is about; drives the icon, colour, chime and the button wording. */
export type AlertKind = "order" | "payment" | "customer" | "seller" | "update" | "attention" | "info";

export interface LiveAlert {
  /** Stable id (the notification id, or e.g. "order:SO-1:new"), so the same event never pops twice. */
  key: string;
  kind: AlertKind;
  title: string;
  message?: string;
  /** Up to four short facts shown as a summary box (Order, Company, Amount…). */
  facts?: Array<{ label: string; value: string }>;
  action?: { label: string; to: string };
  at: string;
  /** Inbox notification behind the alert: opening it marks it read. */
  notificationId?: string;
}

export const KIND_META: Record<AlertKind, { eyebrow: string; tone: ChimeTone; priority: number }> = {
  order: { eyebrow: "New order", tone: "order", priority: 5 },
  attention: { eyebrow: "Needs your attention", tone: "attention", priority: 4 },
  payment: { eyebrow: "Payment update", tone: "update", priority: 3 },
  customer: { eyebrow: "New customer", tone: "update", priority: 2 },
  seller: { eyebrow: "Seller update", tone: "update", priority: 2 },
  update: { eyebrow: "Order update", tone: "update", priority: 1 },
  info: { eyebrow: "Update", tone: "update", priority: 0 },
};

/** "just now", "5 min ago", "2 h ago", then the date. */
export function sinceText(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** SO-10000012 or SO-10000012-S1 from free text. */
export const orderRef = (text: string | null | undefined) => text?.match(/\bSO-\d+(?:-S\d+)?\b/)?.[0] ?? null;

/** Remembers which events were already shown (per user, per browser) so reloading never repeats a popup. */
export class SeenStore {
  constructor(private readonly key: string, private readonly cap = 400) {}
  read(): Set<string> | null {
    try {
      const raw = localStorage.getItem(this.key);
      return raw ? new Set(JSON.parse(raw) as string[]) : null;
    } catch {
      return null;
    }
  }
  write(keys: Iterable<string>) {
    try {
      localStorage.setItem(this.key, JSON.stringify([...keys].slice(-this.cap)));
    } catch {
      /* storage full or blocked: alerts may repeat after a reload, nothing worse */
    }
  }
}
