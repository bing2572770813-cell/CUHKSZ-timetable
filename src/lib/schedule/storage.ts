import { safeJsonParse, stripDangerousKeys } from "../security";
import { EMPTY_STATE, sanitizePersonalBlocks } from "./state";
import type { CourseLookup, PlanState } from "./types";
import { decodeState, encodeState } from "./url-state";

const STORAGE_VERSION = 1 as const;
export const STORAGE_KEY = "cuhksz-timetable:schedules:v1";

interface SavedSchedule {
  id: string;
  name: string;
  state: PlanState;
  updatedAt: number;
}

interface ScheduleStore {
  version: typeof STORAGE_VERSION;
  activeId: string;
  schedules: SavedSchedule[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function generateId(existingIds: ReadonlySet<string>, now: number): string {
  let counter = existingIds.size + 1;
  let candidate = `plan-${now.toString(36)}-${counter}`;
  while (existingIds.has(candidate)) {
    counter += 1;
    candidate = `plan-${now.toString(36)}-${counter}`;
  }
  return candidate;
}

function nextDefaultName(schedules: readonly SavedSchedule[]): string {
  const used = new Set(schedules.map((s) => s.name));
  let index = 1;
  while (used.has(`方案 ${index}`)) index += 1;
  return `方案 ${index}`;
}

/**
 * Re-validates a PlanState through encode/decode so unknown courses, invalid section picks,
 * and corrupted overrides from older localStorage entries are safely dropped.
 */
export function sanitizePlanState(raw: unknown, courses: CourseLookup): PlanState {
  if (!raw || typeof raw !== "object") return EMPTY_STATE;
  const candidate = stripDangerousKeys(raw) as Partial<PlanState>;
  const hasSelectionsArray = Array.isArray(candidate.selections);
  const personalBlocks = sanitizePersonalBlocks(candidate.personalBlocks);
  if (!hasSelectionsArray && personalBlocks.length === 0) return EMPTY_STATE;
  const safeCandidate: PlanState = {
    selections: hasSelectionsArray
      ? candidate
          .selections!.filter(
            (item): item is PlanState["selections"][number] =>
              Boolean(item) &&
              typeof item === "object" &&
              typeof item.code === "string" &&
              typeof item.bg === "string" &&
              typeof item.fg === "string" &&
              Boolean(item.picks) &&
              typeof item.picks === "object",
          )
          .map((item) => ({
            code: item.code,
            picks: item.picks,
            bg: item.bg,
            fg: item.fg,
            ...(item.hidden === true ? { hidden: true } : {}),
          }))
      : [],
    overrides:
      candidate.overrides && typeof candidate.overrides === "object" ? candidate.overrides : {},
    ...(personalBlocks.length > 0 ? { personalBlocks } : {}),
  };
  return decodeState(encodeState(safeCandidate), courses);
}

export function parseScheduleStore(
  raw: string | null,
  courses: CourseLookup,
  now: number = Date.now(),
): ScheduleStore | null {
  if (!raw) return null;

  const parsed = safeJsonParse<unknown>(raw, { maxBytes: 512 * 1024 });
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Partial<ScheduleStore>;
  if (!Array.isArray(record.schedules) || record.schedules.length === 0) {
    return null;
  }

  const seenIds = new Set<string>();
  const schedules: SavedSchedule[] = [];
  for (const item of record.schedules) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Partial<SavedSchedule>;
    const rawId = typeof entry.id === "string" && entry.id.trim() !== "" ? entry.id.trim() : "";
    const id = rawId && !seenIds.has(rawId) ? rawId : generateId(seenIds, now);
    seenIds.add(id);
    const name =
      typeof entry.name === "string" && entry.name.trim() !== ""
        ? entry.name.trim().slice(0, 40)
        : nextDefaultName(schedules);
    const updatedAt =
      typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt)
        ? entry.updatedAt
        : now;
    schedules.push({
      id,
      name,
      state: sanitizePlanState(entry.state, courses),
      updatedAt,
    });
  }

  if (schedules.length === 0) return null;

  const activeId =
    typeof record.activeId === "string" && schedules.some((s) => s.id === record.activeId)
      ? record.activeId
      : schedules[0]!.id;

  return { version: STORAGE_VERSION, activeId, schedules };
}
