import {
  isDangerousKey,
  safeJsonParse,
  sanitizePlainText,
  type SafeParseSchema,
} from "@/lib/security";

import type { TermFilter } from "./types";

export const DAYDREAM_QUESTS_STORAGE_KEY = "cuhksz-timetable:daydream-quests:v1";

export interface QuestStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const MAX_QUEST_BUCKETS = 50;
const MAX_QUESTS_PER_BUCKET = 200;
const MAX_STORAGE_BYTES = 128 * 1024;
const MAX_SCHEDULE_ID_LENGTH = 80;
const MAX_BUCKET_KEY_LENGTH = 120;
const MAX_QUEST_ID_LENGTH = 120;

type QuestStoreRecord = Record<string, string[]>;

function normalizeScheduleId(scheduleId: string): string {
  if (typeof scheduleId !== "string") return "default";
  const cleaned = sanitizePlainText(scheduleId).trim().slice(0, MAX_SCHEDULE_ID_LENGTH);
  return cleaned || "default";
}

function sanitizeQuestId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = sanitizePlainText(value).trim().slice(0, MAX_QUEST_ID_LENGTH);
  return cleaned.length > 0 ? cleaned : null;
}

function sanitizeQuestList(values: Iterable<unknown>): string[] {
  const deduped = new Set<string>();
  for (const item of values) {
    if (deduped.size >= MAX_QUESTS_PER_BUCKET) break;
    const cleaned = sanitizeQuestId(item);
    if (cleaned !== null) {
      deduped.add(cleaned);
    }
  }
  return Array.from(deduped);
}

function sanitizeBucketKey(rawKey: string): string | null {
  if (typeof rawKey !== "string" || isDangerousKey(rawKey)) return null;
  const cleaned = sanitizePlainText(rawKey).trim().slice(0, MAX_BUCKET_KEY_LENGTH);
  const sepIndex = cleaned.indexOf("::");
  if (sepIndex <= 0 || sepIndex >= cleaned.length - 2) return null;
  return cleaned;
}

const QUEST_STORE_SCHEMA: SafeParseSchema<QuestStoreRecord> = {
  safeParse(input: unknown) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return { success: false };
    }
    const entries = Object.entries(input as Record<string, unknown>);
    const sanitizedEntries: Array<[string, string[]]> = [];

    for (const [rawKey, rawValue] of entries) {
      const key = sanitizeBucketKey(rawKey);
      if (!key || !Array.isArray(rawValue)) continue;
      const ids = sanitizeQuestList(rawValue);
      if (ids.length > 0) {
        sanitizedEntries.push([key, ids]);
      }
    }

    const bounded = sanitizedEntries.slice(-MAX_QUEST_BUCKETS);
    const data: QuestStoreRecord = {};
    for (const [key, ids] of bounded) {
      data[key] = ids;
    }
    return { success: true, data };
  },
};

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
  const normalizedId = normalizeScheduleId(scheduleId);
  return `${normalizedId}::${term}`;
}

interface ReadStoreResult {
  store: QuestStoreRecord;
  /** Raw persisted string when readable, `null` if key absent, `undefined` if read failed. */
  raw: string | null | undefined;
}

function readQuestStoreWithRaw(storage: QuestStorageLike | null): ReadStoreResult {
  if (!storage) return { store: {}, raw: undefined };
  let raw: string | null = null;
  try {
    raw = storage.getItem(DAYDREAM_QUESTS_STORAGE_KEY);
  } catch {
    return { store: {}, raw: undefined };
  }
  if (!raw) return { store: {}, raw };
  const parsed = safeJsonParse<QuestStoreRecord>(raw, {
    maxBytes: MAX_STORAGE_BYTES,
    schema: QUEST_STORE_SCHEMA,
  });
  return { store: parsed ?? {}, raw };
}

function writeQuestStore(
  store: QuestStoreRecord,
  storage: QuestStorageLike | null,
  previousRaw?: string | null,
): boolean {
  if (!storage) return false;
  const entries = Object.entries(store).slice(-MAX_QUEST_BUCKETS);
  const bounded = Object.fromEntries(entries);
  const serialized = JSON.stringify(bounded);

  // Skip redundant storage writes when serialized payload is unchanged (or clearing an absent key).
  if (previousRaw === serialized || (previousRaw === null && serialized === "{}")) {
    return true;
  }

  try {
    storage.setItem(DAYDREAM_QUESTS_STORAGE_KEY, serialized);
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
  const { store } = readQuestStoreWithRaw(storage);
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
  const { store, raw } = readQuestStoreWithRaw(storage);
  const key = questProgressBucketKey(scheduleId, term);
  const validIds = sanitizeQuestList(questIds);
  if (validIds.length === 0) {
    delete store[key];
  } else {
    store[key] = validIds;
  }
  return writeQuestStore(store, storage, raw);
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
  const { store, raw } = readQuestStoreWithRaw(storage);
  const prefix = `${normalizeScheduleId(scheduleId)}::`;
  let changed = false;
  for (const key of Object.keys(store)) {
    if (key.startsWith(prefix)) {
      delete store[key];
      changed = true;
    }
  }
  return changed ? writeQuestStore(store, storage, raw) : true;
}
