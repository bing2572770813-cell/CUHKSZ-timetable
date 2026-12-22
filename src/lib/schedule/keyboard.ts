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

/** Returns true when a modal dialog is currently open in the DOM. */
export function hasOpenModalDialog(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}

/**
 * Matches `/` (outside editable fields, without modifier keys) or `Cmd/Ctrl+K`
 * (anywhere outside modal dialogs, unless IME composition is in progress) to focus
 * the course search input.
 */
export function isSearchShortcut(event: KeyboardEventLike): boolean {
  if (event.isComposing) return false;
  if (hasOpenModalDialog()) return false;
  const targetEl = event.target as { closest?: (selector: string) => unknown } | null | undefined;
  if (
    targetEl &&
    typeof targetEl.closest === "function" &&
    targetEl.closest('[role="dialog"][aria-modal="true"]')
  ) {
    return false;
  }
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
