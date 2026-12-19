import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircleIcon, CircleIcon, CircleNotchIcon, MinusCircleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { getErrorMessage, isApiError } from "@/lib/api/errors";
import { adminListingsService } from "@/services/admin-listings.service";
import type { AdminBulkModerationOutcome, AdminBulkPublishOutcome } from "@/api/types/admin-listing-edit";
import { newId } from "@/lib/utils/id";
import { cn } from "@/lib/utils/cn";
import { listingKeys } from "./queries";
import { errorHint } from "./shared";

/**
 * Fast approval / rejection / publication for many listings.
 * Approve, reject and request-changes use one POST /api/v1/admin/listings/moderation/bulk-decide per 1000 listings
 * (FE18-01, LC10): the server decides each row and returns per-row outcomes; failed rows stay visible.
 * Publish uses one POST /api/v1/admin/listings/moderation/bulk-publish per 1000 listings (FE19-08): approved, unpublished
 * versions only; the server runs every publication gate per row and returns the blockers. Nothing is approved by publishing.
 */
export const BULK_DECIDE_LIMIT = 1000;

/** Server outcome → row text. */
export function moderationRowState(o: AdminBulkModerationOutcome, action: "APPROVE" | "REJECT" | "REQUEST_CHANGES", publishRequested: boolean): RowState {
  if (o.outcome === "failed") return { status: "failed", text: o.message || o.code || "Failed." };
  if (o.outcome === "skipped") return { status: "skipped", text: o.message || o.code || "Skipped." };
  if (action === "REJECT") return { status: "done", text: "Rejected." };
  if (action === "REQUEST_CHANGES") return { status: "done", text: "Returned to the seller for changes." };
  if (o.published) return { status: "done", text: "Approved and published." };
  if (publishRequested && o.publicationBlockers?.length) return { status: "done", text: `Approved, not published: ${o.publicationBlockers[0]}.` };
  return { status: "done", text: o.publicationEligible ? "Approved, ready to publish." : o.publicationBlockers?.[0] ? `Approved. ${o.publicationBlockers[0]}` : "Approved." };
}
export interface BulkTarget {
  listingId: string;
  versionId: string;
  title: string;
  requiresPhysicalInspection: boolean;
  /** Listing row version when the list has it; the server rejects the row with VERSION_CONFLICT if it changed. */
  rowVersion?: string | null;
}

export type BulkMode = "approve" | "publish" | "reject";
type Mode = BulkMode;
type RejectDecision = "REJECT" | "REQUEST_CHANGES";
export type RowState = { status: "waiting" | "running" | "done" | "skipped" | "failed"; text?: string };

/** FE19-08 row outcome → row text. Blockers come from the server; nothing is decided here. */
export function publishRowState(o: AdminBulkPublishOutcome): RowState {
  if (o.published || o.outcome === "done") return { status: "done", text: "Published." };
  const blockers = o.publicationBlockers?.filter(Boolean) ?? [];
  if (o.code === "VERSION_CONFLICT") return { status: "failed", text: "Changed since you selected it. Refresh the list, check it and publish again." };
  if (o.code === "LISTING_NOT_FOUND") return { status: "failed", text: "Listing not found. It may have been removed." };
  if (o.code === "INVALID_ITEM_REFERENCE") return { status: "failed", text: "This row has no valid listing or version reference." };
  if (o.code === "PUBLICATION_BLOCKED" || blockers.length) return { status: o.outcome === "failed" ? "failed" : "skipped", text: `Not published: ${blockers.length ? blockers.join("; ") : o.message || "a publication check failed"}.` };
  return { status: o.outcome === "skipped" ? "skipped" : "failed", text: o.message || o.code || "Not published." };
}

/** Whole-request errors from bulk-publish. `retry` = the outcome is unknown, so the same request (same key) may be sent again. */
const PUBLISH_REQUEST_ERRORS: Record<string, { text: string; retry: boolean }> = {
  IDEMPOTENCY_KEY_REQUIRED: { text: "The request was missing its idempotency key. Close and try again.", retry: false },
  INVALID_BULK_ITEM_COUNT: { text: "Select between 1 and 1000 listings.", retry: false },
  IDEMPOTENCY_KEY_CONFLICT: { text: "This request key was already used for a different selection. Close, refresh and select again.", retry: false },
  IDEMPOTENCY_REQUEST_IN_PROGRESS: { text: "This publish request is still being processed. Wait a moment, then retry to see its result.", retry: true },
  PUBLICATION_SERVICE_UNAVAILABLE: { text: "The publication service is unavailable. Nothing was published by this request; retry later.", retry: true },
};
export function publishRequestError(e: unknown): { text: string; retry: boolean } {
  if (isApiError(e)) {
    if (e.code && PUBLISH_REQUEST_ERRORS[e.code]) return PUBLISH_REQUEST_ERRORS[e.code];
    if (e.status === 403) return { text: "You don't have permission to publish listings (catalog:listings:publish).", retry: false };
    const ref = e.traceId || e.correlationId || e.requestId;
    const text = `${errorHint(e) ?? getErrorMessage(e)}${ref ? ` (ref ${ref})` : ""}`;
    return { text, retry: e.kind === "network" || e.kind === "timeout" || e.kind === "server" || e.kind === "unavailable" };
  }
  return { text: getErrorMessage(e), retry: true };
}

export function BulkModerationDialog({
  mode,
  targets,
  open,
  onOpenChange,
  canPublish,
  onFinished,
}: {
  mode: Mode;
  targets: BulkTarget[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** catalog:listings:publish — offered as "also publish" after approval. */
  canPublish: boolean;
  /** Called with the listings that were not completed (failed, skipped or not confirmed) so they stay selected. */
  onFinished: (notDone: BulkTarget[]) => void;
}) {
  const qc = useQueryClient();
  const [alsoPublish, setAlsoPublish] = React.useState(canPublish);
  const [decision, setDecision] = React.useState<RejectDecision>("REJECT");
  const [reason, setReason] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const reasonMissing = mode === "reject" && !reason.trim();
  const [rows, setRowState] = React.useState<Record<string, RowState>>({});
  const rowsRef = React.useRef<Record<string, RowState>>({});
  const setRows = (next: Record<string, RowState> | ((r: Record<string, RowState>) => Record<string, RowState>)) => {
    rowsRef.current = typeof next === "function" ? next(rowsRef.current) : next;
    setRowState(rowsRef.current);
  };
  const [phase, setPhase] = React.useState<"confirm" | "running" | "finished">("confirm");
  /** One key per chunk, kept for the life of the dialog so a retry of the same decision is not applied twice. */
  const keys = React.useRef<string[]>([]);
  // The selection behind `targets` is cleared when the run ends; keep the list this dialog was opened with.
  const [list, setList] = React.useState<BulkTarget[]>(targets);
  /** Publish chunks whose result is unknown (network / 5xx / in progress): retried with the SAME key and payload only. */
  const [uncertain, setUncertain] = React.useState<number[]>([]);

  React.useEffect(() => {
    if (!open) return;
    setList(targets);
    setRows({});
    setPhase("confirm");
    setAlsoPublish(canPublish);
    setDecision("REJECT");
    setReason("");
    setNotes("");
    keys.current = [];
    setUncertain([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- snapshot only when the dialog opens
  }, [open, canPublish]);

  const inspection = list.filter((t) => t.requiresPhysicalInspection).length;

  const runBulk = async () => {
    const action = mode === "approve" ? "APPROVE" : decision;
    const publish = mode === "approve" && alsoPublish && canPublish;
    for (let i = 0, c = 0; i < list.length; i += BULK_DECIDE_LIMIT, c++) {
      const chunk = list.slice(i, i + BULK_DECIDE_LIMIT);
      setRows((r) => ({ ...r, ...Object.fromEntries(chunk.map((t) => [t.versionId, { status: "running" } as RowState])) }));
      keys.current[c] ??= `admin_lst_bulk_${action.toLowerCase()}_${newId()}`;
      try {
        const res = await adminListingsService.bulkDecide(
          {
            action,
            reason: mode === "reject" ? reason.trim() : null,
            notes: mode === "reject" ? notes.trim() || null : null,
            publishIfEligible: publish,
            items: chunk.map((t) => ({ listingId: t.listingId, versionId: t.versionId })),
          },
          keys.current[c],
        );
        const byVersion = new Map(res.items.map((o) => [o.versionId ?? o.listingId, o]));
        setRows((r) => {
          const next = { ...r };
          for (const t of chunk) {
            const o = byVersion.get(t.versionId) ?? res.items.find((x) => x.listingId === t.listingId);
            next[t.versionId] = o ? moderationRowState(o, action, publish) : { status: "failed", text: "No result returned for this listing. Refresh and check it." };
          }
          return next;
        });
      } catch (e) {
        const text = errorHint(e) ?? getErrorMessage(e);
        setRows((r) => ({ ...r, ...Object.fromEntries(chunk.map((t) => [t.versionId, { status: "failed", text } as RowState])) }));
      }
    }
  };

  const runPublish = async (only?: number[]) => {
    const unknown: number[] = [];
    for (let i = 0, c = 0; i < list.length; i += BULK_DECIDE_LIMIT, c++) {
      if (only && !only.includes(c)) continue;
      const chunk = list.slice(i, i + BULK_DECIDE_LIMIT);
      setRows((r) => ({ ...r, ...Object.fromEntries(chunk.map((t) => [t.versionId, { status: "running" } as RowState])) }));
      keys.current[c] ??= `admin_lst_bulk_publish_${newId()}`;
      try {
        const res = await adminListingsService.bulkPublish(
          { items: chunk.map((t) => ({ listingId: t.listingId, versionId: t.versionId, ...(t.rowVersion ? { rowVersion: t.rowVersion } : {}) })) },
          keys.current[c],
        );
        setRows((r) => {
          const next = { ...r };
          for (const t of chunk) {
            const o = res.items.find((x) => x.versionId === t.versionId) ?? res.items.find((x) => x.listingId === t.listingId);
            next[t.versionId] = o ? publishRowState(o) : { status: "failed", text: "No result returned for this listing. Refresh and check it." };
          }
          return next;
        });
      } catch (e) {
        const { text, retry } = publishRequestError(e);
        if (retry) unknown.push(c);
        setRows((r) => ({ ...r, ...Object.fromEntries(chunk.map((t) => [t.versionId, { status: "failed", text } as RowState])) }));
      }
    }
    setUncertain(unknown);
    return unknown;
  };

  const finish = async (states: () => Record<string, RowState>) => {
    await qc.invalidateQueries({ queryKey: listingKeys.all });
    await qc.invalidateQueries({ queryKey: ["inspections"] });
    setPhase("finished");
    const st = states();
    onFinished(list.filter((t) => st[t.versionId]?.status !== "done"));
  };

  const retryUncertain = async () => {
    setPhase("running");
    await runPublish(uncertain);
    await finish(() => rowsRef.current);
  };

  const run = async () => {
    setPhase("running");
    if (mode === "publish") await runPublish();
    else await runBulk();
    await finish(() => rowsRef.current);
  };

  const done = Object.values(rows).filter((r) => r.status === "done").length;
  const failed = Object.values(rows).filter((r) => r.status === "failed").length;
  const skipped = Object.values(rows).filter((r) => r.status === "skipped").length;
  const verb = mode === "approve" ? "Approve" : mode === "publish" ? "Publish" : decision === "REJECT" ? "Reject" : "Request changes for";

  return (
    <Dialog open={open} onOpenChange={(o) => phase !== "running" && onOpenChange(o)}>
      <DialogContent
        size="lg"
        title={`${verb} ${list.length} listing${list.length === 1 ? "" : "s"}`}
        description={
          mode === "reject"
            ? "Every selected listing gets the same decision in one request. The server checks each one; listings that changed meanwhile are reported below."
            : mode === "approve"
            ? "All selected listings are approved in one request. The server checks each one and reports any it couldn't approve or publish."
            : "All selected listings are sent in one request. Only approved, unpublished versions are published; the server checks every publication gate and reports the blockers for any it couldn't publish."
        }
        footer={
          phase === "confirm" ? (
            <>
              <Button variant="secondary" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button variant={mode === "reject" ? "danger" : "primary"} onClick={() => void run()} disabled={!list.length || reasonMissing}>
                {verb} {list.length}
              </Button>
            </>
          ) : phase === "running" ? (
            <Button variant="secondary" disabled>
              Working…
            </Button>
          ) : (
            <>
              {mode === "publish" && uncertain.length > 0 && (
                <Button variant="secondary" onClick={() => void retryUncertain()} data-testid="bulk-publish-retry">
                  Retry the same request
                </Button>
              )}
              <Button onClick={() => onOpenChange(false)}>Close</Button>
            </>
          )
        }
      >
        {phase === "confirm" && mode === "reject" && (
          <div className="mb-3 space-y-3 text-sm">
            <fieldset className="space-y-2">
              <legend className="mb-1 font-medium text-foreground">Decision</legend>
              <label className="flex items-start gap-2">
                <input type="radio" name="bulk-decision" className="mt-0.5 size-4" checked={decision === "REJECT"} onChange={() => setDecision("REJECT")} />
                <span>
                  <span className="font-medium text-foreground">Reject</span> <span className="text-muted-foreground">Final. The seller can't resubmit these versions.</span>
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input type="radio" name="bulk-decision" className="mt-0.5 size-4" checked={decision === "REQUEST_CHANGES"} onChange={() => setDecision("REQUEST_CHANGES")} />
                <span>
                  <span className="font-medium text-foreground">Request changes</span> <span className="text-muted-foreground">Returned to the seller to fix (e.g. wrong category or description) and resubmit.</span>
                </span>
              </label>
            </fieldset>
            <label className="block">
              <span className="mb-1 block font-medium text-foreground">
                Reason code <span className="text-danger">*</span>
              </span>
              <Input value={reason} maxLength={100} autoComplete="off" onChange={(e) => setReason(e.target.value)} aria-describedby="bulk-reason-hint" />
              <span id="bulk-reason-hint" className="mt-1 block text-xs text-muted-foreground">Free text, e.g. WRONG_CATEGORY, MISSING_IMAGES or PROHIBITED_ITEM.</span>
            </label>
            <label className="block">
              <span className="mb-1 block font-medium text-foreground">Notes to seller</span>
              <Textarea rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
              <span className="mt-1 block text-xs text-muted-foreground">Visible to every seller in this batch.</span>
            </label>
          </div>
        )}

        {phase === "confirm" && mode !== "reject" && (
          <div className="space-y-3 text-sm">
            {mode === "approve" && inspection > 0 && (
              <p className="rounded-sm border border-border bg-surface-muted p-3">
                {inspection} of these {inspection === 1 ? "is in a category that needs" : "are in categories that need"} a physical inspection. {inspection === 1 ? "It" : "They"} will be sent for inspection. To waive an inspection, open the listing and decide it on its own.
              </p>
            )}
            {mode === "approve" && canPublish && (
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5 size-4" checked={alsoPublish} onChange={(e) => setAlsoPublish(e.target.checked)} />
                <span>Also publish each listing that's approved without inspection (it must still pass the publication checks).</span>
              </label>
            )}
          </div>
        )}

        {phase !== "confirm" && (
          <p className="mb-3 text-sm text-foreground" role="status" aria-live="polite">
            {phase === "running" ? `Working… ${done + failed + skipped} of ${list.length}` : `Finished: ${done} done${skipped ? `, ${skipped} skipped` : ""}${failed ? `, ${failed} failed` : ""}.`}
            {phase === "finished" && mode === "publish" && uncertain.length > 0 && " Some results are unknown; retry the same request to get them. Listings already published are not published twice."}
            {phase === "finished" && done < list.length && " Listings that weren't completed stay selected."}
          </p>
        )}

        <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-sm border border-border text-sm" aria-label="Listings">
          {list.map((t) => {
            const r = rows[t.versionId] ?? { status: "waiting" };
            const Icon = r.status === "running" ? CircleNotchIcon : r.status === "done" ? CheckCircleIcon : r.status === "failed" ? WarningCircleIcon : r.status === "skipped" ? MinusCircleIcon : CircleIcon;
            return (
              <li key={t.versionId} className="flex items-start gap-2 px-3 py-2">
                <Icon
                  weight={r.status === "done" || r.status === "failed" ? "fill" : "regular"}
                  className={cn("mt-0.5 size-4 shrink-0", r.status === "running" && "animate-spin", r.status === "done" && "text-success", r.status === "failed" && "text-danger", (r.status === "waiting" || r.status === "skipped") && "text-muted-foreground")}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">{t.title || "Untitled listing"}</span>
                  {r.text && <span className={cn("block text-xs", r.status === "failed" ? "text-danger" : "text-muted-foreground")}>{r.text}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
