import { useCallback, useEffect, useRef } from "react";

/**
 * Restores keyboard focus after removing an item from a dynamic list (WCAG 2.2 2.4.3).
 * Focus moves to the next remaining item, the previous item when deleting the last item,
 * or `fallbackRef` when the list becomes empty.
 */
export function useListFocusRestore<
  TKey extends string | number,
  TFallback extends HTMLElement = HTMLButtonElement,
>(keys: readonly TKey[]) {
  const itemRefs = useRef(new Map<TKey, HTMLElement>());
  const fallbackRef = useRef<TFallback | null>(null);
  const pendingRemovalRef = useRef<{ index: number; previousLength: number } | null>(null);

  const getItemRef = useCallback(
    (key: TKey) => (node: HTMLElement | null) => {
      if (node) {
        itemRefs.current.set(key, node);
      } else {
        itemRefs.current.delete(key);
      }
    },
    [],
  );

  const markRemoving = useCallback(
    (index: number) => {
      pendingRemovalRef.current = { index, previousLength: keys.length };
    },
    [keys.length],
  );

  useEffect(() => {
    const pending = pendingRemovalRef.current;
    if (!pending || keys.length >= pending.previousLength) return;

    pendingRemovalRef.current = null;
    if (keys.length === 0) {
      fallbackRef.current?.focus();
      return;
    }

    const targetIndex = Math.min(pending.index, keys.length - 1);
    const targetKey = keys[targetIndex];
    if (targetKey !== undefined) {
      itemRefs.current.get(targetKey)?.focus();
    }
  }, [keys]);

  return { getItemRef, fallbackRef, markRemoving };
}
