import * as React from "react";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge, Checkbox } from "@/components/ui/misc";
import { FormError } from "@/components/forms/form-field";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { humanize } from "@/lib/utils/format";
import { notificationTemplatesService } from "@/services/notification-templates.service";
import { DRAFT_IMPORT_ACTIONS, type DraftImportReport, type ImportNotificationTemplateCandidateDto, type NotificationTemplateVersionResponse, type SyntheticTestEmailResponse } from "@/api/types/notification-templates";
import { templateKeys } from "./queries";
import { templateErrorMessage } from "./template-rules";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Screen D: one synthetic test email to an address on the server's allowlist. Values are synthetic; subject gets a test prefix. */
export function TestEmailDialog({ code, channel, version, onOpenChange }: { code: string; channel: string; version: NotificationTemplateVersionResponse | null; onOpenChange: (open: boolean) => void }) {
  const [to, setTo] = React.useState("");
  const [confirmed, setConfirmed] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<SyntheticTestEmailResponse | null>(null);
  React.useEffect(() => {
    setConfirmed(false);
    setError(null);
    setResult(null);
  }, [version]);

  const send = useApiMutation({
    mutationFn: () => notificationTemplatesService.testEmail(code, channel, { versionId: version!.versionId, recipientEmail: to.trim(), confirmSyntheticTest: confirmed }),
    toastOnError: false,
    onSuccess: (r) => setResult(r),
  });
  const valid = EMAIL_RE.test(to.trim());

  return (
    <Dialog open={version !== null} onOpenChange={(o) => !send.isPending && onOpenChange(o)}>
      <DialogContent
        size="md"
        title={`Send a test email · version ${version?.versionNumber ?? ""}`}
        description="Sends one email with sample values only. The subject starts with [STOCKOUT SYNTHETIC TEST]. The address must be on the server's test allowlist."
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={send.isPending}>
              Close
            </Button>
            <Button
              loading={send.isPending}
              disabled={!valid || !confirmed}
              onClick={() => {
                setError(null);
                setResult(null);
                send.mutate(undefined, { onError: (e) => setError(templateErrorMessage(e)) });
              }}
            >
              Send test email
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormError message={error} />
          {result && (
            <p role="status" className={result.sentViaTransport ? "rounded-md bg-success-soft p-3 text-sm text-success-soft-foreground" : "rounded-md bg-warning-soft p-3 text-sm text-warning-soft-foreground"}>
              {result.sentViaTransport ? `Sent to ${result.recipientEmail}: "${result.renderedSubject}".` : `Not sent (${humanize(result.outcomeCode)}).`}
            </p>
          )}
          <div>
            <Label htmlFor="test-to">Send to</Label>
            <Input id="test-to" type="email" autoComplete="off" className="mt-1" value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@company.com" />
          </div>
          <label className="flex items-start gap-2 text-sm text-body">
            <Checkbox checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} aria-label="I understand this sends a real email with sample data" />
            <span>I understand this sends a real email with sample data, not a customer notification.</span>
          </label>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The environment name a request-shaped file carries (canonical-import-payload.json has "targetEnvironment"). */
export function importFileEnvironment(text: string): string {
  try {
    const raw = JSON.parse(text) as { targetEnvironment?: unknown };
    return typeof raw?.targetEnvironment === "string" ? raw.targetEnvironment.trim() : "";
  } catch {
    return "";
  }
}

/** Accepts canonical-import-payload.json ({ candidates: [...] }), the script's { readyDrafts: [...] } or a bare array. */
export function parseImportFile(text: string): ImportNotificationTemplateCandidateDto[] {
  const raw = JSON.parse(text) as unknown;
  const list = Array.isArray(raw) ? raw : ((raw as { readyDrafts?: unknown; candidates?: unknown }).readyDrafts ?? (raw as { candidates?: unknown }).candidates);
  if (!Array.isArray(list) || !list.length) throw new Error("No templates found. Use the drafts JSON from prepare_email_template_drafts.py.");
  return list.map((c: Record<string, unknown>, i) => {
    if (typeof c.templateCode !== "string" || !c.templateCode) throw new Error(`Item ${i + 1} has no templateCode.`);
    return {
      templateCode: c.templateCode,
      channel: typeof c.channel === "string" ? c.channel : "EMAIL",
      purpose: String(c.purpose ?? ""),
      subject: String(c.subject ?? ""),
      bodyText: String(c.bodyText ?? ""),
      bodyHtml: String(c.bodyHtml ?? ""),
      parameters: Array.isArray(c.parameters) ? (c.parameters as ImportNotificationTemplateCandidateDto["parameters"]) : [],
      expectedFingerprint: typeof c.expectedFingerprint === "string" ? c.expectedFingerprint : typeof c.sourceFingerprint === "string" ? c.sourceFingerprint : null,
    };
  });
}

export const importActionLabel = (a: number | string) => humanize(typeof a === "number" ? (DRAFT_IMPORT_ACTIONS[a] ?? String(a)) : a);

/** Screen G: controlled draft-only import. Dry run → review plan → type the environment → import. Never activates or sends. */
export function ImportDraftsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [candidates, setCandidates] = React.useState<ImportNotificationTemplateCandidateDto[] | null>(null);
  const [fileName, setFileName] = React.useState("");
  const [plan, setPlan] = React.useState<DraftImportReport | null>(null);
  const [done, setDone] = React.useState<DraftImportReport | null>(null);
  const [env, setEnv] = React.useState("");
  const [confirmed, setConfirmed] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) {
      setCandidates(null);
      setFileName("");
      setPlan(null);
      setDone(null);
      setEnv("");
      setConfirmed(false);
      setError(null);
    }
  }, [open]);

  const dry = useApiMutation({
    mutationFn: () => notificationTemplatesService.importDrafts({ candidates: candidates!, dryRun: true, confirmExecution: false, targetEnvironment: env.trim() }),
    toastOnError: false,
    onSuccess: (r) => setPlan(r),
  });
  const run = useApiMutation({
    mutationFn: () => notificationTemplatesService.importDrafts({ candidates: candidates!, dryRun: false, confirmExecution: true, targetEnvironment: env.trim(), expectedPlanFingerprint: plan!.planFingerprint }),
    invalidate: [templateKeys.all],
    toastOnError: false,
    onSuccess: (r) => {
      setDone(r);
      toast.success(`${r.createdDraftVersions} draft version${r.createdDraftVersions === 1 ? "" : "s"} imported. Nothing was activated.`);
    },
  });

  const onFile = async (f: File | undefined) => {
    setError(null);
    setPlan(null);
    setDone(null);
    setCandidates(null);
    if (!f) return;
    setFileName(f.name);
    try {
      const text = await f.text();
      setCandidates(parseImportFile(text));
      const fileEnv = importFileEnvironment(text);
      if (fileEnv && !env.trim()) setEnv(fileEnv);
    } catch (e) {
      setError(e instanceof Error ? e.message : "This file couldn't be read.");
    }
  };

  const report = done ?? plan;
  const busy = dry.isPending || run.isPending;
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent
        size="xl"
        title="Import template drafts"
        description="Creates drafts only. Nothing is activated and no email is sent. Run a dry run first, review it, then import."
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
              {done ? "Close" : "Cancel"}
            </Button>
            {!done && (
              <Button variant="secondary" loading={dry.isPending} disabled={!candidates || !env.trim() || run.isPending} onClick={() => dry.mutate(undefined, { onError: (e) => setError(templateErrorMessage(e)) })}>
                {plan ? "Dry run again" : "Dry run"}
              </Button>
            )}
            {!done && (
              <Button
                loading={run.isPending}
                disabled={!plan?.planFingerprint || !env.trim() || !confirmed || dry.isPending}
                onClick={() =>
                  run.mutate(undefined, {
                    onError: (e) => {
                      setError(templateErrorMessage(e));
                      setPlan(null);
                    },
                  })
                }
              >
                Import drafts
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4">
          <FormError message={error} />
          <div>
            <Label htmlFor="import-file">Drafts file (JSON)</Label>
            <input id="import-file" type="file" accept="application/json,.json" className="mt-1 block text-sm" disabled={busy || !!done} onChange={(e) => void onFile(e.target.files?.[0])} />
            {candidates && (
              <p className="mt-1 text-xs text-muted-foreground">
                {fileName}: {candidates.length} template{candidates.length === 1 ? "" : "s"}
              </p>
            )}
          </div>
          <div>
            <Label htmlFor="import-env">Server environment name</Label>
            <Input
              id="import-env"
              className="mt-1"
              value={env}
              disabled={busy || !!done}
              onChange={(e) => {
                setEnv(e.target.value);
                setPlan(null);
              }}
              placeholder="e.g. Production"
              autoComplete="off"
            />
            <p className="mt-1 text-xs text-muted-foreground">Must match the server exactly, so drafts can't land on the wrong server. The dry run is tied to this name.</p>
          </div>
          {report && (
            <section aria-label={done ? "Import result" : "Dry run result"} className="space-y-3 rounded-md border border-border p-3">
              <p className="text-sm font-medium text-foreground">{done ? "Imported" : "Dry run: nothing has changed yet"}</p>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                {(
                  [
                    ["Templates", report.totalCandidates],
                    ["Valid", report.validCandidates],
                    ["Invalid", report.invalidCandidates],
                    ["New templates", report.createdTemplates],
                    ["New drafts", report.createdDraftVersions],
                    ["Already identical", report.identicalExisting],
                    ["Conflicts", report.conflicts],
                    ["Auth / invitation", report.authSensitiveCount],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-muted-foreground">{k}</dt>
                    <dd className="font-medium text-foreground">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-muted-foreground">
                Activated: {report.activationAuthorized ? "yes" : "no"} · Emails sent: {report.operationalEmailSends}
                {report.planFingerprint && (
                  <>
                    {" "}
                    · Plan <span className="font-mono">{report.planFingerprint.slice(0, 12)}…</span>
                  </>
                )}
              </p>
              <ul className="max-h-56 space-y-1 overflow-auto text-xs">
                {report.items.map((it) => (
                  <li key={`${it.templateCode}-${it.channel}`} className="flex flex-wrap items-center gap-2">
                    <span className="font-mono">{it.templateCode}</span>
                    <Badge tone={it.errorCode ? "danger" : /CONFLICT/i.test(importActionLabel(it.action)) ? "warning" : "neutral"}>{importActionLabel(it.action)}</Badge>
                    {it.errorCode && <span className="font-mono text-danger-soft-foreground">{it.errorCode}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {plan && !done && (
            <div className="space-y-3 rounded-md bg-surface-muted p-3">
              <label className="flex items-start gap-2 text-sm text-body">
                <Checkbox checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} aria-label="I reviewed the dry run" />
                <span>I reviewed the dry run. Import these drafts (they stay inactive).</span>
              </label>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
