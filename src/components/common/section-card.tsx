import type * as React from "react";
import { ArrowsClockwiseIcon, XIcon } from "@phosphor-icons/react";
import { Tooltip } from "@/components/ui/misc";
import { cn } from "@/lib/utils/cn";

/** Figma main content card: white, 24px radius, 24px padding. */
export function SectionCard({ className, children }: { className?: string; children: React.ReactNode }) {
  return <section className={cn("min-w-0 rounded-xl bg-surface p-4 sm:p-6", className)}>{children}</section>;
}

/** On phones, dropdown filters in a toolbar share the row evenly instead of keeping their fixed desktop widths. */
const COMBOBOX_GROW = "[&>[role=combobox]]:max-sm:w-auto! [&>[role=combobox]]:max-sm:min-w-36 [&>[role=combobox]]:max-sm:flex-1";

/** Toolbar row above a table: search on the left, filters/actions on the right. */
export function Toolbar({ left, right, className }: { left?: React.ReactNode; right?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between", className)}>
      <div className={cn("flex min-w-0 flex-1 flex-wrap items-center gap-2", COMBOBOX_GROW)}>{left}</div>
      {right && <div className={cn("flex flex-wrap items-center gap-2", COMBOBOX_GROW)}>{right}</div>}
    </div>
  );
}

/** Figma refresh icon button (square, bordered). */
export function RefreshButton({ onClick, spinning, label = "Refresh", className }: { onClick: () => void; spinning?: boolean; label?: string; className?: string }) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className={cn("flex size-[38px] shrink-0 cursor-pointer items-center justify-center rounded-md border border-secondary-border bg-surface text-foreground transition-colors hover:bg-surface-muted", className)}
      >
        <ArrowsClockwiseIcon className={cn("size-[18px]", spinning && "animate-spin")} />
      </button>
    </Tooltip>
  );
}

/** Figma row action: 28px bordered square icon button with tooltip. */
export function RowAction({ label, onClick, children, tone, disabled }: { label: string; onClick: () => void; children: React.ReactNode; tone?: "danger" | "success"; disabled?: boolean }) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        className={cn(
          "flex size-7 cursor-pointer items-center justify-center rounded-sm border border-secondary-border bg-surface text-foreground transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40 [&_svg]:size-4",
          tone === "danger" && "hover:border-danger hover:bg-danger-soft hover:text-danger",
          tone === "success" && "hover:border-action-border hover:bg-action hover:text-action-foreground",
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/**
 * Bulk-action bar: a floating dark pill pinned to the bottom of the viewport while rows are selected, so the actions
 * stay in reach while the admin scrolls and ticks more rows. Shows the count, an optional "select all", the actions
 * and a clear button.
 */
export function BulkBar({
  count,
  total,
  children,
  onClear,
  noun = "items",
  onSelectAll,
}: {
  count: number;
  total: number;
  children: React.ReactNode;
  onClear: () => void;
  noun?: string;
  onSelectAll?: () => void;
}) {
  if (count === 0) return null;
  return (
    <div className="pointer-events-none sticky bottom-4 z-30 mt-4 flex justify-center px-2" role="region" aria-label="Bulk actions">
      <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-ink py-2 pl-2 pr-2 text-sm text-white shadow-[0_12px_32px_-8px_rgba(0,0,0,0.45)] ring-1 ring-white/10 sm:flex-nowrap">
        <div className="flex items-center gap-2.5 pl-1">
          <span className="grid h-8 min-w-8 place-items-center rounded-xl bg-action px-2 font-heading text-sm font-bold tabular-nums text-action-foreground" aria-hidden>
            {count}
          </span>
          <p className="whitespace-nowrap leading-tight">
            <span className="sr-only">{count} </span>
            <span className="font-medium">{noun} selected</span>
            <span className="text-white/55"> of {total}</span>
          </p>
          {onSelectAll && count < total && (
            <button type="button" onClick={onSelectAll} className="cursor-pointer whitespace-nowrap text-action underline-offset-2 hover:underline">
              Select all {total}
            </button>
          )}
        </div>
        <span className="hidden h-6 w-px bg-white/15 sm:block" aria-hidden />
        <div className="flex flex-wrap items-center gap-1.5">
          {children}
          <button
            type="button"
            onClick={onClear}
            aria-label="Cancel"
            title="Clear selection"
            className="grid size-8 cursor-pointer place-items-center rounded-xl text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            <XIcon className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}

export function BulkButton({
  children,
  onClick,
  disabled,
  icon,
  tone = "default",
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  icon?: React.ReactNode;
  tone?: "primary" | "default" | "danger";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4",
        tone === "primary" && "bg-action text-action-foreground hover:bg-action-hover",
        tone === "default" && "bg-white/10 text-white hover:bg-white/20",
        tone === "danger" && "bg-white/10 text-red-300 hover:bg-red-500/20 hover:text-red-200",
      )}
    >
      {icon}
      {children}
    </button>
  );
}
