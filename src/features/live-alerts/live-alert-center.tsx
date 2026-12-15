import * as React from "react";
import { Link, useNavigate } from "react-router";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  ArrowRightIcon,
  ArrowsClockwiseIcon,
  BellRingingIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CurrencyCircleDollarIcon,
  ShoppingBagOpenIcon,
  SpeakerHighIcon,
  SpeakerSlashIcon,
  StorefrontIcon,
  UserPlusIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils/cn";
import { KIND_META, sinceText, type AlertKind, type LiveAlert } from "./live-alert";
import { installAudioUnlock, playChime, setSoundEnabled, soundEnabled } from "./sound";

interface LiveAlertApi {
  /** Queue alerts; ones already queued or shown in this tab are ignored. One chime per batch (the most urgent). */
  push: (alerts: LiveAlert[]) => void;
}
const Ctx = React.createContext<LiveAlertApi | null>(null);

export function useLiveAlerts(): LiveAlertApi {
  const api = React.useContext(Ctx);
  if (!api) throw new Error("useLiveAlerts outside LiveAlertProvider");
  return api;
}

const KIND_STYLE: Record<AlertKind, { icon: React.ElementType; badge: string; halo: string; band: string }> = {
  order: { icon: ShoppingBagOpenIcon, badge: "bg-success text-white", halo: "bg-success/40", band: "from-success-soft" },
  attention: { icon: WarningCircleIcon, badge: "bg-warning text-white", halo: "bg-warning/40", band: "from-warning-soft" },
  payment: { icon: CurrencyCircleDollarIcon, badge: "bg-ink text-ink-foreground", halo: "bg-ink/30", band: "from-info-soft" },
  customer: { icon: UserPlusIcon, badge: "bg-ink text-ink-foreground", halo: "bg-ink/30", band: "from-info-soft" },
  seller: { icon: StorefrontIcon, badge: "bg-ink text-ink-foreground", halo: "bg-ink/30", band: "from-info-soft" },
  update: { icon: ArrowsClockwiseIcon, badge: "bg-ink text-ink-foreground", halo: "bg-ink/30", band: "from-info-soft" },
  info: { icon: BellRingingIcon, badge: "bg-ink text-ink-foreground", halo: "bg-ink/30", band: "from-surface-muted" },
};

/**
 * Centre-screen alert for events that need someone to act (a new order, a buyer's change, a payment). Mounted once
 * per portal; sources (inbox polling, list watchers) call push(). The popup tells what happened, the key facts, and
 * one clear next step; "Later" keeps it in the inbox. Several events queue as "1 of N".
 */
export function LiveAlertProvider({
  children,
  inboxHref,
  onOpen,
}: {
  children: React.ReactNode;
  /** "All notifications" link in the popup footer. */
  inboxHref?: string;
  /** Called when an alert's action is taken (e.g. mark the notification read). */
  onOpen?: (alert: LiveAlert) => void;
}) {
  const [queue, setQueue] = React.useState<LiveAlert[]>([]);
  const [index, setIndex] = React.useState(0);
  const seen = React.useRef(new Set<string>());

  React.useEffect(() => installAudioUnlock(), []);

  const push = React.useCallback((alerts: LiveAlert[]) => {
    const fresh = alerts.filter((a) => !seen.current.has(a.key));
    if (!fresh.length) return;
    fresh.forEach((a) => seen.current.add(a.key));
    fresh.sort((a, b) => KIND_META[b.kind].priority - KIND_META[a.kind].priority || Date.parse(b.at) - Date.parse(a.at));
    setQueue((q) => [...q, ...fresh]);
    playChime(KIND_META[fresh[0].kind].tone);
  }, []);
  const api = React.useMemo(() => ({ push }), [push]);

  // Tab title shows the count while alerts wait, so a background tab is noticed.
  React.useEffect(() => {
    if (typeof document === "undefined") return;
    const base = document.title.replace(/^\(\d+\) /, "");
    document.title = queue.length ? `(${queue.length}) ${base}` : base;
  }, [queue.length]);

  const current = queue[Math.min(index, queue.length - 1)];
  const dismiss = (key: string) => {
    setQueue((q) => q.filter((a) => a.key !== key));
    setIndex((i) => Math.max(0, Math.min(i, queue.length - 2)));
  };

  return (
    <Ctx.Provider value={api}>
      {children}
      <DialogPrimitive.Root open={!!current} onOpenChange={(open) => !open && current && dismiss(current.key)}>
        {current && (
          <AlertPopup
            alert={current}
            position={Math.min(index, queue.length - 1) + 1}
            total={queue.length}
            inboxHref={inboxHref}
            onPrev={() => setIndex((i) => Math.max(0, i - 1))}
            onNext={() => setIndex((i) => Math.min(queue.length - 1, i + 1))}
            onLater={() => dismiss(current.key)}
            onDismissAll={() => {
              setQueue([]);
              setIndex(0);
            }}
            onOpen={() => {
              onOpen?.(current);
              dismiss(current.key);
            }}
          />
        )}
      </DialogPrimitive.Root>
    </Ctx.Provider>
  );
}

function AlertPopup({
  alert,
  position,
  total,
  inboxHref,
  onPrev,
  onNext,
  onLater,
  onDismissAll,
  onOpen,
}: {
  alert: LiveAlert;
  position: number;
  total: number;
  inboxHref?: string;
  onPrev: () => void;
  onNext: () => void;
  onLater: () => void;
  onDismissAll: () => void;
  onOpen: () => void;
}) {
  const navigate = useNavigate();
  const [sound, setSound] = React.useState(soundEnabled);
  const style = KIND_STYLE[alert.kind];
  const Icon = style.icon;
  const meta = KIND_META[alert.kind];
  const toggleSound = () => {
    const next = !sound;
    setSoundEnabled(next);
    setSound(next);
    if (next) playChime("update", true);
  };

  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="live-alert-overlay fixed inset-0 z-[60] bg-black/50 backdrop-blur-[2px]" />
      <DialogPrimitive.Content
        aria-live="assertive"
        className="live-alert-pop fixed left-1/2 top-1/2 z-[60] flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-3xl bg-surface shadow-raised ring-1 ring-black/5 focus:outline-none"
        data-testid="live-alert"
      >
        <div className={cn("relative bg-gradient-to-b to-surface px-6 pb-2 pt-5", style.band)}>
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
            {total > 1 ? (
              <div className="flex items-center gap-1" aria-label={`Alert ${position} of ${total}`}>
                <button type="button" onClick={onPrev} disabled={position <= 1} className="rounded-full p-1 hover:bg-black/5 disabled:opacity-30" aria-label="Previous alert">
                  <CaretLeftIcon className="size-4" />
                </button>
                <span className="tabular-nums">
                  {position} of {total}
                </span>
                <button type="button" onClick={onNext} disabled={position >= total} className="rounded-full p-1 hover:bg-black/5 disabled:opacity-30" aria-label="Next alert">
                  <CaretRightIcon className="size-4" />
                </button>
              </div>
            ) : (
              <span />
            )}
            <DialogPrimitive.Close className="rounded-full p-1.5 hover:bg-black/5" aria-label="Close">
              <XIcon className="size-4" />
            </DialogPrimitive.Close>
          </div>

          <div className="mt-2 flex flex-col items-center text-center">
            <span className="relative flex size-16 items-center justify-center">
              <span className={cn("absolute inset-0 animate-ping rounded-full motion-reduce:hidden", style.halo)} aria-hidden />
              <span className={cn("relative flex size-16 items-center justify-center rounded-full shadow-raised", style.badge)}>
                <Icon className="size-8" weight="fill" aria-hidden />
              </span>
            </span>
            <p className="mt-4 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              {meta.eyebrow} · {sinceText(alert.at)}
            </p>
            <DialogPrimitive.Title className="mt-1 font-heading text-[22px] font-bold leading-7 text-foreground">{alert.title}</DialogPrimitive.Title>
            {alert.message ? (
              <DialogPrimitive.Description className="mt-2 text-sm leading-5 text-body">{alert.message}</DialogPrimitive.Description>
            ) : (
              <DialogPrimitive.Description className="sr-only">{meta.eyebrow}</DialogPrimitive.Description>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5 pt-3">
          {!!alert.facts?.length && (
            <dl className="divide-y divide-border rounded-2xl border border-border bg-surface-muted/60 px-4">
              {alert.facts.slice(0, 4).map((f) => (
                <div key={f.label} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
                  <dt className="shrink-0 text-muted-foreground">{f.label}</dt>
                  <dd className="min-w-0 truncate text-right font-semibold text-foreground">{f.value}</dd>
                </div>
              ))}
            </dl>
          )}

          <div className="mt-5 flex flex-col gap-2">
            {alert.action && (
              <button
                type="button"
                autoFocus
                onClick={() => {
                  onOpen();
                  void navigate(alert.action!.to);
                }}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-6 text-base font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
              >
                {alert.action.label}
                <ArrowRightIcon className="size-5" />
              </button>
            )}
            <button
              type="button"
              autoFocus={!alert.action}
              onClick={onLater}
              className="inline-flex h-11 items-center justify-center rounded-full border border-border-strong px-6 text-sm font-semibold text-foreground transition-colors hover:bg-surface-muted"
            >
              {alert.action ? "Later" : "Got it"}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border px-6 py-3 text-xs text-muted-foreground">
          <button type="button" onClick={toggleSound} className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 font-medium hover:bg-surface-muted hover:text-foreground" aria-pressed={sound}>
            {sound ? <SpeakerHighIcon className="size-4" /> : <SpeakerSlashIcon className="size-4" />}
            {sound ? "Sound on" : "Sound off"}
          </button>
          <div className="flex items-center gap-3">
            {total > 1 && (
              <button type="button" onClick={onDismissAll} className="font-medium hover:text-foreground">
                Dismiss all
              </button>
            )}
            {inboxHref && (
              <Link to={inboxHref} onClick={onDismissAll} className="font-medium hover:text-foreground">
                All notifications
              </Link>
            )}
          </div>
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
