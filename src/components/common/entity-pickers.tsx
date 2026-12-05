import { useQuery } from "@tanstack/react-query";
import { XIcon } from "@phosphor-icons/react";
import { NativeSelect } from "@/components/ui/input";
import { cn } from "@/lib/utils/cn";
import { sellersService } from "@/services/sellers.service";
import { catalogService } from "@/services/catalog.service";
import { platformService } from "@/services/platform.service";

/**
 * Filters that let admins pick a seller, category or inspector by name instead of pasting an ID. Each keeps the same
 * value (the ID) in the URL, so links and the server query are unchanged.
 */

const cls = "h-[38px] w-full sm:w-56";

export function SellerFilter({
  value,
  onChange,
  className,
  label = "Seller",
}: {
  value: string;
  onChange: (id: string) => void;
  className?: string;
  label?: string;
}) {
  const q = useQuery({
    queryKey: ["admin", "marketplace-sellers"],
    queryFn: ({ signal }) => sellersService.list(signal),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const sellers = [...(q.data ?? [])].sort((a, b) =>
    (a.displayName || a.legalName || a.email).localeCompare(
      b.displayName || b.legalName || b.email,
    ),
  );
  return (
    <NativeSelect
      className={cn(cls, className)}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      disabled={!q.data}
      searchable
      searchPlaceholder="Search sellers…"
    >
      <option value="">
        {q.error
          ? "Sellers unavailable"
          : q.isLoading
            ? "Loading sellers…"
            : "All sellers"}
      </option>
      {value && !sellers.some((s) => s.sellerId === value) && (
        <option value={value}>Selected seller</option>
      )}
      {sellers.map((s) => (
        <option key={s.sellerId} value={s.sellerId}>
          {s.displayName || s.legalName || s.email}
        </option>
      ))}
    </NativeSelect>
  );
}

export function CategoryFilter({
  value,
  onChange,
  className,
  label = "Category",
}: {
  value: string;
  onChange: (id: string) => void;
  className?: string;
  label?: string;
}) {
  const q = useQuery({
    queryKey: ["catalog", "categories", "list", {}],
    queryFn: ({ signal }) => catalogService.categories({}, signal),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const cats = [...(q.data ?? [])].sort(
    (a, b) =>
      (a.parentCategoryName ?? "").localeCompare(b.parentCategoryName ?? "") ||
      a.name.localeCompare(b.name),
  );
  return (
    <NativeSelect
      className={cn(cls, className)}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      disabled={!q.data}
      searchable
      searchPlaceholder="Search categories…"
    >
      <option value="">
        {q.error
          ? "Categories unavailable"
          : q.isLoading
            ? "Loading categories…"
            : "All categories"}
      </option>
      {value && !cats.some((c) => c.categoryId === value) && (
        <option value={value}>Selected category</option>
      )}
      {cats.map((c) => (
        <option key={c.categoryId} value={c.categoryId}>
          {c.parentCategoryName
            ? `${c.parentCategoryName} › ${c.name}`
            : c.name}
        </option>
      ))}
    </NativeSelect>
  );
}

export function InspectorFilter({
  value,
  onChange,
  className,
  label = "Inspector",
}: {
  value: string;
  onChange: (id: string) => void;
  className?: string;
  label?: string;
}) {
  const q = useQuery({
    queryKey: ["platform", "inspectors", "eligible"],
    queryFn: ({ signal }) =>
      platformService.eligibleInspectors({ page: 1, pageSize: 100 }, signal),
    staleTime: 60_000,
    retry: false,
  });
  const people = q.data?.items ?? [];
  return (
    <NativeSelect
      className={cn(cls, className)}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      disabled={!q.data}
      searchable
      searchPlaceholder="Search name or email…"
    >
      <option value="">
        {q.error
          ? "Inspectors unavailable"
          : q.isLoading
            ? "Loading inspectors…"
            : "All inspectors"}
      </option>
      {value && !people.some((p) => p.userId === value) && (
        <option value={value}>Selected inspector</option>
      )}
      {people.map((p) => (
        <option key={p.userId} value={p.userId}>
          {p.displayName || p.email}
        </option>
      ))}
    </NativeSelect>
  );
}

/** A filter that arrives only from a link (e.g. "disputes for this listing"): shown as a removable chip, never typed. */
export function LinkedFilterChip({
  label,
  value,
  onClear,
}: {
  label: string;
  value: string;
  onClear: () => void;
}) {
  if (!value) return null;
  return (
    <span className="inline-flex h-[38px] items-center gap-2 rounded-lg border border-border bg-surface-muted px-3 text-sm">
      {label}{" "}
      <span className="font-mono text-xs text-muted-foreground">
        {value.slice(0, 8).toUpperCase()}
      </span>
      <button
        type="button"
        onClick={onClear}
        className="cursor-pointer text-muted-foreground hover:text-foreground"
        aria-label={`Remove ${label.toLowerCase()} filter`}
      >
        <XIcon className="size-4" />
      </button>
    </span>
  );
}
