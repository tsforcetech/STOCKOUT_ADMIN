import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowCounterClockwiseIcon, CheckCircleIcon, CopySimpleIcon, PencilSimpleIcon, PaperPlaneTiltIcon, ProhibitIcon, SealCheckIcon, XCircleIcon } from "@phosphor-icons/react";
import { Dialog, DialogContent, ConfirmDialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { Label, Textarea } from "@/components/ui/input";
import { DetailList } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { IdText } from "@/components/common/copy-button";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/feedback/states";
import { useAccess } from "@/lib/auth/use-access";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { cn } from "@/lib/utils/cn";
import { humanize } from "@/lib/utils/format";
import { notificationTemplatesService } from "@/services/notification-templates.service";
import type { NotificationTemplateSummaryResponse, NotificationTemplateVersionResponse } from "@/api/types/notification-templates";
import { PERMISSIONS as P } from "@/api/types/user-organization";
import { formatUtcDateTime } from "@/features/team/utc";
import { templateKeys, useTemplateVersionsQuery } from "./queries";
import { accountEmailIssue, approvalRequired, CHANNEL_LABEL, templateCodeMessage, isFinancialTemplate, isProtectedTemplate, templateErrorCode, templateErrorMessage } from "./template-rules";
import { TestEmailDialog } from "./template-tools";
import { TemplateFormDialog, type TemplateFormTarget } from "./template-form-dialog";
import { ApprovalBadge, approvalState, ReadinessStrip, TemplateAudit, TemplateCompare, TemplateDeliveries, TemplatePreview } from "./template-governance";

type Transition = { kind: "activate" | "retire" | "approve" | "restore"; version: NotificationTemplateVersionResponse } | null;

function ContentBlock({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  if (value === null || value === "") return null;
  return (
    <div>
      <p className="mb-1 text-xs text-muted-foreground">{label}</p>
      <pre className={cn("max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-surface-muted p-3 text-sm text-foreground", mono ? "font-mono text-xs" : "font-sans")}>{value}</pre>
    </div>
  );
}

const CONFIRM: Record<NonNullable<Transition>["kind"], { title: (n: number) => string; description: string; label: string }> = {
  activate: { title: (n) => `Activate version ${n}?`, description: "", label: "Activate" },
  retire: {
    title: (n) => `Retire version ${n}?`,
    description: "The template will have no active version, so notifications that rely on it cannot be rendered until another version is activated.",
    label: "Retire",
  },
  approve: {
    title: (n) => `Approve version ${n}?`,
    description: "Check the Preview tab first. Your approval covers this exact content; any later edit needs a new approval. You can't approve a draft you wrote yourself.",
    label: "Approve",
  },
  restore: { title: (n) => `Restore version ${n} as a new draft?`, description: "Its content is copied into a new draft. Nothing changes for live notifications until that draft is approved and activated.", label: "Restore as draft" },
};

/** Version history + lifecycle actions for one (templateCode, channel). */
export function TemplateDetailDialog({ template, onOpenChange }: { template: NotificationTemplateSummaryResponse | null; onOpenChange: (open: boolean) => void }) {
  const { can } = useAccess();
  const queryClient = useQueryClient();
  const code = template?.templateCode ?? "";
  const channel = template?.channel ?? "";
  const versions = useTemplateVersionsQuery(code, channel, template !== null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [transition, setTransition] = React.useState<Transition>(null);
  const [formTarget, setFormTarget] = React.useState<TemplateFormTarget | null>(null);

  React.useEffect(() => {
    setSelectedId(null);
  }, [code, channel]);

  const list = React.useMemo(() => versions.data ?? [], [versions.data]);
  const selected = list.find((v) => v.versionId === selectedId) ?? list[0] ?? null;
  const draft = list.find((v) => v.status === "DRAFT");

  const refresh = () => queryClient.invalidateQueries({ queryKey: templateKeys.all });
  const onError = (e: unknown) => {
    toast.error(templateErrorMessage(e));
    const c = templateErrorCode(e);
    if (c === "TEMPLATE_VERSION_CONFLICT" || c === "TEMPLATE_INVALID_STATE" || c === "TEMPLATE_DRAFT_ALREADY_EXISTS" || c === "TEMPLATE_VERSION_NOT_FOUND") void refresh();
  };

  const newDraft = useApiMutation({
    mutationFn: () => notificationTemplatesService.createDraft(code, channel),
    invalidate: [templateKeys.all],
    toastOnError: false,
    successMessage: "New draft created from the current version.",
    onSuccess: (d) => setSelectedId(d.versionId),
  });

  const change = useApiMutation({
    mutationFn: async (t: NonNullable<Transition>): Promise<{ versionId: string }> => {
      const v = t.version;
      if (t.kind === "activate") return notificationTemplatesService.activate(code, channel, v.versionId, v.concurrencyVersion);
      if (t.kind === "retire") return notificationTemplatesService.retire(code, channel, v.versionId, v.concurrencyVersion);
      if (t.kind === "approve") return notificationTemplatesService.approve(code, channel, v.versionId, v.concurrencyVersion);
      return notificationTemplatesService.restore(code, channel, v.versionId);
    },
    invalidate: [templateKeys.all],
    toastOnError: false,
    successMessage: (_d, t) =>
      ({
        activate: `Version ${t.version.versionNumber} is now active.`,
        retire: `Version ${t.version.versionNumber} retired. This template has no active version.`,
        approve: `Version ${t.version.versionNumber} approved. It can now be activated.`,
        restore: `Version ${t.version.versionNumber} copied into a new draft.`,
      })[t.kind],
    onSuccess: (d, t) => {
      setTransition(null);
      if (t.kind === "restore") setSelectedId(d.versionId);
    },
  });

  const [revokeTarget, setRevokeTarget] = React.useState<NotificationTemplateVersionResponse | null>(null);
  const [revokeReason, setRevokeReason] = React.useState("");
  const revoke = useApiMutation({
    mutationFn: (v: NotificationTemplateVersionResponse) => notificationTemplatesService.revoke(code, channel, v.versionId, v.concurrencyVersion, revokeReason.trim()),
    invalidate: [templateKeys.all],
    toastOnError: false,
    successMessage: (_d, v) => `Version ${v.versionNumber} revoked.`,
    onSuccess: () => {
      setRevokeTarget(null);
      setRevokeReason("");
    },
  });
  const [tab, setTab] = React.useState("content");
  const [testTarget, setTestTarget] = React.useState<NotificationTemplateVersionResponse | null>(null);
  /** Detail GET: exact-draft readiness (activationReady / blocker) and the four readiness dimensions. */
  const detail = useQuery({
    queryKey: [...templateKeys.all, "detail", code, channel],
    queryFn: ({ signal }) => notificationTemplatesService.get(code, channel, signal),
    enabled: template !== null && Boolean(code && channel),
  });
  const info = detail.data ?? template;
  const needsApproval = approvalRequired(code, detail.data?.activationReady);

  const activeVersion = list.find((v) => v.status === "ACTIVE");

  return (
    <>
      <Dialog open={template !== null} onOpenChange={onOpenChange}>
        <DialogContent
          size="xl"
          title={<span className="font-mono">{code}</span>}
          description={template ? `${CHANNEL_LABEL[template.channel] ?? template.channel} · ${humanize(template.purpose)} · created ${formatUtcDateTime(template.createdAtUtc)}` : undefined}
        >
          {info && (
            <div className="mb-4 space-y-2">
              <ReadinessStrip summary={info} />
              {(isProtectedTemplate(code) || isFinancialTemplate(code)) && (
                <p className="text-xs text-muted-foreground">{isProtectedTemplate(code) ? "Sign-in / invitation" : "Payment"} template: a second admin must approve every new version before it can go live.</p>
              )}
              {detail.data?.activationBlockerCode && detail.data.activationBlockerCode !== "NO_DRAFT_VERSION" && <p className="text-xs text-muted-foreground">Can't go live yet: {templateCodeMessage(detail.data.activationBlockerCode)}</p>}
            </div>
          )}
          <div className="mb-4 flex flex-wrap gap-2">
            {can(P.NOTIFICATION_TEMPLATES_CREATE) && (
              <Button
                variant="secondary"
                size="sm"
                loading={newDraft.isPending}
                disabled={Boolean(draft) || !list.length}
                title={draft ? "A draft already exists (one draft per template)." : undefined}
                onClick={() => newDraft.mutate(undefined, { onError })}
              >
                <CopySimpleIcon /> New draft version
              </Button>
            )}
            {draft && <span className="self-center text-xs text-muted-foreground">Draft v{draft.versionNumber} exists — edit or activate it.</span>}
          </div>
          {versions.isLoading ? (
            <TableSkeleton rows={4} columns={3} />
          ) : versions.error ? (
            <ErrorState error={versions.error} onRetry={() => versions.refetch()} />
          ) : !list.length ? (
            <EmptyState title="No versions" />
          ) : (
            <div className="grid gap-4 md:grid-cols-[220px_1fr]">
              <nav aria-label="Versions">
                <ul className="space-y-1">
                  {list.map((v) => (
                    <li key={v.versionId}>
                      <button
                        type="button"
                        aria-current={selected?.versionId === v.versionId ? "true" : undefined}
                        onClick={() => setSelectedId(v.versionId)}
                        className={cn(
                          "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors",
                          selected?.versionId === v.versionId ? "border-action-border bg-action-soft" : "border-border hover:bg-surface-muted",
                        )}
                      >
                        <span>
                          <span className="block font-medium">Version {v.versionNumber}</span>
                          <span className="block text-xs text-muted-foreground">{formatUtcDateTime(v.updatedAtUtc ?? v.createdAtUtc)}</span>
                        </span>
                        <StatusBadge value={v.status} />
                      </button>
                    </li>
                  ))}
                </ul>
              </nav>
              {selected && (
                <div className="min-w-0 space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {selected.status === "DRAFT" && can(P.NOTIFICATION_TEMPLATES_UPDATE) && template && (
                      <Button variant="secondary" size="sm" onClick={() => setFormTarget({ mode: "edit", templateCode: code, channel: template.channel, purpose: template.purpose, version: selected })}>
                        <PencilSimpleIcon /> Edit draft
                      </Button>
                    )}
                    {selected.status === "DRAFT" && can(P.NOTIFICATION_TEMPLATES_ACTIVATE) && (
                      <Button size="sm" disabled={!!accountEmailIssue(code, channel, selected)} title={accountEmailIssue(code, channel, selected) ?? undefined} onClick={() => setTransition({ kind: "activate", version: selected })}>
                        <CheckCircleIcon /> Activate
                      </Button>
                    )}
                    {selected.status === "DRAFT" && accountEmailIssue(code, channel, selected) && (
                      <p role="alert" className="w-full text-xs text-danger-soft-foreground" data-testid="account-email-issue">
                        {accountEmailIssue(code, channel, selected)}
                      </p>
                    )}
                    {selected.status === "DRAFT" && needsApproval && can(P.NOTIFICATION_TEMPLATES_APPROVE) && approvalState(selected) !== "approved" && (
                      <Button variant="secondary" size="sm" onClick={() => setTransition({ kind: "approve", version: selected })}>
                        <SealCheckIcon /> Approve
                      </Button>
                    )}
                    {selected.status === "ACTIVE" && can(P.NOTIFICATION_TEMPLATES_DEACTIVATE) && (
                      <Button variant="danger" size="sm" onClick={() => setTransition({ kind: "retire", version: selected })}>
                        <ProhibitIcon /> Retire
                      </Button>
                    )}
                    {(selected.status === "ACTIVE" || selected.status === "RETIRED") && can(P.NOTIFICATION_TEMPLATES_CREATE) && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={Boolean(draft)}
                        title={draft ? "A draft already exists (one draft per template)." : undefined}
                        onClick={() => setTransition({ kind: "restore", version: selected })}
                      >
                        <ArrowCounterClockwiseIcon /> Restore as draft
                      </Button>
                    )}
                    {selected.status !== "REVOKED" && channel === "EMAIL" && can(P.NOTIFICATION_TEMPLATES_TEST_EMAIL) && (
                      <Button variant="secondary" size="sm" onClick={() => setTestTarget(selected)}>
                        <PaperPlaneTiltIcon /> Send test email
                      </Button>
                    )}
                    {selected.status !== "REVOKED" && can(P.NOTIFICATION_TEMPLATES_REVOKE) && (
                      <Button variant="danger-ghost" size="sm" onClick={() => setRevokeTarget(selected)}>
                        <XCircleIcon /> Revoke
                      </Button>
                    )}
                    <span className="self-center">
                      <ApprovalBadge version={selected} />
                    </span>
                  </div>
                  {selected.status === "REVOKED" && (
                    <p className="rounded-md bg-danger-soft p-3 text-sm text-danger-soft-foreground">
                      Revoked {formatUtcDateTime(selected.revokedAtUtc)}
                      {selected.revocationReason ? `: ${selected.revocationReason}` : "."} It can't be used, retried or restored.
                    </p>
                  )}
                  <Tabs value={tab} onValueChange={setTab}>
                    <TabsList>
                      <TabsTrigger value="content">Content</TabsTrigger>
                      <TabsTrigger value="preview">Preview</TabsTrigger>
                      <TabsTrigger value="compare">Compare</TabsTrigger>
                      {channel === "EMAIL" && <TabsTrigger value="deliveries">Deliveries</TabsTrigger>}
                      <TabsTrigger value="history">History</TabsTrigger>
                    </TabsList>
                    <TabsContent value="preview" className="pt-4">
                      {tab === "preview" && <TemplatePreview code={code} channel={channel} version={selected} />}
                    </TabsContent>
                    <TabsContent value="compare" className="pt-4">
                      {tab === "compare" && <TemplateCompare key={code + channel} code={code} channel={channel} versions={list} />}
                    </TabsContent>
                    <TabsContent value="deliveries" className="pt-4">
                      {tab === "deliveries" && <TemplateDeliveries code={code} channel={channel} />}
                    </TabsContent>
                    <TabsContent value="history" className="pt-4">
                      {tab === "history" && <TemplateAudit code={code} channel={channel} />}
                    </TabsContent>
                    <TabsContent value="content" className="space-y-4 pt-4">
                  <ContentBlock label="Subject" value={selected.subject} />
                  <ContentBlock label="Title" value={selected.title} />
                  <ContentBlock label="Text body" value={selected.bodyText} />
                  <ContentBlock label="HTML body (source)" value={selected.bodyHtml} mono />
                  <div>
                    <p className="mb-1 text-xs text-muted-foreground">Parameters</p>
                    {selected.parameters.length ? (
                      <ul className="flex flex-wrap gap-1.5">
                        {[...selected.parameters]
                          .sort((a, b) => a.displayOrder - b.displayOrder)
                          .map((p) => (
                            <li key={p.parameterId}>
                              <Badge tone={p.isRequired ? "primary" : "neutral"} title={p.description ?? undefined}>
                                <span className="font-mono">{p.name}</span> · {p.dataType}
                                {p.isRequired ? " · required" : ""}
                                {p.sensitivity && p.sensitivity !== "ORDINARY" ? ` · ${humanize(p.sensitivity).toLowerCase()}` : ""}
                              </Badge>
                            </li>
                          ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-muted-foreground">None</p>
                    )}
                  </div>
                  <DetailList
                    columns={3}
                    items={[
                      { label: "Created", value: formatUtcDateTime(selected.createdAtUtc) },
                      { label: "Updated", value: formatUtcDateTime(selected.updatedAtUtc) },
                      { label: "Activated", value: formatUtcDateTime(selected.activatedAtUtc) },
                      { label: "Retired", value: formatUtcDateTime(selected.retiredAtUtc) },
                      { label: "Concurrency version", value: selected.concurrencyVersion },
                      { label: "Version ID", value: <IdText value={selected.versionId} /> },
                      { label: "Approved", value: formatUtcDateTime(selected.approvedAtUtc) },
                    ]}
                  />
                    </TabsContent>
                  </Tabs>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <TestEmailDialog code={code} channel={channel} version={testTarget} onOpenChange={(o) => !o && setTestTarget(null)} />
      <TemplateFormDialog target={formTarget} onOpenChange={(o) => !o && setFormTarget(null)} />
      <ConfirmDialog
        open={transition !== null}
        onOpenChange={(o) => !o && setTransition(null)}
        title={transition ? CONFIRM[transition.kind].title(transition.version.versionNumber) : ""}
        description={
          transition?.kind === "activate"
            ? `${activeVersion ? `It replaces active version ${activeVersion.versionNumber}, which will be retired. ` : ""}New notifications use this content immediately.${approvalState(transition.version) !== "approved" ? " It hasn't been approved yet, so the server may refuse until a second admin approves it." : ""}`
            : transition
              ? CONFIRM[transition.kind].description
              : ""
        }
        confirmLabel={transition ? CONFIRM[transition.kind].label : "Confirm"}
        tone={transition?.kind === "retire" ? "danger" : "primary"}
        loading={change.isPending}
        onConfirm={() => transition && change.mutate(transition, { onError: (e) => { onError(e); setTransition(null); } })}
      />
      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(o) => {
          if (!o) {
            setRevokeTarget(null);
            setRevokeReason("");
          }
        }}
        title={`Revoke version ${revokeTarget?.versionNumber ?? ""}?`}
        description="Revoking is permanent. The version can't be used, retried or restored. Use it for content that must never be sent again."
        confirmLabel="Revoke"
        tone="danger"
        loading={revoke.isPending}
        onConfirm={() => {
          if (!revokeTarget || !revokeReason.trim()) return;
          revoke.mutate(revokeTarget, { onError: (e) => { onError(e); setRevokeTarget(null); } });
        }}
      >
        <Label htmlFor="revoke-reason">Reason (required)</Label>
        <Textarea id="revoke-reason" rows={3} className="mt-1" value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} maxLength={500} />
        <p className="mt-1 text-xs text-muted-foreground">Required. It's kept in the template history.</p>
      </ConfirmDialog>
    </>
  );
}
