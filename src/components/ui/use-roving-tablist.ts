import { useCallback, useId, useRef, type KeyboardEvent } from "react";

export interface UseRovingTablistOptions<T extends string> {
  items: readonly T[];
  activeId: T;
  onSelect: (id: T) => void;
  /** Optional prefix override for deterministic tab/panel IDs across components. */
  idPrefix?: string;
  /** Optional shared panel ID when all tabs control a single rendered panel container. */
  sharedPanelId?: string;
  /**
   * "automatic" (default): Arrow/Home/End keys move focus and activate the tab immediately.
   * "manual": Arrow/Home/End keys move focus only; Enter/Space activates via button click.
   */
  activationMode?: "automatic" | "manual";
}

export interface RovingTabProps {
  id: string;
  role: "tab";
  "aria-selected": boolean;
  "aria-controls": string;
  tabIndex: 0 | -1;
  ref: (node: HTMLButtonElement | null) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

export interface RovingTabPanelProps {
  id: string;
  role: "tabpanel";
  "aria-labelledby": string;
}

/**
 * Shared roving-tabindex hook implementing WAI-ARIA APG horizontal tablist
 * keyboard navigation (`ArrowLeft`, `ArrowRight`, `Home`, `End` with wrap-around)
 * and deterministic `id` / `aria-controls` / `aria-labelledby` wiring.
 */
export function useRovingTablist<T extends string>({
  items,
  activeId,
  onSelect,
  idPrefix,
  sharedPanelId,
  activationMode = "automatic",
}: UseRovingTablistOptions<T>) {
  const generatedPrefix = useId();
  const prefix = idPrefix ?? generatedPrefix;
  const tabRefs = useRef(new Map<T, HTMLButtonElement | null>());

  const getTabId = useCallback((id: T) => `${prefix}-tab-${id}`, [prefix]);
  const getPanelId = useCallback(
    (id: T) => sharedPanelId ?? `${prefix}-panel-${id}`,
    [prefix, sharedPanelId],
  );

  const handleKeyDown = useCallback(
    (currentId: T, event: KeyboardEvent<HTMLButtonElement>) => {
      if (items.length <= 1) return;
      const currentIndex = items.indexOf(currentId);
      if (currentIndex === -1) return;

      let nextIndex: number | null = null;
      if (event.key === "ArrowRight") {
        nextIndex = (currentIndex + 1) % items.length;
      } else if (event.key === "ArrowLeft") {
        nextIndex = (currentIndex - 1 + items.length) % items.length;
      } else if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = items.length - 1;
      }

      if (nextIndex === null) return;
      event.preventDefault();
      const nextId = items[nextIndex]!;
      tabRefs.current.get(nextId)?.focus();
      if (activationMode === "automatic") {
        onSelect(nextId);
      }
    },
    [items, onSelect, activationMode],
  );

  const getTabProps = useCallback(
    (id: T): RovingTabProps => {
      const isActive = id === activeId;
      return {
        id: getTabId(id),
        role: "tab",
        "aria-selected": isActive,
        "aria-controls": getPanelId(id),
        tabIndex: isActive ? 0 : -1,
        ref: (node: HTMLButtonElement | null) => {
          if (node) {
            tabRefs.current.set(id, node);
          } else {
            tabRefs.current.delete(id);
          }
        },
        onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => handleKeyDown(id, event),
      };
    },
    [activeId, getTabId, getPanelId, handleKeyDown],
  );

  const getPanelProps = useCallback(
    (id: T): RovingTabPanelProps => ({
      id: getPanelId(id),
      role: "tabpanel",
      "aria-labelledby": getTabId(id),
    }),
    [getPanelId, getTabId],
  );

  return {
    getTabId,
    getPanelId,
    getTabProps,
    getPanelProps,
  };
}
