/**
 * Pure keyboard-shortcut helpers for power-user timetable navigation.
 */

export interface KeyboardEventLike {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  target?: EventTarget | null;
}

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/** Returns true when the event target is a text-entry or form-editing element. */
export function isEditableTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as {
    tagName?: unknown;
    isContentEditable?: unknown;
    closest?: (selector: string) => unknown;
  };
  if (typeof el.tagName === "string" && EDITABLE_TAGS.has(el.tagName.toUpperCase())) {
    return true;
  }
  if (el.isContentEditable === true) {
    return true;
  }
  if (typeof el.closest === "function" && el.closest('[contenteditable="true"]')) {
    return true;
  }
  return false;
}

/**
 * Matches `/` (outside editable fields, without modifier keys) or `Cmd/Ctrl+K`
 * (anywhere, unless IME composition is in progress) to focus the course search input.
 */
export function isSearchShortcut(event: KeyboardEventLike): boolean {
  if (event.isComposing) return false;
  const hasPrimaryModifier = Boolean(event.metaKey || event.ctrlKey);
  if (hasPrimaryModifier && !event.altKey && event.key.toLowerCase() === "k") {
    return true;
  }
  if (
    event.key === "/" &&
    !hasPrimaryModifier &&
    !event.altKey &&
    !isEditableTarget(event.target)
  ) {
    return true;
  }
  return false;
}
