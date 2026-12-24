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

const DEFAULT_DURATION_MS = 5000;
const MAX_VISIBLE_TOASTS = 3;
const EMPTY_TOASTS: readonly ToastItem[] = [];

let toasts: readonly ToastItem[] = EMPTY_TOASTS;
let nextToastId = 1;
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

function clearToastTimer(id: string) {
  const timer = timers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

function dismissToast(id?: string) {
  if (id === undefined) {
    if (toasts.length === 0 && timers.size === 0) return;
    for (const timer of timers.values()) {
      clearTimeout(timer);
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
  const duration = options?.duration ?? DEFAULT_DURATION_MS;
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

  if (duration > 0 && Number.isFinite(duration)) {
    timers.set(
      id,
      setTimeout(() => {
        dismissToast(id);
      }, duration),
    );
  }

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

const Toaster = ({ position = "bottom-center", className }: ToasterProps) => {
  const items = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  if (items.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="toaster"
      className={cn(
        "pointer-events-none fixed z-50 flex w-full max-w-sm flex-col gap-2 px-4",
        POSITION_CLASSES[position],
        className,
      )}
    >
      {items.map((item) => {
        const isError = item.variant === "error";
        return (
          <div
            key={item.id}
            data-testid="toast"
            data-variant={item.variant}
            role={isError ? "alert" : "status"}
            aria-live={isError ? "assertive" : "polite"}
            aria-atomic="true"
            className={cn(
              "pointer-events-auto flex w-full items-center justify-between gap-3 rounded-lg border bg-background px-4 py-3 text-sm text-foreground shadow-lg",
              isError ? "border-destructive/60" : "border-border",
            )}
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium leading-snug text-foreground">{item.title}</p>
              {item.description ? (
                <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                  {item.description}
                </p>
              ) : null}
            </div>
            {item.action ? (
              <button
                type="button"
                onClick={() => {
                  const action = item.action;
                  dismissToast(item.id);
                  action?.onClick();
                }}
                className="shrink-0 cursor-pointer rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                {item.action.label}
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
};

export { toast, Toaster };
