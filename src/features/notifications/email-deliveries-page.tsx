import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { DetailList, PageHeader } from "@/components/common/page-header";
import { IdText } from "@/components/common/copy-button";
import { SectionCard, Toolbar, RefreshButton } from "@/components/common/section-card";
import { DataTable } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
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
  PENDING: { label: "Queued", tone: "info", hint: "Queued; the sender will pick it up shortly." },
  SENDING: { label: "Sending", tone: "info", hint: "Being handed to the mail server now." },
  SMTP_ACCEPTED: { label: "Accepted by mail server", tone: "success", hint: "Accepted by our mail server. This does not prove it reached the inbox: ask the customer to check Spam/Junk." },
  RETRY: { label: "Retry scheduled", tone: "warning", hint: "Sending failed; it will be retried automatically." },
  FAILED_PERMANENT: { label: "Failed", tone: "danger", hint: "All attempts failed. The customer should request a new email." },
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

/**
 * Manual retry is offered only for RETRY (handoff 23 Dec §4). The server still decides (challenge still active,
 * payload kept, limits); FAILED_PERMANENT usually has its payload removed, so it isn't offered.
 */
const RETRYABLE = new Set(["RETRY"]);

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

function DeliveryDetail({ id, canRetry, onClose, onRetry }: { id: string | null; canRetry: boolean; onClose: () => void; onRetry: (d: AuthEmailDelivery) => void }) {
  const q = useQuery({
    queryKey: ["admin", "email-deliveries", "detail", id],
    queryFn: ({ signal }) => emailDeliveriesService.get(id!, signal),
    enabled: !!id,
  });
  const d = q.data;
  const t = (v: string | null | undefined) => (v ? formatUtcDateTime(v) : "—");
  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      {id && (
        <DialogContent
          title="Email delivery"
          description={d ? `${PURPOSE[d.purpose] ?? d.purpose} · ${d.maskedRecipient}` : undefined}
          size="lg"
          footer={
            <>
              <RefreshButton onClick={() => void q.refetch()} spinning={q.isFetching} />
              {d && canRetry && RETRYABLE.has(d.status) && (
                <Button onClick={() => onRetry(d)}>
                  <ArrowClockwiseIcon /> Send again
                </Button>
              )}
            </>
          }
        >
          {q.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : q.error ? (
            <p role="alert" className="text-sm text-danger-soft-foreground">
              {getErrorMessage(q.error)}
            </p>
          ) : d ? (
            <div className="space-y-4" data-testid="delivery-detail">
              <p className="text-sm text-muted-foreground">{STATUS[d.status]?.hint}</p>
              <DetailList
                items={[
                  { label: "Status", value: <StatusCell d={d} /> },
                  { label: "Email type", value: `${PURPOSE[d.purpose] ?? d.purpose} (${d.templateCode})` },
                  { label: "To (masked)", value: <span className="font-mono text-xs">{d.maskedRecipient}</span> },
                  { label: "Attempts", value: `${d.attemptCount} of ${d.maxAttempts}` },
                  { label: "Requested", value: t(d.createdAtUtc) },
                  { label: "Last attempt", value: t(d.lastAttemptAtUtc) },
                  { label: "Next automatic retry", value: t(d.nextEligibleRetryAtUtc) },
                  { label: "Code in email expires", value: t(d.expiresAtUtc) },
                  { label: "Error code", value: d.sanitizedErrorCode ? <span className="font-mono text-xs">{d.sanitizedErrorCode}</span> : "—" },
                  { label: "Reference", value: d.correlationId ? <IdText value={d.correlationId} /> : "—" },
                  { label: "Delivery ID", value: <IdText value={d.deliveryId} />, full: true },
                ]}
              />
              {d.isSmtpAcceptedOnly && <p className="text-xs text-muted-foreground">Accepted by our mail server only. Arrival in the inbox isn&apos;t confirmed.</p>}
            </div>
          ) : null}
        </DialogContent>
      )}
    </Dialog>
  );
}

function TemplateFilter({ value, onApply }: { value: string; onApply: (v: string) => void }) {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  return (
    <Input
      aria-label="Template code"
      placeholder="Template code"
      className="w-48"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft.trim() !== value && onApply(draft.trim())}
      onKeyDown={(e) => e.key === "Enter" && onApply(draft.trim())}
    />
  );
}

export default function EmailDeliveriesPage() {
  const { can } = useAccess();
  const canRetry = can(P.IDENTITY_EMAIL_DELIVERIES_RETRY) || can(P.NOTIFICATION_TEMPLATES_APPROVE);
  const [state, setState] = useUrlState({ status: "", purpose: "", template: "", page: "1", size: "20" });
  const [openId, setOpenId] = React.useState<string | null>(null);
  const page = Math.max(1, Number(state.page) || 1);
  const pageSize = Number(state.size) || 20;
  const [retrying, setRetrying] = React.useState<AuthEmailDelivery | null>(null);
  const q = useQuery({
    queryKey: ["admin", "email-deliveries", state.status, state.purpose, state.template, page, pageSize],
    queryFn: ({ signal }) => emailDeliveriesService.list({ status: state.status, purpose: state.purpose, templateCode: state.template, page, pageSize }, signal),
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
            <Button
              variant="secondary"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                setRetrying(row.original);
              }}
            >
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
                  <TemplateFilter value={state.template} onApply={(v) => setState({ template: v, page: "1" })} />
                </>
              }
              right={<RefreshButton onClick={() => void q.refetch()} spinning={q.isFetching} />}
            />
            <DataTable
              columns={columns}
              data={q.data?.items}
              getRowId={(r) => r.deliveryId}
              onRowClick={(r) => setOpenId(r.deliveryId)}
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
              Times are in your local time. &ldquo;Accepted by mail server&rdquo; means our mail server took the email. Delivery to the inbox depends on the customer's mail provider; ask them to check Spam/Junk for "Stockout Security".
            </p>
          </>
        )}
      </SectionCard>
      <DeliveryDetail id={openId} canRetry={canRetry} onClose={() => setOpenId(null)} onRetry={(d) => setRetrying(d)} />
      <RetryDialog d={retrying} onClose={() => setRetrying(null)} />
    </>
  );
}
