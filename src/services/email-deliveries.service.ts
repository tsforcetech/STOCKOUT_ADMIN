import { http } from "@/lib/api/client";

/**
 * identity-access AdminEmailDeliveriesController (IA022/IA023, backend 187712be): delivery log of authentication emails
 * (password reset, verification, sign-in codes). Recipients arrive masked; no codes or message bodies are returned.
 */
export type AuthEmailDeliveryStatus = "PENDING" | "SENDING" | "SMTP_ACCEPTED" | "RETRY" | "FAILED_PERMANENT" | "AMBIGUOUS_OUTCOME" | "EXPIRED_CANCELLED";

export interface AuthEmailDelivery {
  deliveryId: string;
  templateCode: string;
  purpose: string;
  status: AuthEmailDeliveryStatus | (string & {});
  /** SMTP_ACCEPTED only means the mail server took it, not that it reached the inbox. */
  isSmtpAcceptedOnly: boolean;
  attemptCount: number;
  maxAttempts: number;
  lastAttemptAtUtc: string | null;
  nextEligibleRetryAtUtc: string | null;
  sanitizedErrorCode: string | null;
  correlationId: string | null;
  maskedRecipient: string;
  expiresAtUtc: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface AuthEmailDeliveryList {
  items: AuthEmailDelivery[];
  page: number;
  pageSize: number;
  totalCount: number;
}

export interface AuthEmailDeliveryFilters {
  status?: string;
  purpose?: string;
  templateCode?: string;
  page: number;
  pageSize: number;
}

const BASE = "/api/v1/identity/admin/email-deliveries";

export const emailDeliveriesService = {
  list: (f: AuthEmailDeliveryFilters, signal?: AbortSignal) =>
    http.get<AuthEmailDeliveryList>(BASE, { signal, query: { status: f.status || undefined, purpose: f.purpose || undefined, templateCode: f.templateCode || undefined, page: f.page, pageSize: f.pageSize } }),
  get: (id: string, signal?: AbortSignal) => http.get<AuthEmailDelivery>(`${BASE}/${id}`, { signal }),
  /** Server allows RETRY / FAILED_PERMANENT only, 60 s cooldown, max 3 admin retries; audited. */
  retry: (id: string, reason?: string) => http.post<{ deliveryId: string; status: string; message: string }>(`${BASE}/${id}/retry`, reason ? { reason } : {}),
};
