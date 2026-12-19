import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { RulerIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ErrorState } from "@/components/feedback/states";
import { Skeleton } from "@/components/ui/misc";
import { formatNumber } from "@/lib/utils/format";
import { adminListingsService } from "@/services/admin-listings.service";

interface PrecisionItem {
  listingId: string;
  listingVersionId?: string | null;
  field: string;
  beforeValue: number;
  afterValue: number;
  allowedPrecision: number;
}

/**
 * FE18-01 LC12: read-only report of listings whose quantities have more decimals than their unit allows
 * (GET /api/v1/admin/listings/precision-corrections/preview). Nothing is changed from here.
 */
export function PrecisionCheckButton({ className }: { className?: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="secondary" className={className} onClick={() => setOpen(true)}>
        <RulerIcon className="size-5" /> Unit precision check
      </Button>
      {open && <PrecisionCheckDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function PrecisionCheckDialog({ onClose }: { onClose: () => void }) {
  const q = useQuery({ queryKey: ["admin", "listings", "precision-preview"], queryFn: ({ signal }) => adminListingsService.precisionPreview(signal), staleTime: 0 });
  const items = (q.data?.items ?? []) as unknown as PrecisionItem[];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" title="Unit precision check" description="Quantities stored with more decimals than their unit allows. This is a read-only report; nothing is changed.">
        {q.isLoading && <Skeleton className="h-20 w-full" />}
        {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't run the check" />}
        {q.data && (
          <div className="space-y-3 text-sm">
            <p data-testid="precision-summary">
              {formatNumber(q.data.totalInspected)} listing{q.data.totalInspected === 1 ? "" : "s"} checked · {formatNumber(q.data.affectedCount)} need{q.data.affectedCount === 1 ? "s" : ""} a correction.
            </p>
            {items.length > 0 && (
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full text-left text-sm" aria-label="Precision corrections">
                  <thead className="bg-surface-muted text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Listing</th>
                      <th className="px-3 py-2">Field</th>
                      <th className="px-3 py-2 text-right">Stored</th>
                      <th className="px-3 py-2 text-right">Would become</th>
                      <th className="px-3 py-2 text-right">Decimals allowed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {items.map((it) => (
                      <tr key={`${it.listingId}-${it.field}`}>
                        <td className="px-3 py-2 font-mono text-xs">{it.listingId}</td>
                        <td className="px-3 py-2">{it.field}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{String(it.beforeValue)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{String(it.afterValue)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{it.allowedPrecision}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
