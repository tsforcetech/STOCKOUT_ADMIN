import { useSyncExternalStore } from "react";
import { http } from "@/lib/api/client";
import { unwrapData, type Envelope } from "@/lib/api/envelope";

/**
 * VAT display switch, driven by the public GET /api/v1/platform/tax-settings (FE18-07, TX01).
 * StockOut is not VAT registered yet (owner decision, 18 Dec 2026): until the API says vatEnabled=true, and while it is
 * loading or failing, VAT rows stay hidden. Never infer "on" from the rate: the rate stays 5 while VAT is off.
 */
export interface PublicTaxSettings {
  vatEnabled: boolean;
  vatRatePercent: number;
  vatEffectiveFromUtc: string | null;
}

let vatEnabled = false;
const listeners = new Set<() => void>();

export function isVatEnabled(): boolean {
  return vatEnabled;
}

export function setVatEnabled(on: boolean): void {
  if (on === vatEnabled) return;
  vatEnabled = on;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Re-renders when the platform VAT switch changes. */
export function useVatEnabled(): boolean {
  return useSyncExternalStore(subscribe, isVatEnabled, isVatEnabled);
}

/** Loads the public tax settings once at startup. Failure keeps VAT off. */
export async function loadTaxSettings(): Promise<PublicTaxSettings | null> {
  try {
    const s = unwrapData<PublicTaxSettings>(await http.get<Envelope<PublicTaxSettings>>("/api/v1/platform/tax-settings"));
    setVatEnabled(s?.vatEnabled === true);
    return s;
  } catch {
    return null;
  }
}

/**
 * Whether to show a VAT row or label. While VAT is off it is hidden, unless the API returns a VAT amount:
 * VAT that was actually recorded (historical 5% snapshots) stays visible, so finance can see it and totals add up.
 */
export function showVat(amount?: number | null): boolean {
  return vatEnabled || (amount != null && Math.abs(amount) >= 0.005);
}
