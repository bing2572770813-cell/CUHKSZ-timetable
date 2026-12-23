import { safeJsonParse, stripDangerousKeys } from "../security";
import { EMPTY_STATE, hasPlanContent, sanitizePersonalBlocks } from "./state";
import type { CourseLookup, PlanState } from "./types";
import { decodeState, encodeState } from "./url-state";

export const STORAGE_VERSION = 1 as const;
export const STORAGE_KEY = "cuhksz-timetable:schedules:v1";

export interface SavedSchedule {
  id: string;
  name: string;
  state: PlanState;
  updatedAt: number;
}

export interface ScheduleStore {
  version: typeof STORAGE_VERSION;
  activeId: string;
  schedules: SavedSchedule[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getBrowserStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function clonePlanState(state: PlanState): PlanState {
  const cloned: PlanState = {
    selections: state.selections.map((selection) => ({
      ...selection,
      picks: { ...selection.picks },
    })),
    overrides: Object.fromEntries(
      Object.entries(state.overrides).map(([code, sections]) => [
        code,
        Object.fromEntries(
          Object.entries(sections).map(([sectionId, meetings]) => [
            sectionId,
            meetings.map((meeting) => ({ ...meeting })),
          ]),
        ),
      ]),
    ),
  };
  if (state.personalBlocks && state.personalBlocks.length > 0) {
    cloned.personalBlocks = state.personalBlocks.map((pb) => ({
      ...pb,
      days: [...pb.days],
    }));
  }
  return cloned;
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

function uniqueCopyName(baseName: string, schedules: readonly SavedSchedule[]): string {
  const used = new Set(schedules.map((s) => s.name));
  const first = `${baseName} 副本`;
  if (!used.has(first)) return first;
  let index = 2;
  while (used.has(`${baseName} 副本 ${index}`)) index += 1;
  return `${baseName} 副本 ${index}`;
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
      ? candidate.selections!.filter(
          (item): item is PlanState["selections"][number] =>
            Boolean(item) &&
            typeof item === "object" &&
            typeof item.code === "string" &&
            typeof item.bg === "string" &&
            typeof item.fg === "string" &&
            Boolean(item.picks) &&
            typeof item.picks === "object",
        )
      : [],
    overrides:
      candidate.overrides && typeof candidate.overrides === "object" ? candidate.overrides : {},
    ...(personalBlocks.length > 0 ? { personalBlocks } : {}),
  };
  return decodeState(encodeState(safeCandidate), courses);
}

export function createDefaultStore(
  initialState: PlanState = EMPTY_STATE,
  now: number = Date.now(),
): ScheduleStore {
  const id = "plan-default";
  return {
    version: 1,
    activeId: id,
    schedules: [
      {
        id,
        name: "方案 1",
        state: clonePlanState(initialState),
        updatedAt: now,
      },
    ],
  };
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

export function loadScheduleStore(
  courses: CourseLookup,
  storage: StorageLike | null = getBrowserStorage(),
  now: number = Date.now(),
): ScheduleStore {
  if (!storage) return createDefaultStore(EMPTY_STATE, now);
  let raw: string | null = null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return createDefaultStore(EMPTY_STATE, now);
  }
  return parseScheduleStore(raw, courses, now) ?? createDefaultStore(EMPTY_STATE, now);
}

export function saveScheduleStore(
  store: ScheduleStore,
  storage: StorageLike | null = getBrowserStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export function getActiveSchedule(store: ScheduleStore): SavedSchedule {
  return store.schedules.find((s) => s.id === store.activeId) ?? store.schedules[0]!;
}

export function updateActiveScheduleState(
  store: ScheduleStore,
  state: PlanState,
  now: number = Date.now(),
): ScheduleStore {
  return {
    ...store,
    schedules: store.schedules.map((schedule) =>
      schedule.id === store.activeId
        ? { ...schedule, state: clonePlanState(state), updatedAt: now }
        : schedule,
    ),
  };
}

export function createSchedule(
  store: ScheduleStore,
  name?: string,
  initialState: PlanState = EMPTY_STATE,
  now: number = Date.now(),
): ScheduleStore {
  const existingIds = new Set(store.schedules.map((s) => s.id));
  const id = generateId(existingIds, now);
  const trimmed = name?.trim().slice(0, 40);
  const finalName = trimmed && trimmed.length > 0 ? trimmed : nextDefaultName(store.schedules);
  const next: SavedSchedule = {
    id,
    name: finalName,
    state: clonePlanState(initialState),
    updatedAt: now,
  };
  return {
    ...store,
    activeId: id,
    schedules: [...store.schedules, next],
  };
}

export function switchSchedule(store: ScheduleStore, id: string): ScheduleStore {
  if (store.activeId === id) return store;
  if (!store.schedules.some((s) => s.id === id)) return store;
  return { ...store, activeId: id };
}

export function renameSchedule(
  store: ScheduleStore,
  id: string,
  name: string,
  now: number = Date.now(),
): ScheduleStore {
  const trimmed = name.trim().slice(0, 40);
  if (!trimmed) return store;
  if (!store.schedules.some((s) => s.id === id)) return store;
  return {
    ...store,
    schedules: store.schedules.map((s) =>
      s.id === id ? { ...s, name: trimmed, updatedAt: now } : s,
    ),
  };
}

export function duplicateSchedule(
  store: ScheduleStore,
  id: string,
  now: number = Date.now(),
): ScheduleStore {
  const source = store.schedules.find((s) => s.id === id);
  if (!source) return store;
  const existingIds = new Set(store.schedules.map((s) => s.id));
  const newId = generateId(existingIds, now);
  const copy: SavedSchedule = {
    id: newId,
    name: uniqueCopyName(source.name, store.schedules),
    state: clonePlanState(source.state),
    updatedAt: now,
  };
  const index = store.schedules.findIndex((s) => s.id === id);
  const schedules = [...store.schedules];
  schedules.splice(index + 1, 0, copy);
  return {
    ...store,
    activeId: newId,
    schedules,
  };
}

export function deleteSchedule(
  store: ScheduleStore,
  id: string,
  now: number = Date.now(),
): ScheduleStore {
  const index = store.schedules.findIndex((s) => s.id === id);
  if (index === -1) return store;
  const remaining = store.schedules.filter((s) => s.id !== id);
  if (remaining.length === 0) {
    return createDefaultStore(EMPTY_STATE, now);
  }
  const activeId =
    store.activeId === id ? remaining[Math.min(index, remaining.length - 1)]!.id : store.activeId;
  return {
    ...store,
    activeId,
    schedules: remaining,
  };
}

function sameEncoded(a: PlanState, b: PlanState): boolean {
  const ea = encodeState(a);
  const eb = encodeState(b);
  return (
    (ea.s ?? "") === (eb.s ?? "") && (ea.o ?? "") === (eb.o ?? "") && (ea.p ?? "") === (eb.p ?? "")
  );
}

export type SharedImportAction = "noop" | "switched" | "populated" | "created";

export interface SharedImportResult {
  store: ScheduleStore;
  action: SharedImportAction;
  schedule: SavedSchedule;
}

/**
 * Integrates a timetable decoded from a shared URL into the local schedule store without
 * overwriting existing user schedules, returning metadata so the UI can explain what happened.
 */
export function importSharedScheduleWithMeta(
  store: ScheduleStore,
  sharedState: PlanState,
  now: number = Date.now(),
): SharedImportResult {
  if (!hasPlanContent(sharedState)) {
    return { store, action: "noop", schedule: getActiveSchedule(store) };
  }
  const matching = store.schedules.find((schedule) => sameEncoded(schedule.state, sharedState));
  if (matching) {
    const next = switchSchedule(store, matching.id);
    return {
      store: next,
      action: matching.id === store.activeId ? "noop" : "switched",
      schedule: getActiveSchedule(next),
    };
  }
  if (store.schedules.length === 1 && !hasPlanContent(store.schedules[0]!.state)) {
    const next = updateActiveScheduleState(store, sharedState, now);
    return { store: next, action: "populated", schedule: getActiveSchedule(next) };
  }
  const used = new Set(store.schedules.map((s) => s.name));
  let name = "分享课表";
  let index = 2;
  while (used.has(name)) {
    name = `分享课表 ${index}`;
    index += 1;
  }
  const next = createSchedule(store, name, sharedState, now);
  return { store: next, action: "created", schedule: getActiveSchedule(next) };
}

/**
 * Integrates a timetable decoded from a shared URL into the local schedule store without
 * overwriting existing user schedules.
 */
export function importSharedSchedule(
  store: ScheduleStore,
  sharedState: PlanState,
  now: number = Date.now(),
): ScheduleStore {
  return importSharedScheduleWithMeta(store, sharedState, now).store;
}

/**
 * Reconciles an external browser Back/Forward URL change against saved schedules without
 * clobbering existing saved plans.
 */
export function syncScheduleFromUrl(
  store: ScheduleStore,
  urlState: PlanState,
  now: number = Date.now(),
): ScheduleStore {
  const current = getActiveSchedule(store);
  if (sameEncoded(current.state, urlState)) return store;
  if (!hasPlanContent(urlState)) {
    const existingEmpty = store.schedules.find((s) => !hasPlanContent(s.state));
    return existingEmpty ? switchSchedule(store, existingEmpty.id) : store;
  }
  return importSharedScheduleWithMeta(store, urlState, now).store;
}
