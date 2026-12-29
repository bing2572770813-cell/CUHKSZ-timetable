import { X } from "lucide-react";
import { useSyncExternalStore } from "react";

import { cn } from "@/lib/utils";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  description?: string | undefined;
  action?: ToastAction | undefined;
  duration?: number | undefined;
}

export type ToastVariant = "default" | "success" | "error";

export interface ToastItem {
  id: string;
  title: string;
  description?: string | undefined;
  action?: ToastAction | undefined;
  variant: ToastVariant;
  duration: number;
}

export type ToasterPosition =
  "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";

export interface ToasterProps {
  position?: ToasterPosition | undefined;
  duration?: number | undefined;
  className?: string | undefined;
}

interface ToastTimerState {
  timer: ReturnType<typeof setTimeout> | null;
  remainingMs: number;
  startedAt: number | null;
}

const DEFAULT_DURATION_MS = 5000;
const MAX_VISIBLE_TOASTS = 3;
const EMPTY_TOASTS: readonly ToastItem[] = [];

let toasts: readonly ToastItem[] = EMPTY_TOASTS;
let nextToastId = 1;
const listeners = new Set<() => void>();
const timers = new Map<string, ToastTimerState>();

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

function clearToastTimer(id: string) {
  const state = timers.get(id);
  if (state) {
    if (state.timer !== null) {
      clearTimeout(state.timer);
    }
    timers.delete(id);
  }
}

function scheduleToastTimer(id: string, delayMs: number) {
  if (!(delayMs > 0 && Number.isFinite(delayMs))) return;
  const startedAt = Date.now();
  const timer = setTimeout(() => {
    dismissToast(id);
  }, delayMs);
  timers.set(id, { timer, remainingMs: delayMs, startedAt });
}

function pauseToastTimer(id: string) {
  const state = timers.get(id);
  if (!state || state.timer === null || state.startedAt === null) return;
  clearTimeout(state.timer);
  const elapsed = Math.max(0, Date.now() - state.startedAt);
  const remainingMs = Math.max(0, state.remainingMs - elapsed);
  timers.set(id, { timer: null, remainingMs, startedAt: null });
}

function resumeToastTimer(id: string) {
  const state = timers.get(id);
  if (!state || state.timer !== null) return;
  if (state.remainingMs <= 0) {
    dismissToast(id);
    return;
  }
  scheduleToastTimer(id, state.remainingMs);
}

function dismissToast(id?: string) {
  if (id === undefined) {
    if (toasts.length === 0 && timers.size === 0) return;
    for (const state of timers.values()) {
      if (state.timer !== null) {
        clearTimeout(state.timer);
      }
    }
    timers.clear();
    toasts = EMPTY_TOASTS;
    notify();
    return;
  }

  clearToastTimer(id);
  const next = toasts.filter((item) => item.id !== id);
  if (next.length !== toasts.length) {
    toasts = next.length === 0 ? EMPTY_TOASTS : next;
    notify();
  }
}

function enqueueToast(title: string, variant: ToastVariant, options?: ToastOptions): string {
  const id = String(nextToastId++);
  // Action toasts (such as Undo) stay persistent unless a finite duration is explicitly requested,
  // preventing keyboard, screen-reader, and motor-impaired users from losing recovery actions.
  const duration = options?.duration ?? (options?.action ? Infinity : DEFAULT_DURATION_MS);
  const entry: ToastItem = {
    id,
    title,
    description: options?.description,
    action: options?.action,
    variant,
    duration,
  };

  let next = [...toasts, entry];
  if (next.length > MAX_VISIBLE_TOASTS) {
    const evicted = next.slice(0, next.length - MAX_VISIBLE_TOASTS);
    for (const old of evicted) {
      clearToastTimer(old.id);
    }
    next = next.slice(next.length - MAX_VISIBLE_TOASTS);
  }
  toasts = next;

  scheduleToastTimer(id, duration);

  notify();
  return id;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): readonly ToastItem[] {
  return toasts;
}

function getServerSnapshot(): readonly ToastItem[] {
  return EMPTY_TOASTS;
}

interface ToastFunction {
  (title: string, options?: ToastOptions): string;
  success: (title: string, options?: ToastOptions) => string;
  error: (title: string, options?: ToastOptions) => string;
  dismiss: (id?: string) => void;
}

const toast: ToastFunction = Object.assign(
  (title: string, options?: ToastOptions) => enqueueToast(title, "default", options),
  {
    success: (title: string, options?: ToastOptions) => enqueueToast(title, "success", options),
    error: (title: string, options?: ToastOptions) => enqueueToast(title, "error", options),
    dismiss: dismissToast,
  },
);

const POSITION_CLASSES: Record<ToasterPosition, string> = {
  "top-left": "top-4 left-4 items-start",
  "top-center": "top-4 left-1/2 -translate-x-1/2 items-center",
  "top-right": "top-4 right-4 items-end",
  "bottom-left": "bottom-4 left-4 items-start",
  "bottom-center": "bottom-4 left-1/2 -translate-x-1/2 items-center",
  "bottom-right": "bottom-4 right-4 items-end",
};

function ToastCard({ item }: { item: ToastItem }) {
  const isError = item.variant === "error";
  return (
    <div
      data-testid="toast"
      data-variant={item.variant}
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      aria-atomic="true"
      onMouseEnter={() => pauseToastTimer(item.id)}
      onMouseLeave={() => resumeToastTimer(item.id)}
      onFocus={() => pauseToastTimer(item.id)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          resumeToastTimer(item.id);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          dismissToast(item.id);
        }
      }}
      className={cn(
        "pointer-events-auto flex w-full items-center justify-between gap-2.5 rounded-lg border bg-background px-4 py-3 text-sm text-foreground shadow-lg",
        isError ? "border-destructive/60" : "border-border",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="font-medium leading-snug text-foreground">{item.title}</p>
        {item.description ? (
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{item.description}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {item.action ? (
          <button
            type="button"
            onClick={() => {
              const action = item.action;
              dismissToast(item.id);
              action?.onClick();
            }}
            className="min-h-7 shrink-0 cursor-pointer rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {item.action.label}
          </button>
        ) : null}
        <button
          type="button"
          aria-label="关闭通知"
          onClick={() => dismissToast(item.id)}
          className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

const Toaster = ({ position = "bottom-center", className }: ToasterProps) => {
  const items = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const politeItems = items.filter((item) => item.variant !== "error");
  const assertiveItems = items.filter((item) => item.variant === "error");

  return (
    <div
      data-testid="toaster"
      role="region"
      aria-label="通知提示"
      className={cn(
        "pointer-events-none fixed z-50 flex w-full max-w-sm flex-col gap-2 px-4",
        POSITION_CLASSES[position],
        className,
      )}
    >
      <div
        data-testid="toaster-live-polite"
        aria-live="polite"
        aria-atomic="false"
        className="flex w-full flex-col gap-2 empty:hidden"
      >
        {politeItems.map((item) => (
          <ToastCard key={item.id} item={item} />
        ))}
      </div>
      <div
        data-testid="toaster-live-assertive"
        aria-live="assertive"
        aria-atomic="false"
        className="flex w-full flex-col gap-2 empty:hidden"
      >
        {assertiveItems.map((item) => (
          <ToastCard key={item.id} item={item} />
        ))}
      </div>
    </div>
  );
};

export { toast, Toaster };
