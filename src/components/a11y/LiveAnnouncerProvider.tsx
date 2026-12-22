import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { LiveAnnouncerContext, type AnnounceOptions } from "./live-announcer-context";

export function LiveAnnouncerProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  const lastMessageRef = useRef("");
  const debounceTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const clearPending = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const commitMessage = useCallback((text: string) => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (text === lastMessageRef.current) {
      setMessage("");
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        lastMessageRef.current = text;
        setMessage(text);
      });
      return;
    }

    lastMessageRef.current = text;
    setMessage(text);
  }, []);

  const announce = useCallback(
    (rawMessage: string, options?: AnnounceOptions) => {
      const trimmed = rawMessage.trim();
      if (!trimmed) return;

      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      const debounceMs = options?.debounceMs ?? 0;
      if (debounceMs > 0) {
        debounceTimerRef.current = window.setTimeout(() => {
          debounceTimerRef.current = null;
          commitMessage(trimmed);
        }, debounceMs);
      } else {
        commitMessage(trimmed);
      }
    },
    [commitMessage],
  );

  useEffect(() => clearPending, [clearPending]);

  return (
    <LiveAnnouncerContext.Provider value={announce}>
      {children}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="live-announcer"
        className="sr-only"
      >
        {message}
      </div>
    </LiveAnnouncerContext.Provider>
  );
}
