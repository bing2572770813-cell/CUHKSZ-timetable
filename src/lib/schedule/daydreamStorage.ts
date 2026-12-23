import { safeJsonParse, stripDangerousKeys } from "@/lib/security";

import type { TermFilter } from "./types";

export const DAYDREAM_QUESTS_STORAGE_KEY = "cuhksz-timetable:daydream-quests:v1";

export interface QuestStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const MAX_QUEST_BUCKETS = 50;
const MAX_QUESTS_PER_BUCKET = 200;

function getBrowserQuestStorage(): QuestStorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Produces a clean storage bucket key scoped to a specific schedule and term filter. */
export function questProgressBucketKey(scheduleId: string, term: TermFilter): string {
  const normalizedId = scheduleId.trim().slice(0, 80) || "default";
  return `${normalizedId}::${term}`;
}

function readQuestStore(storage: QuestStorageLike | null): Record<string, string[]> {
  if (!storage) return {};
  let raw: string | null = null;
  try {
    raw = storage.getItem(DAYDREAM_QUESTS_STORAGE_KEY);
  } catch {
    return {};
  }
  if (!raw) return {};
  const parsed = safeJsonParse<unknown>(raw, { maxBytes: 128 * 1024 });
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const cleaned = stripDangerousKeys(parsed) as Record<string, unknown>;
  const result: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(cleaned)) {
    if (!Array.isArray(value)) continue;
    const ids = Array.from(
      new Set(
        value
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .slice(0, MAX_QUESTS_PER_BUCKET),
      ),
    );
    if (ids.length > 0) {
      result[key] = ids;
    }
  }
  return result;
}

function writeQuestStore(
  store: Record<string, string[]>,
  storage: QuestStorageLike | null,
): boolean {
  if (!storage) return false;
  const entries = Object.entries(store).slice(-MAX_QUEST_BUCKETS);
  const bounded = Object.fromEntries(entries);
  try {
    storage.setItem(DAYDREAM_QUESTS_STORAGE_KEY, JSON.stringify(bounded));
    return true;
  } catch {
    return false;
  }
}

/** Loads persisted completed RPG quest IDs for a given schedule and term, with safe fallback. */
export function loadCompletedQuestIds(
  scheduleId: string,
  term: TermFilter,
  storage: QuestStorageLike | null = getBrowserQuestStorage(),
): ReadonlySet<string> {
  const store = readQuestStore(storage);
  const bucket = store[questProgressBucketKey(scheduleId, term)];
  return new Set(bucket ?? []);
}

/** Saves completed RPG quest IDs for a given schedule and term into localStorage safely. */
export function saveCompletedQuestIds(
  scheduleId: string,
  term: TermFilter,
  questIds: ReadonlySet<string>,
  storage: QuestStorageLike | null = getBrowserQuestStorage(),
): boolean {
  if (!storage) return false;
  const store = readQuestStore(storage);
  const key = questProgressBucketKey(scheduleId, term);
  const validIds = Array.from(questIds)
    .filter((id) => typeof id === "string" && id.trim().length > 0)
    .slice(0, MAX_QUESTS_PER_BUCKET);
  if (validIds.length === 0) {
    delete store[key];
  } else {
    store[key] = validIds;
  }
  return writeQuestStore(store, storage);
}

/** Clears completed RPG quest IDs for a given schedule and term. */
export function clearCompletedQuestIds(
  scheduleId: string,
  term: TermFilter,
  storage: QuestStorageLike | null = getBrowserQuestStorage(),
): boolean {
  return saveCompletedQuestIds(scheduleId, term, new Set(), storage);
}

/** Clears completed RPG quest IDs across all terms for a schedule ID (e.g. when creating a new plan). */
export function clearAllCompletedQuestIdsForSchedule(
  scheduleId: string,
  storage: QuestStorageLike | null = getBrowserQuestStorage(),
): boolean {
  if (!storage) return false;
  const store = readQuestStore(storage);
  const prefix = `${scheduleId.trim().slice(0, 80) || "default"}::`;
  let changed = false;
  for (const key of Object.keys(store)) {
    if (key.startsWith(prefix)) {
      delete store[key];
      changed = true;
    }
  }
  return changed ? writeQuestStore(store, storage) : true;
}
