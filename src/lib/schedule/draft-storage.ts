import type { Course, PlanState } from "./types";
import {
  decodeState,
  encodeState,
  hasPlanSearch,
  normalizePlanSearch,
  type PlanSearch,
} from "./url-state";

export const DRAFT_STORAGE_KEY = "cuhksz_timetable_draft_v1";

type StorageReader = Pick<Storage, "getItem">;
type StorageWriter = Pick<Storage, "setItem" | "removeItem">;

function getDefaultStorage(): Storage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function loadDraftSearch(storage?: StorageReader): PlanSearch | null {
  try {
    const target = storage ?? getDefaultStorage();
    if (!target) return null;
    const raw = target.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const candidate: PlanSearch = {};
    if (typeof record["s"] === "string") candidate.s = record["s"];
    if (typeof record["o"] === "string") candidate.o = record["o"];
    const normalized = normalizePlanSearch(candidate);
    return hasPlanSearch(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

export function loadDraft(courses: readonly Course[], storage?: StorageReader): PlanState | null {
  const saved = loadDraftSearch(storage);
  if (!saved) return null;
  const decoded = decodeState(saved, courses);
  return decoded.selections.length > 0 ? decoded : null;
}

export function saveDraftSearch(search: PlanSearch, storage?: StorageWriter): void {
  try {
    const target = storage ?? getDefaultStorage();
    if (!target) return;
    const normalized = normalizePlanSearch(search);
    if (!hasPlanSearch(normalized)) {
      target.removeItem(DRAFT_STORAGE_KEY);
      return;
    }
    target.setItem(DRAFT_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Degrade safely to URL-only behavior on private browsing or quota errors.
  }
}

export function saveDraft(state: PlanState, storage?: StorageWriter): void {
  saveDraftSearch(encodeState(state), storage);
}

export function clearDraft(storage?: Pick<Storage, "removeItem">): void {
  try {
    const target = storage ?? getDefaultStorage();
    if (!target) return;
    target.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
