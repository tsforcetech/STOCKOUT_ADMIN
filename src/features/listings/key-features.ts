import { isApiError } from "@/lib/api/errors";

/**
 * Listing key features (BE-1): an ordered list of short plain-text points. Same rules as the backend's
 * ListingKeyFeaturesHelper: up to 8, each 3–120 characters after trimming, no HTML or links, no repeats (any case).
 * Omitting the field keeps the saved list; [] clears it.
 */
export const KEY_FEATURES_MAX = 8;
export const KEY_FEATURE_MIN = 3;
export const KEY_FEATURE_MAX = 120;

const HTML = /<[^>]+>|[<>]/;
const LINK = /(https?:\/\/|ftp:\/\/|mailto:|javascript:|data:|www\.)/i;

export const KEY_FEATURE_MESSAGES: Record<string, string> = {
  KEY_FEATURES_TOO_MANY: `Add up to ${KEY_FEATURES_MAX} key features.`,
  KEY_FEATURE_EMPTY: "Write the feature, or remove the empty row.",
  KEY_FEATURE_TOO_SHORT: `Use at least ${KEY_FEATURE_MIN} characters.`,
  KEY_FEATURE_TOO_LONG: `Use ${KEY_FEATURE_MAX} characters or fewer.`,
  KEY_FEATURE_DUPLICATE: "This feature is already in the list.",
  KEY_FEATURE_INVALID_TEXT: "Use plain text only, without links or HTML.",
};

/** Rows left blank in the editor are dropped; everything else is trimmed and sent in order. */
export const keyFeaturesPayload = (rows: string[]) => rows.map((r) => r.trim()).filter(Boolean);

/** Per-row problems (by index into `rows`), plus a list-level one; empty when the list can be saved. */
export function keyFeatureErrors(rows: string[]): { list?: string; rows: Record<number, string> } {
  const out: { list?: string; rows: Record<number, string> } = { rows: {} };
  const filled = rows.map((r, i) => ({ v: r.trim(), i })).filter((r) => r.v);
  if (filled.length > KEY_FEATURES_MAX) out.list = KEY_FEATURE_MESSAGES.KEY_FEATURES_TOO_MANY;
  const seen = new Set<string>();
  for (const { v, i } of filled) {
    if (v.length < KEY_FEATURE_MIN) out.rows[i] = KEY_FEATURE_MESSAGES.KEY_FEATURE_TOO_SHORT;
    else if (v.length > KEY_FEATURE_MAX) out.rows[i] = KEY_FEATURE_MESSAGES.KEY_FEATURE_TOO_LONG;
    else if (HTML.test(v) || LINK.test(v)) out.rows[i] = KEY_FEATURE_MESSAGES.KEY_FEATURE_INVALID_TEXT;
    else if (seen.has(v.toLowerCase())) out.rows[i] = KEY_FEATURE_MESSAGES.KEY_FEATURE_DUPLICATE;
    else seen.add(v.toLowerCase());
  }
  return out;
}

/**
 * A server key-feature rejection, mapped back to the editor's rows: the API's index counts the sent (non-blank)
 * features, so it's translated to the row the seller sees. Null when the error isn't about key features.
 */
export function serverKeyFeatureErrors(error: unknown, rows: string[]): { list?: string; rows: Record<number, string> } | null {
  if (!isApiError(error)) return null;
  const body = error.body as { error?: string; errors?: Array<{ code?: string; index?: number | null; field?: string }> } | undefined;
  const items = (body?.errors ?? []).filter((e) => e.code?.startsWith("KEY_FEATURE"));
  const top = error.code ?? body?.error;
  if (!items.length && !top?.startsWith("KEY_FEATURE")) return null;
  const visible = rows.map((r, i) => (r.trim() ? i : -1)).filter((i) => i >= 0);
  const out: { list?: string; rows: Record<number, string> } = { rows: {} };
  for (const e of items.length ? items : [{ code: top }]) {
    const msg = KEY_FEATURE_MESSAGES[e.code ?? ""] ?? "Check this key feature.";
    if (typeof e.index === "number" && visible[e.index] !== undefined) out.rows[visible[e.index]] = msg;
    else out.list = msg;
  }
  return out;
}
