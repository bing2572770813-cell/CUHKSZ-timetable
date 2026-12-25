import { createContext, useContext, useSyncExternalStore } from "react";

export type BlockHighlightState = "idle" | "highlighted" | "dimmed";

export interface CourseHighlightStore {
  setHovered: (code: string) => void;
  clearHovered: (code?: string) => void;
  setFocused: (code: string) => void;
  clearFocused: (code?: string) => void;
  clearAll: (code?: string) => void;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => string | null;
}

export function createCourseHighlightStore(): CourseHighlightStore {
  let hoveredCode: string | null = null;
  let focusedCode: string | null = null;
  const listeners = new Set<() => void>();

  const getActive = () => hoveredCode ?? focusedCode;

  const notifyIfChanged = (prev: string | null) => {
    if (getActive() === prev) return;
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    setHovered(code: string) {
      const prev = getActive();
      hoveredCode = code;
      notifyIfChanged(prev);
    },
    clearHovered(code?: string) {
      if (code !== undefined && hoveredCode !== code) return;
      const prev = getActive();
      hoveredCode = null;
      notifyIfChanged(prev);
    },
    setFocused(code: string) {
      const prev = getActive();
      focusedCode = code;
      notifyIfChanged(prev);
    },
    clearFocused(code?: string) {
      if (code !== undefined && focusedCode !== code) return;
      const prev = getActive();
      focusedCode = null;
      notifyIfChanged(prev);
    },
    clearAll(code?: string) {
      const prev = getActive();
      if (code === undefined || hoveredCode === code) hoveredCode = null;
      if (code === undefined || focusedCode === code) focusedCode = null;
      notifyIfChanged(prev);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return getActive();
    },
  };
}

export const CourseHighlightContext = createContext<CourseHighlightStore | null>(null);

export function useCourseHighlightStore(): CourseHighlightStore | null {
  return useContext(CourseHighlightContext);
}

const noopSubscribe = () => () => undefined;

export function useIsCourseHighlighted(
  code: string,
  store: CourseHighlightStore | null,
  fallbackHighlighted = false,
): boolean {
  return useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    () => (store ? store.getSnapshot() === code : fallbackHighlighted),
    () => fallbackHighlighted,
  );
}

/**
 * Subscribes only to highlight transitions that land on or leave a hidden course,
 * so hovering visible courses never triggers a parent re-render.
 */
export function useHiddenHighlightCode(
  store: CourseHighlightStore | null,
  hiddenCodes: ReadonlySet<string>,
): string | null {
  return useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    () => {
      const code = store?.getSnapshot() ?? null;
      return code !== null && hiddenCodes.has(code) ? code : null;
    },
    () => null,
  );
}

export function useBlockHighlightState(
  code: string,
  store: CourseHighlightStore,
  activeCourseCode: string | null,
  propHighlightedCode: string | null,
  presentCodes: ReadonlySet<string>,
): BlockHighlightState {
  const compute = (storeCode: string | null): BlockHighlightState => {
    const raw = activeCourseCode ?? storeCode ?? propHighlightedCode ?? null;
    const effective = raw !== null && presentCodes.has(raw) ? raw : null;
    if (effective === null) return "idle";
    return effective === code ? "highlighted" : "dimmed";
  };

  return useSyncExternalStore(
    store.subscribe,
    () => compute(store.getSnapshot()),
    () => compute(null),
  );
}
