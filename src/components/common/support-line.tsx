import { HeadsetIcon } from "@phosphor-icons/react";
import { CopyButton } from "@/components/common/copy-button";
import { SUPPORT_LINE } from "@/lib/support";

/** The support contact customers see, so staff give out the same details. */
export function SupportLine({ className }: { className?: string }) {
  return (
    <p className={`flex items-center gap-2 rounded-md bg-surface-muted px-3 py-2 text-xs text-muted-foreground ${className ?? ""}`} data-testid="support-line">
      <HeadsetIcon className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">Customer support contact: {SUPPORT_LINE}</span>
      <CopyButton value={SUPPORT_LINE} label="Copy support contact" />
    </p>
  );
}
