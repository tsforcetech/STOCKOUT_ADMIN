import * as React from "react";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils/cn";
import { KEY_FEATURES_MAX, KEY_FEATURE_MAX } from "./key-features";

/**
 * Key features editor (BE-1): short selling points in the order buyers see them. The first three also show on
 * search results. Rows can be reordered and removed; blank rows are ignored on save.
 */
export function KeyFeaturesField({
  value,
  onChange,
  errors,
  listError,
  disabled,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  errors?: Record<number, string | undefined>;
  listError?: string;
  disabled?: boolean;
}) {
  const refs = React.useRef<Array<HTMLInputElement | null>>([]);
  const [focus, setFocus] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (focus === null) return;
    refs.current[focus]?.focus();
    setFocus(null);
  }, [focus]);

  const rows = value.length ? value : [];
  const set = (i: number, v: string) => onChange(rows.map((r, j) => (j === i ? v : r)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...rows];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
    setFocus(i + d);
  };
  const remove = (i: number) => onChange(rows.filter((_, j) => j !== i));
  const add = () => {
    onChange([...rows, ""]);
    setFocus(rows.length);
  };

  return (
    <div className="space-y-2" role="group" aria-labelledby="key-features-label" aria-describedby="key-features-hint">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span id="key-features-label" className="text-sm font-medium text-foreground">
          Key features
        </span>
        <span className="text-xs text-muted-foreground">
          {rows.filter((r) => r.trim()).length}/{KEY_FEATURES_MAX}
        </span>
      </div>
      <p id="key-features-hint" className="text-xs text-muted-foreground">
        Short points buyers see first, e.g. &quot;Unused in original packing&quot; or &quot;Rated 16 bar&quot;. The first three also show in search results. Plain text, 3–120 characters each.
      </p>
      {rows.length > 0 && (
        <ol className="space-y-2">
          {rows.map((r, i) => (
            <li key={i} className="space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground" aria-hidden>
                  {i + 1}.
                </span>
                <Input
                  ref={(el) => {
                    refs.current[i] = el;
                  }}
                  value={r}
                  maxLength={KEY_FEATURE_MAX}
                  disabled={disabled}
                  aria-label={`Key feature ${i + 1}`}
                  aria-invalid={errors?.[i] ? true : undefined}
                  className={cn("min-w-0 flex-1", errors?.[i] && "border-danger")}
                  onChange={(e) => set(i, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (i === rows.length - 1 && rows.length < KEY_FEATURES_MAX && r.trim()) add();
                      else refs.current[i + 1]?.focus();
                    }
                  }}
                />
                <Button type="button" variant="ghost" size="sm" className="size-8 shrink-0 p-0" disabled={disabled || i === 0} onClick={() => move(i, -1)} aria-label={`Move key feature ${i + 1} up`}>
                  <ArrowUpIcon />
                </Button>
                <Button type="button" variant="ghost" size="sm" className="size-8 shrink-0 p-0" disabled={disabled || i === rows.length - 1} onClick={() => move(i, 1)} aria-label={`Move key feature ${i + 1} down`}>
                  <ArrowDownIcon />
                </Button>
                <Button type="button" variant="ghost" size="sm" className="size-8 shrink-0 p-0" disabled={disabled} onClick={() => remove(i)} aria-label={`Remove key feature ${i + 1}`}>
                  <XIcon />
                </Button>
              </div>
              {errors?.[i] && (
                <p className="pl-6 text-xs text-danger-soft-foreground" role="alert">
                  {errors[i]}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
      {listError && (
        <p className="text-xs text-danger-soft-foreground" role="alert">
          {listError}
        </p>
      )}
      <Button type="button" variant="secondary" size="sm" disabled={disabled || rows.length >= KEY_FEATURES_MAX} onClick={add}>
        <PlusIcon /> {rows.length ? "Add another" : "Add a key feature"}
      </Button>
    </div>
  );
}
