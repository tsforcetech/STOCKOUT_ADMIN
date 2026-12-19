import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircleIcon, CircleIcon, CircleNotchIcon, MinusCircleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/api/errors";
import { moderationService } from "@/services/moderation.service";
import { adminListingsService } from "@/services/admin-listings.service";
import type { AdminBulkModerationOutcome } from "@/api/types/admin-listing-edit";
import { newId } from "@/lib/utils/id";
import { cn } from "@/lib/utils/cn";
import { listingKeys } from "./queries";
import { errorHint } from "./shared";

/**
 * Fast approval / rejection / publication for many listings.
 * Approve, reject and request-changes use one POST /api/v1/admin/listings/moderation/bulk-decide per 1000 listings
 * (FE18-01, LC10): the server decides each row and returns per-row outcomes; failed rows stay visible.
 * Publish-only has no bulk endpoint, so it still uses the single-listing calls, one at a time.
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
}

export type BulkMode = "approve" | "publish" | "reject";
type Mode = BulkMode;
type RejectDecision = "REJECT" | "REQUEST_CHANGES";
export type RowState = { status: "waiting" | "running" | "done" | "skipped" | "failed"; text?: string };

async function publishOne(t: BulkTarget): Promise<RowState> {
  const detail = await moderationService.detail(t.listingId, t.versionId);
  const c = detail.candidateVersion;
  if (c.versionStatus !== "APPROVED") return { status: "skipped", text: `Not ready to publish (${c.versionStatus.toLowerCase().replace(/_/g, " ")}).` };
  const elig = await moderationService.eligibility(t.listingId, t.versionId);
  if (!elig.isEligible) return { status: "skipped", text: elig.blockers[0] ?? "A publication check failed." };
  await moderationService.publish(t.listingId, t.versionId, c.listingRowVersion);
  return { status: "done", text: "Published." };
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
  onFinished: () => void;
}) {
  const qc = useQueryClient();
  const [alsoPublish, setAlsoPublish] = React.useState(canPublish);
  const [decision, setDecision] = React.useState<RejectDecision>("REJECT");
  const [reason, setReason] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const reasonMissing = mode === "reject" && !reason.trim();
  const [rows, setRows] = React.useState<Record<string, RowState>>({});
  const [phase, setPhase] = React.useState<"confirm" | "running" | "finished">("confirm");
  const stop = React.useRef(false);
  /** One key per chunk, kept for the life of the dialog so a retry of the same decision is not applied twice. */
  const keys = React.useRef<string[]>([]);
  // The selection behind `targets` is cleared when the run ends; keep the list this dialog was opened with.
  const [list, setList] = React.useState<BulkTarget[]>(targets);

  React.useEffect(() => {
    if (!open) return;
    setList(targets);
    setRows({});
    setPhase("confirm");
    setAlsoPublish(canPublish);
    setDecision("REJECT");
    setReason("");
    setNotes("");
    stop.current = false;
    keys.current = [];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- snapshot only when the dialog opens
  }, [open, canPublish]);

  const inspection = list.filter((t) => t.requiresPhysicalInspection).length;

  const runBulk = async () => {
    const action = mode === "approve" ? "APPROVE" : decision;
    const publish = mode === "approve" && alsoPublish && canPublish;
    for (let i = 0, c = 0; i < list.length; i += BULK_DECIDE_LIMIT, c++) {
      const chunk = list.slice(i, i + BULK_DECIDE_LIMIT);
      if (stop.current) {
        setRows((r) => ({ ...r, ...Object.fromEntries(chunk.map((t) => [t.versionId, { status: "skipped", text: "Stopped before this one." } as RowState])) }));
        continue;
      }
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

  const run = async () => {
    setPhase("running");
    stop.current = false;
    if (mode !== "publish") {
      await runBulk();
      await qc.invalidateQueries({ queryKey: listingKeys.all });
      await qc.invalidateQueries({ queryKey: ["inspections"] });
      setPhase("finished");
      onFinished();
      return;
    }
    for (const t of list) {
      if (stop.current) {
        setRows((r) => ({ ...r, [t.versionId]: { status: "skipped", text: "Stopped before this one." } }));
        continue;
      }
      setRows((r) => ({ ...r, [t.versionId]: { status: "running" } }));
      let result: RowState;
      try {
        result = await publishOne(t);
      } catch (e) {
        result = { status: "failed", text: errorHint(e) ?? getErrorMessage(e) };
      }
      setRows((r) => ({ ...r, [t.versionId]: result }));
    }
    await qc.invalidateQueries({ queryKey: listingKeys.all });
    await qc.invalidateQueries({ queryKey: ["inspections"] });
    setPhase("finished");
    onFinished();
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
            : "Each listing is checked against the publication gates and published, one at a time. Listings that fail a check are skipped and listed below."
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
            mode === "publish" ? (
              <Button variant="secondary" onClick={() => (stop.current = true)}>
                Stop after the current listing
              </Button>
            ) : (
              <Button variant="secondary" disabled>
                Working…
              </Button>
            )
          ) : (
            <Button onClick={() => onOpenChange(false)}>Close</Button>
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
