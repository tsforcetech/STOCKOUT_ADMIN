import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircleIcon, CircleIcon, DesktopIcon, DeviceMobileIcon, ShieldWarningIcon, TextAlignLeftIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/input";
import { Badge } from "@/components/ui/misc";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/feedback/states";
import { cn } from "@/lib/utils/cn";
import { humanize } from "@/lib/utils/format";
import { notificationTemplatesService } from "@/services/notification-templates.service";
import type { NotificationTemplateSummaryResponse, NotificationTemplateValidationIssue, NotificationTemplateVersionResponse } from "@/api/types/notification-templates";
import { formatUtcDateTime } from "@/features/team/utc";
import { templateKeys } from "./queries";

/** Strictest isolation, regardless of what the server recommends: no scripts, no same-origin, no forms, no navigation. */
export const PREVIEW_SANDBOX = "";
const FALLBACK_CSP = "default-src 'none'; img-src https: data:; style-src 'unsafe-inline';";

/** Wraps rendered HTML with a CSP meta tag so the iframe document can't load anything but https images and inline styles. */
export function previewSrcDoc(html: string, csp: string | null | undefined): string {
  const policy = (csp && csp.trim()) || FALLBACK_CSP;
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy.replace(/"/g, "&quot;")}">`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}${meta}`) : `${meta}${html}`;
}

export type ApprovalState = "approved" | "stale" | "none";

/** Approval is bound to the exact concurrencyVersion that was approved; any later save makes it stale. */
export function approvalState(v: Pick<NotificationTemplateVersionResponse, "approvedAtUtc" | "approvedRevision" | "concurrencyVersion">): ApprovalState {
  if (!v.approvedAtUtc) return "none";
  return v.approvedRevision === v.concurrencyVersion ? "approved" : "stale";
}

export function ApprovalBadge({ version }: { version: NotificationTemplateVersionResponse }) {
  const s = approvalState(version);
  if (version.status !== "DRAFT" || s === "none") return null;
  return s === "approved" ? (
    <Badge tone="success" dot>
      Approved
    </Badge>
  ) : (
    <Badge tone="warning" title="The draft changed after it was approved. It needs approving again.">
      Approval out of date
    </Badge>
  );
}

const SEVERITY_TONE: Record<string, "danger" | "warning" | "info"> = { ERROR: "danger", WARNING: "warning", INFO: "info" };

export function ValidationIssues({ issues, empty = "No issues found." }: { issues: NotificationTemplateValidationIssue[]; empty?: string }) {
  if (!issues.length) return <p className="text-sm text-success">{empty}</p>;
  return (
    <ul className="space-y-2" aria-label="Validation issues">
      {issues.map((i, n) => (
        <li key={`${i.code}-${i.field}-${i.parameterName ?? ""}-${n}`} className="rounded-md border border-border p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={SEVERITY_TONE[i.severity] ?? "neutral"}>{humanize(i.severity)}</Badge>
            <span className="font-medium text-foreground">{i.message}</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {humanize(i.field)}
            {i.parameterName ? ` · {{${i.parameterName}}}` : ""} · <span className="font-mono">{i.code}</span>
            {i.blocksSave ? " · blocks saving" : i.blocksActivation ? " · blocks activation" : ""}
          </p>
          {i.suggestedCorrection && <p className="mt-1 text-xs text-body">Fix: {i.suggestedCorrection}</p>}
        </li>
      ))}
    </ul>
  );
}

/** Server-rendered preview with synthetic values. The HTML only ever lives inside a sandboxed iframe (EMAIL-08 rule). */
export function TemplatePreview({ code, channel, version }: { code: string; channel: string; version: NotificationTemplateVersionResponse }) {
  const [viewport, setViewport] = React.useState<"DESKTOP" | "MOBILE" | "TEXT">("DESKTOP");
  const q = useQuery({
    queryKey: [...templateKeys.all, "preview", code, channel, version.versionId, version.concurrencyVersion],
    queryFn: ({ signal }) => notificationTemplatesService.preview(code, channel, { versionId: version.versionId, viewport: "BOTH" }, signal),
    retry: false,
  });
  if (q.isLoading) return <TableSkeleton rows={3} columns={1} />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const p = q.data;
  if (!p) return null;
  const blocking = p.validation.issues.filter((i) => i.blocksPreview || i.blocksActivation);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Rendered by the server with sample values only. Nothing is sent.</p>
        {p.renderedBodyHtml && (
          <div className="flex gap-1" role="group" aria-label="Preview width">
            <Button size="sm" variant={viewport === "DESKTOP" ? "primary" : "secondary"} aria-pressed={viewport === "DESKTOP"} onClick={() => setViewport("DESKTOP")}>
              <DesktopIcon /> Desktop
            </Button>
            <Button size="sm" variant={viewport === "MOBILE" ? "primary" : "secondary"} aria-pressed={viewport === "MOBILE"} onClick={() => setViewport("MOBILE")}>
              <DeviceMobileIcon /> Mobile
            </Button>
            {p.renderedBodyText && (
              <Button size="sm" variant={viewport === "TEXT" ? "primary" : "secondary"} aria-pressed={viewport === "TEXT"} onClick={() => setViewport("TEXT")}>
                <TextAlignLeftIcon /> Plain text
              </Button>
            )}
          </div>
        )}
      </div>
      {p.renderedSubject && (
        <div>
          <p className="mb-1 text-xs text-muted-foreground">Subject</p>
          <p className="rounded-md border border-border bg-surface-muted px-3 py-2 text-sm font-medium text-foreground">{p.renderedSubject}</p>
        </div>
      )}
      {viewport === "TEXT" || !p.renderedBodyHtml ? (
        p.renderedBodyText && (
          <pre aria-label="Plain-text preview" className="max-h-[560px] overflow-auto whitespace-pre-wrap rounded-md border border-border bg-surface-muted p-3 font-sans text-sm text-foreground">
            {p.renderedBodyText}
          </pre>
        )
      ) : (
        <div className="overflow-hidden rounded-md border border-border bg-[#F4F4F2]">
          <iframe
            title={`Email preview, ${viewport === "MOBILE" ? "mobile" : "desktop"} width`}
            sandbox={PREVIEW_SANDBOX}
            referrerPolicy="no-referrer"
            srcDoc={previewSrcDoc(p.renderedBodyHtml, p.recommendedCsp)}
            className={cn("mx-auto block h-[560px] border-0 bg-white transition-[width]", viewport === "MOBILE" ? "w-[375px] max-w-full" : "w-full")}
          />
        </div>
      )}
      {p.warnings.length > 0 && (
        <ul className="space-y-1 text-xs text-warning-soft-foreground">
          {p.warnings.map((w) => (
            <li key={w} className="flex gap-1.5">
              <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {w}
            </li>
          ))}
        </ul>
      )}
      <div>
        <p className="mb-2 text-xs font-medium text-muted-foreground">Checks</p>
        <ValidationIssues issues={blocking.length ? blocking : p.validation.issues} empty="Passes all content checks." />
        {!p.validation.operationalActivationEnabled && <p className="mt-2 text-xs text-muted-foreground">Activation is switched off on the server for now, so new versions can be prepared and approved but not made live.</p>}
      </div>
    </div>
  );
}

const DiffText = ({ label, left, right, changed, mono }: { label: string; left: string | null; right: string | null; changed: boolean; mono?: boolean }) => (
  <div>
    <p className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
      {label} {changed ? <Badge tone="warning">Changed</Badge> : <Badge>Same</Badge>}
    </p>
    {changed && (
      <div className="grid gap-2 md:grid-cols-2">
        {[left, right].map((v, i) => (
          <pre key={i} className={cn("max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md border p-2 text-xs", i === 0 ? "border-danger/30 bg-danger-soft/40" : "border-success/30 bg-success-soft/40", mono ? "font-mono" : "font-sans")}>
            {v || "(empty)"}
          </pre>
        ))}
      </div>
    )}
  </div>
);

/** Compare two versions of one template (subject, bodies, parameters). */
export function TemplateCompare({ code, channel, versions }: { code: string; channel: string; versions: NotificationTemplateVersionResponse[] }) {
  const sorted = React.useMemo(() => [...versions].sort((a, b) => a.versionNumber - b.versionNumber), [versions]);
  const [left, setLeft] = React.useState(sorted.at(-2)?.versionId ?? "");
  const [right, setRight] = React.useState(sorted.at(-1)?.versionId ?? "");
  const ready = Boolean(left && right && left !== right);
  const q = useQuery({
    queryKey: [...templateKeys.all, "compare", code, channel, left, right],
    queryFn: ({ signal }) => notificationTemplatesService.compare(code, channel, left, right, signal),
    enabled: ready,
  });
  if (sorted.length < 2) return <EmptyState title="Only one version" description="Compare becomes available once there is a second version." />;
  const select = (value: string, onChange: (v: string) => void, label: string) => (
    <NativeSelect className="h-[38px] w-40" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {sorted.map((v) => (
        <option key={v.versionId} value={v.versionId}>
          Version {v.versionNumber} · {humanize(v.status).toLowerCase()}
        </option>
      ))}
    </NativeSelect>
  );
  const c = q.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {select(left, setLeft, "Compare from")} <span className="text-muted-foreground">to</span> {select(right, setRight, "Compare to")}
      </div>
      {!ready ? (
        <p className="text-sm text-muted-foreground">Pick two different versions.</p>
      ) : q.isLoading ? (
        <TableSkeleton rows={3} columns={2} />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : c ? (
        <>
          {c.hasSecurityRelevantChanges && (
            <p className="flex items-center gap-2 rounded-md bg-warning-soft p-3 text-sm text-warning-soft-foreground">
              <ShieldWarningIcon className="size-4 shrink-0" aria-hidden /> Security-relevant change (sensitive parameters or a protected template). Review carefully before approving.
            </p>
          )}
          <DiffText label="Subject" left={c.leftSubject} right={c.rightSubject} changed={c.subjectChanged} />
          <DiffText label="Text body" left={c.leftBodyText} right={c.rightBodyText} changed={c.bodyTextChanged} />
          <DiffText label="HTML body" left={c.leftBodyHtml} right={c.rightBodyHtml} changed={c.bodyHtmlChanged} mono />
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Parameters</p>
            {c.parameterDiffs.length ? (
              <ul className="space-y-1 text-sm">
                {c.parameterDiffs.map((d) => (
                  <li key={d.name} className="flex flex-wrap items-center gap-2">
                    <Badge tone={d.changeType === "ADDED" ? "success" : d.changeType === "REMOVED" ? "danger" : "warning"}>{humanize(d.changeType)}</Badge>
                    <span className="font-mono">{d.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {[d.leftDataType !== d.rightDataType && `${d.leftDataType ?? "–"} → ${d.rightDataType ?? "–"}`, d.leftIsRequired !== d.rightIsRequired && `required ${d.leftIsRequired ?? "–"} → ${d.rightIsRequired ?? "–"}`, d.leftSensitivity !== d.rightSensitivity && `sensitivity ${d.leftSensitivity ?? "–"} → ${d.rightSensitivity ?? "–"}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {d.securityRelevant && <Badge tone="warning">Security</Badge>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No parameter changes.</p>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

const PAGE_SIZE = 20;

/** Immutable, server-sanitised history of everything done to this template. */
export function TemplateAudit({ code, channel }: { code: string; channel: string }) {
  const [page, setPage] = React.useState(1);
  const q = useQuery({
    queryKey: [...templateKeys.all, "audit", code, channel, page],
    queryFn: ({ signal }) => notificationTemplatesService.audit(code, channel, page, PAGE_SIZE, signal),
  });
  if (q.isLoading) return <TableSkeleton rows={4} columns={3} />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  if (!d?.items.length) return <EmptyState title="No history yet" />;
  const pages = Math.max(1, Math.ceil(d.totalCount / (d.pageSize || PAGE_SIZE)));
  return (
    <div className="space-y-3">
      <ol className="space-y-2" aria-label="Template history">
        {d.items.map((a) => (
          <li key={a.auditId} className="rounded-md border border-border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">{humanize(a.operation)}</span>
              <Badge tone={/SUCC|OK|COMPLETED/i.test(a.outcome) ? "success" : /FAIL|DENIED|REJECT/i.test(a.outcome) ? "danger" : "neutral"}>{humanize(a.outcome)}</Badge>
              <span className="ml-auto text-xs text-muted-foreground">{formatUtcDateTime(a.occurredAtUtc)}</span>
            </div>
            {a.details && <p className="mt-1 text-xs text-body">{a.details}</p>}
            <p className="mt-1 text-xs text-muted-foreground">
              {a.actorUserId ? <>By user <span className="font-mono">{a.actorUserId.slice(0, 8)}</span></> : "By the system"}
              {a.previousRevision !== null || a.newRevision !== null ? ` · revision ${a.previousRevision ?? "–"} → ${a.newRevision ?? "–"}` : ""}
            </p>
          </li>
        ))}
      </ol>
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Newer
          </Button>
          <span className="text-muted-foreground">
            Page {page} of {pages}
          </span>
          <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            Older
          </Button>
        </div>
      )}
    </div>
  );
}

/** The four readiness dimensions, kept separate (handoff v1.0 §25 A). A pending trigger never blocks editing or preview. */
export function ReadinessStrip({ summary, compact = false }: { summary: Pick<NotificationTemplateSummaryResponse, "templateReady" | "contractReady" | "businessTriggerConnected" | "enabled">; compact?: boolean }) {
  const dims: Array<[string, boolean | undefined, string]> = [
    ["Template", summary.templateReady, "Content passes validation"],
    ["Data contract", summary.contractReady, "Every placeholder is supplied by the backend"],
    ["Trigger", summary.businessTriggerConnected, "A live business event sends this email"],
    ["Enabled", summary.enabled, "Has an active version"],
  ];
  return (
    <ul className={cn("flex flex-wrap", compact ? "gap-1" : "gap-2")} aria-label="Readiness">
      {dims.map(([label, ok, hint]) => (
        <li key={label} title={`${hint}: ${ok ? "yes" : "not yet"}`}>
          <Badge tone={ok ? "success" : "neutral"}>
            {ok ? <CheckCircleIcon weight="fill" aria-hidden /> : <CircleIcon aria-hidden />}
            {label}
            <span className="sr-only">{ok ? " ready" : " not ready"}</span>
          </Badge>
        </li>
      ))}
    </ul>
  );
}

export const DELIVERY_STATUSES = ["PENDING", "PROCESSING", "SENT", "FAILED", "RETRY_PENDING", "RECONCILIATION_REQUIRED", "SKIPPED"] as const;
const DELIVERY_TONE: Record<string, "success" | "danger" | "warning" | "info" | "neutral"> = {
  SENT: "success",
  FAILED: "danger",
  RETRY_PENDING: "warning",
  RECONCILIATION_REQUIRED: "warning",
  PROCESSING: "info",
  PENDING: "neutral",
  SKIPPED: "neutral",
};

/** Delivery attempts for this template. Read-only: there is no admin retry endpoint, so no retry button. */
export function TemplateDeliveries({ code, channel }: { code: string; channel: string }) {
  const [page, setPage] = React.useState(1);
  const [status, setStatus] = React.useState("");
  const q = useQuery({
    queryKey: [...templateKeys.all, "deliveries", code, channel, page, status],
    queryFn: ({ signal }) => notificationTemplatesService.deliveries(code, channel, page, PAGE_SIZE, status, signal),
  });
  const d = q.data;
  const pages = d ? Math.max(1, Math.ceil(d.totalCount / (d.pageSize || PAGE_SIZE))) : 1;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Failed sends are retried automatically by the server.</p>
        <NativeSelect
          className="h-[38px] w-48"
          aria-label="Delivery status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {DELIVERY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </NativeSelect>
      </div>
      {q.isLoading ? (
        <TableSkeleton rows={4} columns={4} />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !d?.items.length ? (
        <EmptyState title={status ? "No deliveries with this status" : "No emails sent with this template yet"} />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Email deliveries</caption>
            <thead className="bg-surface-muted text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Recipient</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Version</th>
                <th className="px-3 py-2 font-medium">Attempts</th>
                <th className="px-3 py-2 font-medium">Created</th>
                <th className="px-3 py-2 font-medium">Sent</th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((x) => (
                <tr key={x.deliveryId} className="border-t border-border align-top">
                  <td className="px-3 py-2">
                    {/* Masked where the server provides it; older deployments only send the full address. */}
                    <span className="block break-all">{x.maskedRecipient || x.recipientEmail}</span>
                    <span className="block font-mono text-[11px] text-muted-foreground" title="Source event">
                      {x.sourceEventId.slice(0, 8)}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={DELIVERY_TONE[x.deliveryStatus] ?? "neutral"}>{x.isSmtpAcceptedOnly ? "Accepted by mail server" : humanize(x.deliveryStatus)}</Badge>
                    {x.isSmtpAcceptedOnly && <span className="mt-1 block text-[11px] text-muted-foreground">Inbox delivery not confirmed</span>}
                    {x.lastErrorCode && <span className="mt-1 block font-mono text-[11px] text-danger-soft-foreground">{x.lastErrorCode}</span>}
                    {(x.nextEligibleRetryAtUtc ?? x.nextAttemptAtUtc) && (
                      <span className="mt-1 block text-[11px] text-muted-foreground">Next try {formatUtcDateTime(x.nextEligibleRetryAtUtc ?? x.nextAttemptAtUtc)}</span>
                    )}
                    {x.lastAttemptAtUtc && <span className="mt-1 block text-[11px] text-muted-foreground">Last try {formatUtcDateTime(x.lastAttemptAtUtc)}</span>}
                    {x.correlationId && <span className="mt-1 block font-mono text-[11px] text-muted-foreground" title="Correlation ID">Ref {x.correlationId}</span>}
                  </td>
                  <td className="px-3 py-2">v{x.templateVersion}</td>
                  <td className="px-3 py-2">
                    {x.attemptCount} / {x.maxAttempts}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatUtcDateTime(x.createdAtUtc)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatUtcDateTime(x.sentAtUtc)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d && pages > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Newer
          </Button>
          <span className="text-muted-foreground">
            Page {page} of {pages}
          </span>
          <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            Older
          </Button>
        </div>
      )}
    </div>
  );
}
