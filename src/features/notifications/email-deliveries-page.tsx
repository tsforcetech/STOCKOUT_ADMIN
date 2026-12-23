import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { PageHeader } from "@/components/common/page-header";
import { SectionCard, Toolbar, RefreshButton } from "@/components/common/section-card";
import { DataTable } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Label, NativeSelect, Textarea } from "@/components/ui/input";
import { Badge, type BadgeTone } from "@/components/ui/misc";
import { useUrlState } from "@/hooks/use-url-state";
import { getErrorMessage, isApiError } from "@/lib/api/errors";
import { useAccess } from "@/lib/auth/use-access";
import { PERMISSIONS as P } from "@/api/types/user-organization";
import { formatUtcDateTime } from "@/features/team/utc";
import { emailDeliveriesService, type AuthEmailDelivery } from "@/services/email-deliveries.service";

/**
 * Delivery log for sign-in, verification and password-reset emails (identity-access IA022/IA023). Status, attempts and
 * the masked recipient come from the server as they are. Retry is offered only where the server allows it.
 */

export const STATUS: Record<string, { label: string; tone: BadgeTone; hint: string }> = {
  PENDING: { label: "Waiting to send", tone: "info", hint: "Queued; the sender will pick it up shortly." },
  SENDING: { label: "Sending", tone: "info", hint: "Being handed to the mail server now." },
  SMTP_ACCEPTED: { label: "Sent", tone: "success", hint: "Accepted by our mail server. This does not prove it reached the inbox: ask the customer to check Spam/Junk." },
  RETRY: { label: "Will retry", tone: "warning", hint: "Sending failed; it will be retried automatically." },
  FAILED_PERMANENT: { label: "Failed", tone: "danger", hint: "All attempts failed." },
  AMBIGUOUS_OUTCOME: { label: "Unknown — check", tone: "warning", hint: "The mail server didn't confirm. It may or may not have arrived; it isn't resent automatically to avoid duplicates." },
  EXPIRED_CANCELLED: { label: "Expired", tone: "neutral", hint: "The code in this email has expired; the customer must request a new one." },
};

const PURPOSE: Record<string, string> = {
  PasswordReset: "Password reset",
  Email: "Email verification",
  Registration: "Email verification",
  EmailVerification: "Email verification",
  EmailMfa: "Sign-in code",
  StepUp: "Security check code",
  EMAIL_OTP: "Sign-in code",
  EmailChange: "Email change",
};

const RETRYABLE = new Set(["RETRY", "FAILED_PERMANENT"]);

const STATUS_FILTER = [{ value: "", label: "All statuses" }, ...Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }))];
const PURPOSE_FILTER = [
  { value: "", label: "All email types" },
  { value: "PasswordReset", label: "Password reset" },
  { value: "EmailVerification", label: "Email verification" },
  { value: "EmailMfa", label: "Sign-in code" },
  { value: "EmailChange", label: "Email change" },
];

export function StatusCell({ d }: { d: AuthEmailDelivery }) {
  const s = STATUS[d.status];
  return (
    <span title={s?.hint}>
      <Badge tone={s?.tone ?? "neutral"} dot>
        {s?.label ?? d.status}
      </Badge>
    </span>
  );
}

function RetryDialog({ d, onClose }: { d: AuthEmailDelivery | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = React.useState("");
  React.useEffect(() => setReason(""), [d?.deliveryId]);
  const m = useMutation({
    mutationFn: () => emailDeliveriesService.retry(d!.deliveryId, reason.trim() || undefined),
    onSuccess: (r) => {
      toast.success(r.message || "Queued for retry.");
      onClose();
    },
    onError: (e) => {
      toast.error(getErrorMessage(e));
      // 409/429: the server's state moved on (expired, already sent, limit, cooldown). Reload; never auto-retry.
      if (isApiError(e) && (e.status === 409 || e.status === 429)) onClose();
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["admin", "email-deliveries"] }),
  });
  return (
    <ConfirmDialog
      open={!!d}
      onOpenChange={(o) => !o && onClose()}
      title="Send this email again?"
      description={d ? `${PURPOSE[d.purpose] ?? d.purpose} email to ${d.maskedRecipient}. The server resends the same code if it is still valid (max 3 manual retries, one per minute).` : ""}
      confirmLabel="Send again"
      tone="primary"
      loading={m.isPending}
      onConfirm={() => m.mutate()}
    >
      <Label htmlFor="ed-reason">Note (optional)</Label>
      <Textarea id="ed-reason" maxLength={500} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. customer called support" />
    </ConfirmDialog>
  );
}

export default function EmailDeliveriesPage() {
  const { can } = useAccess();
  const canRetry = can(P.IDENTITY_EMAIL_DELIVERIES_RETRY) || can(P.NOTIFICATION_TEMPLATES_APPROVE);
  const [state, setState] = useUrlState({ status: "", purpose: "", page: "1", size: "20" });
  const page = Math.max(1, Number(state.page) || 1);
  const pageSize = Number(state.size) || 20;
  const [retrying, setRetrying] = React.useState<AuthEmailDelivery | null>(null);
  const q = useQuery({
    queryKey: ["admin", "email-deliveries", state.status, state.purpose, page, pageSize],
    queryFn: ({ signal }) => emailDeliveriesService.list({ status: state.status, purpose: state.purpose, page, pageSize }, signal),
  });
  const notDeployed = isApiError(q.error) && q.error.status === 404;

  const columns = React.useMemo<ColumnDef<AuthEmailDelivery, unknown>[]>(
    () => [
      { id: "created", header: "Requested", cell: ({ row }) => formatUtcDateTime(row.original.createdAtUtc) },
      { id: "purpose", header: "Email", cell: ({ row }) => PURPOSE[row.original.purpose] ?? row.original.purpose },
      { id: "to", header: "To", cell: ({ row }) => <span className="font-mono text-xs">{row.original.maskedRecipient}</span> },
      { id: "status", header: "Status", cell: ({ row }) => <StatusCell d={row.original} /> },
      { id: "attempts", header: "Attempts", cell: ({ row }) => `${row.original.attemptCount} of ${row.original.maxAttempts}` },
      {
        id: "error",
        header: "Error",
        cell: ({ row }) => (row.original.sanitizedErrorCode ? <span className="font-mono text-xs">{row.original.sanitizedErrorCode}</span> : <span className="text-muted-foreground">—</span>),
      },
      {
        id: "last",
        header: "Last attempt",
        cell: ({ row }) => (row.original.lastAttemptAtUtc ? formatUtcDateTime(row.original.lastAttemptAtUtc) : "—"),
      },
      { id: "ref", header: "Reference", cell: ({ row }) => <span className="font-mono text-xs">{row.original.correlationId ?? "—"}</span> },
      {
        id: "actions",
        header: "",
        cell: ({ row }) =>
          canRetry && RETRYABLE.has(row.original.status) ? (
            <Button variant="secondary" size="sm" onClick={() => setRetrying(row.original)}>
              <ArrowClockwiseIcon /> Send again
            </Button>
          ) : null,
      },
    ],
    [canRetry],
  );

  return (
    <>
      <PageHeader
        eyebrow="Growth"
        title="Email delivery log"
        description="Password-reset, verification and sign-in emails, and whether our mail server accepted them. Use the reference when a customer says an email never arrived."
      />
      <SectionCard>
        {notDeployed ? (
          <div data-testid="email-log-unavailable" className="rounded-lg bg-surface-muted p-4 text-sm text-muted-foreground">
            The email delivery log isn't available on the server yet. It appears here once the backend update (IA022/IA023) is published.
          </div>
        ) : (
          <>
            <Toolbar
              left={
                <>
                  <NativeSelect aria-label="Status" value={state.status} onChange={(e) => setState({ status: e.target.value, page: "1" })} className="w-48">
                    {STATUS_FILTER.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </NativeSelect>
                  <NativeSelect aria-label="Email type" value={state.purpose} onChange={(e) => setState({ purpose: e.target.value, page: "1" })} className="w-48">
                    {PURPOSE_FILTER.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </NativeSelect>
                </>
              }
              right={<RefreshButton onClick={() => void q.refetch()} spinning={q.isFetching} />}
            />
            <DataTable
              columns={columns}
              data={q.data?.items}
              getRowId={(r) => r.deliveryId}
              isLoading={q.isLoading}
              isFetching={q.isFetching}
              error={q.error}
              onRetry={() => void q.refetch()}
              pagination={{
                page,
                pageSize,
                totalCount: q.data?.totalCount ?? 0,
                onPageChange: (p) => setState({ page: String(p) }),
                onPageSizeChange: (s) => setState({ size: String(s), page: "1" }),
              }}
              emptyTitle="No emails match these filters"
              caption="Authentication email deliveries"
            />
            <p className="mt-3 text-xs text-muted-foreground">
              "Sent" means our mail server accepted the email. Delivery to the inbox depends on the customer's mail provider; ask them to check Spam/Junk for "Stockout Security".
            </p>
          </>
        )}
      </SectionCard>
      <RetryDialog d={retrying} onClose={() => setRetrying(null)} />
    </>
  );
}
