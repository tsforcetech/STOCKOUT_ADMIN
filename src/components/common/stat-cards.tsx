import type * as React from "react";
import { Link } from "react-router";
import { Skeleton } from "@/components/ui/misc";
import { cn } from "@/lib/utils/cn";

export interface StatItem {
  label: string;
  value: React.ReactNode;
  /** Secondary line under the value. Must describe real data — never a fabricated trend. */
  hint?: React.ReactNode;
  hintTone?: "muted" | "success" | "danger";
  icon?: React.ReactNode;
  loading?: boolean;
  /** Shown instead of the value when this metric failed to load or is not permitted. */
  unavailable?: string;
  /** Makes the card a button that applies the matching filter on this page. */
  onClick?: () => void;
  /** Makes the card a link to the list behind the count (another page, or this page with a filter). */
  to?: string;
  /** The card's filter is the one currently applied. */
  active?: boolean;
}

const CARD = "flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface-muted p-3 text-left sm:gap-3 sm:p-4";
const ACTION =
  "cursor-pointer transition-colors hover:border-primary/60 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

function Body({ item }: { item: StatItem }) {
  return (
    <>
      <div className="flex items-start gap-2">
        <p className="line-clamp-2 min-w-0 flex-1 text-sm leading-5 text-foreground">{item.label}</p>
        {item.icon && <span className="shrink-0 text-foreground [&_svg]:size-5">{item.icon}</span>}
      </div>
      <div className="flex flex-col gap-1">
        {item.loading ? (
          <Skeleton className="h-8 w-20 sm:h-10 sm:w-24" />
        ) : item.unavailable ? (
          <p className="font-heading text-[26px] font-bold leading-8 text-muted-foreground sm:text-[32px] sm:leading-10" title={item.unavailable}>
            —
          </p>
        ) : (
          <p className="truncate font-heading text-[26px] font-bold leading-8 text-foreground sm:text-[32px] sm:leading-10">{item.value}</p>
        )}
        <p
          className={cn(
            "line-clamp-2 text-sm",
            item.unavailable ? "text-muted-foreground" : item.hintTone === "success" ? "text-success" : item.hintTone === "danger" ? "text-danger" : "text-muted-foreground",
          )}
        >
          {item.unavailable ?? item.hint ?? " "}
        </p>
      </div>
    </>
  );
}

/**
 * Figma "Stats cards": white 24px container with grey 16px cards (title + icon, H3 value, sub line).
 * A card with `onClick` or `to` opens the list behind its count; a card that is only a total stays static.
 */
export function StatCards({ items, className }: { items: StatItem[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-2 rounded-xl bg-surface p-2 xl:grid-cols-4", className)}>
      {items.map((item) => {
        const actionable = !item.unavailable && (item.onClick || item.to);
        const cls = cn(CARD, actionable && ACTION, item.active && "border-primary bg-surface ring-1 ring-primary");
        const title = `Show ${item.label.toLowerCase()}`;
        if (actionable && item.to)
          return (
            <Link key={item.label} to={item.to} className={cls} title={title} data-testid="stat-card">
              <Body item={item} />
            </Link>
          );
        if (actionable)
          return (
            <button key={item.label} type="button" onClick={item.onClick} className={cls} title={title} aria-pressed={item.active ?? false} data-testid="stat-card">
              <Body item={item} />
            </button>
          );
        return (
          <div key={item.label} className={cls}>
            <Body item={item} />
          </div>
        );
      })}
    </div>
  );
}
