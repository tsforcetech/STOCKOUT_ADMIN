import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PencilSimpleIcon, ReceiptIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge, Skeleton, Switch } from "@/components/ui/misc";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { ErrorState } from "@/components/feedback/states";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { getErrorMessage, isApiError } from "@/lib/api/errors";
import { setVatEnabled } from "@/lib/tax";
import { platformService } from "@/services/platform.service";
import { formatUtcDateTime } from "@/features/team/utc";
import type { AdminTaxSettings, TaxSettingsErrorCode, UpdateTaxSettingsRequest } from "@/api/types/tax-settings";
import { settingsKeys, useTaxSettingsQuery } from "./queries";

const TAX_MESSAGES: Record<TaxSettingsErrorCode, string> = {
  SETTING_NOT_FOUND: "Tax settings were not found on the server.",
  TAX_CONFIGURATION_INVALID: "These tax settings are not valid. Check the rate and try again.",
  TAX_TRN_INVALID: "The tax registration number (TRN) is not valid.",
  TAX_EFFECTIVE_DATE_REQUIRED: "Choose the date VAT starts from.",
  VERSION_CONFLICT: "Someone else changed the tax settings since you opened them. The latest values have been reloaded — review them and try again.",
};

export function taxErrorMessage(err: unknown): string {
  const code = isApiError(err) ? err.code : undefined;
  return (code && TAX_MESSAGES[code as TaxSettingsErrorCode]) || getErrorMessage(err);
}

/** "2026-12-19T08:00:00Z" → value for <input type="datetime-local"> in the viewer's time zone. */
function toLocalInput(utc: string | null): string {
  if (!utc) return "";
  const d = new Date(utc);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * FE18-07 / TX01: platform VAT switch, rate, StockOut TRN and effective date.
 * The applied rate on new orders is zero while VAT is off, whatever the configured rate. Existing orders keep their own
 * tax snapshot; changing this never recalculates them.
 */
export function TaxSettingsCard({ canUpdate }: { canUpdate: boolean }) {
  const q = useTaxSettingsQuery();
  const [editing, setEditing] = React.useState(false);
  const d = q.data;

  React.useEffect(() => {
    if (d) setVatEnabled(d.vatEnabled);
  }, [d]);

  return (
    <section className="overflow-hidden rounded-xl bg-surface" aria-label="Tax (VAT)" data-testid="tax-settings-card">
      <header className="flex items-center gap-3 border-b border-border px-5 py-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-ink text-ink-foreground">
          <ReceiptIcon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-lg font-bold leading-6 text-foreground">Tax (VAT)</h2>
          <p className="text-xs text-muted-foreground">Applies to new orders only. Existing orders and invoices keep the tax they were placed with.</p>
        </div>
        {canUpdate && d && (
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            <PencilSimpleIcon /> Edit
          </Button>
        )}
      </header>
      {q.isLoading && (
        <div className="space-y-2 p-5" aria-hidden>
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      )}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load tax settings" />}
      {d && (
        <dl className="grid gap-x-6 gap-y-3 p-5 text-sm sm:grid-cols-2">
          <Row label="VAT">
            {d.vatEnabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}
            {d.vatEnabled !== d.effectiveVatEnabled && <span className="ml-2 text-xs text-muted-foreground">{d.effectiveVatEnabled ? "Applied now" : "Not applied yet"}</span>}
          </Row>
          <Row label="Rate">
            <span className="tabular-nums">{d.vatRatePercent}%</span>
            {!d.effectiveVatEnabled && <span className="ml-2 text-xs text-muted-foreground">(0% applied while VAT is off)</span>}
          </Row>
          <Row label="StockOut TRN">{d.stockoutTrn ? <span className="font-mono">{d.stockoutTrn}</span> : <span className="text-muted-foreground">Not set</span>}</Row>
          <Row label="VAT starts">{formatUtcDateTime(d.vatEffectiveFromUtc, "Not set")}</Row>
          <Row label="Last changed">
            {formatUtcDateTime(d.updatedAtUtc, "Never")} <span className="text-xs text-muted-foreground">· version {d.version}</span>
          </Row>
        </dl>
      )}
      {d && editing && <TaxEditDialog current={d} onClose={() => setEditing(false)} />}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-foreground">{children}</dd>
    </div>
  );
}

export function TaxEditDialog({ current, onClose }: { current: AdminTaxSettings; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [vatOn, setVatOn] = React.useState(current.vatEnabled);
  const [rate, setRate] = React.useState(String(current.vatRatePercent));
  const [trn, setTrn] = React.useState(current.stockoutTrn ?? "");
  const [from, setFrom] = React.useState(toLocalInput(current.vatEffectiveFromUtc));
  const [confirming, setConfirming] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const rateNum = Number(rate);
  const rateError = rate.trim() === "" || !Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100 ? "Enter a rate from 0 to 100." : null;
  const trnError = trn.length > 64 ? "TRN can be at most 64 characters." : null;
  const fromError = vatOn && !from ? "Choose the date VAT starts from." : null;
  const invalid = rateError ?? trnError ?? fromError;

  const body = (): UpdateTaxSettingsRequest => ({
    vatEnabled: vatOn,
    vatRatePercent: rateNum,
    stockoutTrn: trn.trim() || null,
    vatEffectiveFromUtc: from ? new Date(from).toISOString() : null,
    expectedVersion: current.version,
  });

  const save = useApiMutation({
    mutationFn: (b: UpdateTaxSettingsRequest) => platformService.updateTaxSettings(b),
    invalidate: [settingsKeys.tax],
    toastOnError: false,
    successMessage: "Tax settings saved.",
    onSuccess: (d) => {
      setVatEnabled(d.vatEnabled);
      onClose();
    },
  });

  const submit = () =>
    save.mutate(body(), {
      onError: (err) => {
        setConfirming(false);
        setError(taxErrorMessage(err));
        if (isApiError(err) && (err.code === "VERSION_CONFLICT" || err.status === 409)) {
          void queryClient.invalidateQueries({ queryKey: settingsKeys.tax });
          onClose();
        }
      },
    });

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent
        title="Edit tax settings"
        description="These settings apply to new orders. Orders already placed keep their tax."
        footer={
          <>
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button variant="action" disabled={!!invalid} onClick={() => setConfirming(true)}>
              Review and save
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <label className="flex items-center justify-between gap-4">
            <span>
              <span className="block font-medium text-foreground">Charge VAT on new orders</span>
              <span className="text-xs text-muted-foreground">Only turn on once StockOut is VAT registered.</span>
            </span>
            <Switch checked={vatOn} onCheckedChange={setVatOn} aria-label="Charge VAT on new orders" />
          </label>
          <div>
            <Label htmlFor="tax-rate">VAT rate (%)</Label>
            <Input id="tax-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} aria-invalid={!!rateError} className="mt-1 w-32 text-right font-mono" />
            {rateError && <p className="mt-1 text-xs text-danger-soft-foreground">{rateError}</p>}
          </div>
          <div>
            <Label htmlFor="tax-trn">StockOut TRN</Label>
            <Input id="tax-trn" value={trn} maxLength={64} onChange={(e) => setTrn(e.target.value)} aria-invalid={!!trnError} className="mt-1 font-mono" />
          </div>
          <div>
            <Label htmlFor="tax-from">VAT starts (your local time)</Label>
            <Input id="tax-from" type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} aria-invalid={!!fromError} className="mt-1" />
            {fromError && <p className="mt-1 text-xs text-danger-soft-foreground">{fromError}</p>}
          </div>
          {error && (
            <p role="alert" className="text-sm text-danger-soft-foreground">
              {error}
            </p>
          )}
        </div>
      </DialogContent>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="primary"
        title="Save tax settings?"
        description={
          vatOn
            ? `New orders will charge ${rateNum}% VAT from ${from ? new Date(from).toLocaleString() : "the start date"}. Invoices will become tax invoices with the StockOut TRN.`
            : "New orders will not charge VAT. Invoices will be commercial invoices without a TRN."
        }
        confirmLabel="Save"
        loading={save.isPending}
        onConfirm={submit}
      />
    </Dialog>
  );
}
