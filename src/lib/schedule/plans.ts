import { safeJsonParse, sanitizePlainText, stripDangerousKeys } from "../security";
import { EMPTY_STATE, getCourse, hasPlanContent } from "./state";
import { parseScheduleStore, sanitizePlanState, STORAGE_KEY, type StorageLike } from "./storage";
import type { CourseLookup, PlanState } from "./types";
import { decodeState, type PlanSearch } from "./url-state";

export const PLAN_STORAGE_VERSION = 1 as const;
export const PLAN_STORAGE_KEY = "cuhksz-timetable:plans:v1";
export const PLAN_PERSIST_DEBOUNCE_MS = 150;
export const MAX_PLANS = 4;
export const MAX_PLAN_NAME_LENGTH = 30;

export const DEFAULT_PLAN_NAMES = ["Plan A", "Plan B", "Plan C", "Plan D"] as const;

/** Legacy single-schedule storage keys migrated automatically into Plan A. */
export const LEGACY_SINGLE_STORAGE_KEYS: readonly string[] = [
  "cuhksz-timetable:state",
  "cuhksz-timetable:schedule",
  "cuhksz-timetable:v1",
];

export interface SchedulePlan {
  id: string;
  name: string;
  state: PlanState;
  updatedAt: number;
}

export interface PlansStore {
  version: typeof PLAN_STORAGE_VERSION;
  activeId: string;
  plans: SchedulePlan[];
}

export interface PlanStats {
  courseCount: number;
  credits: number;
}

export interface ImportPlanResult {
  store: PlansStore;
  plan: SchedulePlan;
  replaced: boolean;
}

function getBrowserStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function clonePlanState(state: PlanState): PlanState {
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

function generatePlanId(existingIds: ReadonlySet<string>, now: number): string {
  const letters = ["a", "b", "c", "d"];
  for (const letter of letters) {
    const candidate = `plan-${letter}`;
    if (!existingIds.has(candidate)) return candidate;
  }
  let counter = existingIds.size + 1;
  let candidate = `plan-${now.toString(36)}-${counter}`;
  while (existingIds.has(candidate)) {
    counter += 1;
    candidate = `plan-${now.toString(36)}-${counter}`;
  }
  return candidate;
}

export function nextDefaultPlanName(plans: readonly SchedulePlan[]): string {
  const used = new Set(plans.map((p) => p.name));
  for (const label of DEFAULT_PLAN_NAMES) {
    if (!used.has(label)) return label;
  }
  let index = plans.length + 1;
  while (used.has(`Plan ${index}`)) index += 1;
  return `Plan ${index}`;
}

function uniquePlanName(desired: string, plans: readonly SchedulePlan[]): string {
  const clean = sanitizePlainText(desired, MAX_PLAN_NAME_LENGTH).trim();
  if (!clean) return nextDefaultPlanName(plans);
  const used = new Set(plans.map((p) => p.name));
  if (!used.has(clean)) return clean;
  let index = 2;
  while (used.has(`${clean} (${index})`.slice(0, MAX_PLAN_NAME_LENGTH))) index += 1;
  return `${clean} (${index})`.slice(0, MAX_PLAN_NAME_LENGTH);
}

export function createDefaultPlansStore(
  initialState: PlanState = EMPTY_STATE,
  now: number = Date.now(),
): PlansStore {
  return {
    version: PLAN_STORAGE_VERSION,
    activeId: "plan-a",
    plans: [
      {
        id: "plan-a",
        name: DEFAULT_PLAN_NAMES[0],
        state: clonePlanState(initialState),
        updatedAt: now,
      },
    ],
  };
}

export function getActivePlan(store: PlansStore): SchedulePlan {
  return store.plans.find((p) => p.id === store.activeId) ?? store.plans[0]!;
}

export function computePlanStats(plan: SchedulePlan, courses: CourseLookup): PlanStats {
  let credits = 0;
  for (const sel of plan.state.selections) {
    credits += getCourse(courses, sel.code)?.credits ?? 0;
  }
  return {
    courseCount: plan.state.selections.length,
    credits,
  };
}

/**
 * Attempts to interpret a legacy single-schedule JSON payload (either a raw `PlanState`
 * object `{ selections, overrides }` or a serialized `{ s, o }` search object) into a `PlanState`.
 */
function parseLegacySingleState(raw: string | null, courses: CourseLookup): PlanState | null {
  if (!raw) return null;
  const parsed = safeJsonParse<unknown>(raw, { maxBytes: 512 * 1024 });
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = stripDangerousKeys(parsed) as Record<string, unknown>;
  if (Array.isArray(record["selections"]) || Array.isArray(record["personalBlocks"])) {
    return sanitizePlanState(record, courses);
  }
  if (typeof record["s"] === "string" || typeof record["p"] === "string") {
    const search: PlanSearch = {};
    if (typeof record["s"] === "string") search.s = record["s"];
    if (typeof record["o"] === "string") search.o = record["o"];
    if (typeof record["p"] === "string") search.p = record["p"];
    return decodeState(search, courses);
  }
  return null;
}

export function parsePlansStore(
  raw: string | null,
  courses: CourseLookup,
  now: number = Date.now(),
): PlansStore | null {
  if (!raw) return null;
  const parsed = safeJsonParse<unknown>(raw, { maxBytes: 512 * 1024 });
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = stripDangerousKeys(parsed) as Partial<PlansStore> & Record<string, unknown>;

  // Backward-compatible: if the key holds a legacy single-schedule PlanState, wrap it as Plan A.
  if (!Array.isArray(record.plans)) {
    const legacyState = parseLegacySingleState(raw, courses);
    if (legacyState && hasPlanContent(legacyState)) {
      return createDefaultPlansStore(legacyState, now);
    }
    return null;
  }

  if (record.plans.length === 0) return null;

  const seenIds = new Set<string>();
  const plans: SchedulePlan[] = [];
  for (const item of record.plans.slice(0, MAX_PLANS)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const entry = item as Partial<SchedulePlan>;
    const rawId = typeof entry.id === "string" ? entry.id.trim() : "";
    const id = rawId && !seenIds.has(rawId) ? rawId : generatePlanId(seenIds, now);
    seenIds.add(id);
    const rawName =
      typeof entry.name === "string" ? sanitizePlainText(entry.name, MAX_PLAN_NAME_LENGTH) : "";
    const name = rawName || nextDefaultPlanName(plans);
    const updatedAt =
      typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt)
        ? entry.updatedAt
        : now;
    plans.push({
      id,
      name,
      state: sanitizePlanState(entry.state, courses),
      updatedAt,
    });
  }

  if (plans.length === 0) return null;

  const activeId =
    typeof record.activeId === "string" && plans.some((p) => p.id === record.activeId)
      ? record.activeId
      : plans[0]!.id;

  return {
    version: PLAN_STORAGE_VERSION,
    activeId,
    plans,
  };
}

/**
 * Migrates data from the earlier `cuhksz-timetable:schedules:v1` store or legacy single-schedule
 * keys into a `PlansStore` so existing users keep every course with zero data loss.
 */
export function migrateLegacyStorage(
  storage: StorageLike,
  courses: CourseLookup,
  now: number = Date.now(),
): PlansStore | null {
  try {
    const v1Raw = storage.getItem(STORAGE_KEY);
    if (v1Raw) {
      const legacyStore = parseScheduleStore(v1Raw, courses, now);
      if (legacyStore && legacyStore.schedules.length > 0) {
        const sliced = legacyStore.schedules.slice(0, MAX_PLANS);
        const plans: SchedulePlan[] = sliced.map((sched, index) => {
          const isDefaultChineseName =
            sched.name === `方案 ${index + 1}` && index < DEFAULT_PLAN_NAMES.length;
          return {
            id: sched.id,
            name: isDefaultChineseName
              ? DEFAULT_PLAN_NAMES[index]!
              : sanitizePlainText(sched.name, MAX_PLAN_NAME_LENGTH) ||
                DEFAULT_PLAN_NAMES[index] ||
                `Plan ${index + 1}`,
            state: clonePlanState(sched.state),
            updatedAt: sched.updatedAt,
          };
        });
        const activeId = plans.some((p) => p.id === legacyStore.activeId)
          ? legacyStore.activeId
          : plans[0]!.id;
        return { version: PLAN_STORAGE_VERSION, activeId, plans };
      }
    }
  } catch {
    // Ignore storage read errors and try single-schedule fallback keys.
  }

  for (const key of LEGACY_SINGLE_STORAGE_KEYS) {
    try {
      const raw = storage.getItem(key);
      const state = parseLegacySingleState(raw, courses);
      if (state && hasPlanContent(state)) {
        return createDefaultPlansStore(state, now);
      }
    } catch {
      // Ignore individual key errors.
    }
  }

  return null;
}

export function loadPlansStore(
  courses: CourseLookup,
  storage: StorageLike | null = getBrowserStorage(),
  now: number = Date.now(),
): PlansStore {
  if (!storage) return createDefaultPlansStore(EMPTY_STATE, now);
  try {
    const raw = storage.getItem(PLAN_STORAGE_KEY);
    const parsed = parsePlansStore(raw, courses, now);
    if (parsed) return parsed;
  } catch {
    return createDefaultPlansStore(EMPTY_STATE, now);
  }
  return migrateLegacyStorage(storage, courses, now) ?? createDefaultPlansStore(EMPTY_STATE, now);
}

export function saveSerializedPlansStore(
  serialized: string,
  storage: StorageLike | null = getBrowserStorage(),
  onWriteError?: (error: unknown) => void,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PLAN_STORAGE_KEY, serialized);
    return true;
  } catch (error: unknown) {
    onWriteError?.(error);
    return false;
  }
}

export function savePlansStore(
  store: PlansStore,
  storage: StorageLike | null = getBrowserStorage(),
): boolean {
  if (!storage) return false;
  return saveSerializedPlansStore(JSON.stringify(store), storage);
}

export interface DebouncedPlansPersisterOptions {
  delayMs?: number;
  storage?: StorageLike | null;
  initialPersistedJson?: string | null;
  /** Called whenever a localStorage write attempt fails (e.g. QuotaExceededError or private mode). */
  onWriteError?: (error: unknown) => void;
}

export interface DebouncedPlansPersister {
  schedule: (store: PlansStore) => void;
  flush: () => boolean;
  cancel: () => void;
  setLastPersistedJson: (serialized: string | null) => void;
  getLastPersistedJson: () => string | null;
}

/**
 * Coalesces rapid `PlansStore` updates (e.g., color-picker drags) behind a debounce timer,
 * serializes the snapshot once per write, and supports synchronous flushing on page exit.
 */
export function createDebouncedPlansPersister(
  options: DebouncedPlansPersisterOptions = {},
): DebouncedPlansPersister {
  const delayMs = options.delayMs ?? PLAN_PERSIST_DEBOUNCE_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingStore: PlansStore | null = null;
  let lastPersistedJson: string | null = options.initialPersistedJson ?? null;

  const resolveStorage = (): StorageLike | null =>
    options.storage !== undefined ? options.storage : getBrowserStorage();

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const flush = (): boolean => {
    clearTimer();
    const store = pendingStore;
    if (!store) return false;
    pendingStore = null;

    const serialized = JSON.stringify(store);
    if (serialized === lastPersistedJson) return false;

    const saved = saveSerializedPlansStore(serialized, resolveStorage(), options.onWriteError);
    if (saved) {
      lastPersistedJson = serialized;
    }
    return saved;
  };

  const schedule = (store: PlansStore) => {
    pendingStore = store;
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      flush();
    }, delayMs);
  };

  const cancel = () => {
    clearTimer();
    pendingStore = null;
  };

  return {
    schedule,
    flush,
    cancel,
    setLastPersistedJson: (serialized) => {
      lastPersistedJson = serialized;
    },
    getLastPersistedJson: () => lastPersistedJson,
  };
}

export function switchPlan(store: PlansStore, id: string): PlansStore {
  if (store.activeId === id) return store;
  if (!store.plans.some((p) => p.id === id)) return store;
  return { ...store, activeId: id };
}

/**
 * Updates the active plan's state using structural sharing (all `state.ts` updaters are
 * immutable), preserving reference equality of unchanged selections/overrides for React.memo.
 */
export function updateActivePlanState(
  store: PlansStore,
  state: PlanState,
  now: number = Date.now(),
): PlansStore {
  let changed = false;
  const plans = store.plans.map((plan) => {
    if (plan.id !== store.activeId) return plan;
    if (plan.state === state) return plan;
    changed = true;
    return { ...plan, state, updatedAt: now };
  });
  return changed ? { ...store, plans } : store;
}

/**
 * Updates a specific plan by `planId` using structural sharing.
 * Returns `store` unchanged if `planId` no longer exists or the updater returns the same state.
 */
export function updatePlanStateById(
  store: PlansStore,
  planId: string,
  updater: (prev: PlanState) => PlanState,
  now: number = Date.now(),
): PlansStore {
  let changed = false;
  const plans = store.plans.map((plan) => {
    if (plan.id !== planId) return plan;
    const nextState = updater(plan.state);
    if (nextState === plan.state) return plan;
    changed = true;
    return { ...plan, state: nextState, updatedAt: now };
  });
  return changed ? { ...store, plans } : store;
}

export interface TransferCourseResult {
  store: PlansStore;
  status: "transferred" | "duplicate" | "noop";
}

/**
 * Copies or moves a single selected course from `sourcePlanId` to `targetPlanId`,
 * preserving section picks, custom colors, hidden state, and meeting overrides.
 */
export function transferCourseBetweenPlans(
  store: PlansStore,
  sourcePlanId: string,
  targetPlanId: string,
  code: string,
  mode: "copy" | "move",
  now: number = Date.now(),
): TransferCourseResult {
  if (sourcePlanId === targetPlanId) return { store, status: "noop" };
  const sourcePlan = store.plans.find((p) => p.id === sourcePlanId);
  const targetPlan = store.plans.find((p) => p.id === targetPlanId);
  if (!sourcePlan || !targetPlan) return { store, status: "noop" };

  const sourceSelection = sourcePlan.state.selections.find((s) => s.code === code);
  if (!sourceSelection) return { store, status: "noop" };

  if (targetPlan.state.selections.some((s) => s.code === code)) {
    return { store, status: "duplicate" };
  }

  const clonedSelection = {
    ...sourceSelection,
    picks: { ...sourceSelection.picks },
  };
  const sourceOverrides = sourcePlan.state.overrides[code];
  const clonedOverrides = sourceOverrides
    ? Object.fromEntries(
        Object.entries(sourceOverrides).map(([sectionId, meetings]) => [
          sectionId,
          meetings.map((meeting) => ({ ...meeting })),
        ]),
      )
    : undefined;

  const plans = store.plans.map((plan) => {
    if (plan.id === targetPlanId) {
      const nextTargetState: PlanState = {
        ...plan.state,
        selections: [...plan.state.selections, clonedSelection],
        overrides: clonedOverrides
          ? { ...plan.state.overrides, [code]: clonedOverrides }
          : plan.state.overrides,
      };
      return { ...plan, state: nextTargetState, updatedAt: now };
    }
    if (mode === "move" && plan.id === sourcePlanId) {
      const nextOverrides =
        code in plan.state.overrides
          ? Object.fromEntries(Object.entries(plan.state.overrides).filter(([key]) => key !== code))
          : plan.state.overrides;
      const nextSourceState: PlanState = {
        ...plan.state,
        selections: plan.state.selections.filter((s) => s.code !== code),
        overrides: nextOverrides,
      };
      return { ...plan, state: nextSourceState, updatedAt: now };
    }
    return plan;
  });

  return { store: { ...store, plans }, status: "transferred" };
}

export function createPlan(
  store: PlansStore,
  name?: string,
  initialState: PlanState = EMPTY_STATE,
  now: number = Date.now(),
): PlansStore {
  if (store.plans.length >= MAX_PLANS) return store;
  const existingIds = new Set(store.plans.map((p) => p.id));
  const id = generatePlanId(existingIds, now);
  const finalName = name ? uniquePlanName(name, store.plans) : nextDefaultPlanName(store.plans);
  const created: SchedulePlan = {
    id,
    name: finalName,
    state: clonePlanState(initialState),
    updatedAt: now,
  };
  return {
    ...store,
    activeId: id,
    plans: [...store.plans, created],
  };
}

export function duplicatePlan(store: PlansStore, id: string, now: number = Date.now()): PlansStore {
  if (store.plans.length >= MAX_PLANS) return store;
  const source = store.plans.find((p) => p.id === id);
  if (!source) return store;
  const existingIds = new Set(store.plans.map((p) => p.id));
  const newId = generatePlanId(existingIds, now);
  const copy: SchedulePlan = {
    id: newId,
    name: nextDefaultPlanName(store.plans),
    state: clonePlanState(source.state),
    updatedAt: now,
  };
  return {
    ...store,
    activeId: newId,
    plans: [...store.plans, copy],
  };
}

export function renamePlan(
  store: PlansStore,
  id: string,
  name: string,
  now: number = Date.now(),
): PlansStore {
  const clean = sanitizePlainText(name, MAX_PLAN_NAME_LENGTH).trim();
  if (!clean) return store;
  if (!store.plans.some((p) => p.id === id)) return store;
  return {
    ...store,
    plans: store.plans.map((plan) =>
      plan.id === id ? { ...plan, name: clean, updatedAt: now } : plan,
    ),
  };
}

export function clearPlan(store: PlansStore, id: string, now: number = Date.now()): PlansStore {
  if (!store.plans.some((p) => p.id === id)) return store;
  return {
    ...store,
    plans: store.plans.map((plan) =>
      plan.id === id ? { ...plan, state: clonePlanState(EMPTY_STATE), updatedAt: now } : plan,
    ),
  };
}

export function deletePlan(store: PlansStore, id: string, now: number = Date.now()): PlansStore {
  const index = store.plans.findIndex((p) => p.id === id);
  if (index === -1) return store;
  const remaining = store.plans.filter((p) => p.id !== id);
  if (remaining.length === 0) {
    return createDefaultPlansStore(EMPTY_STATE, now);
  }
  const activeId =
    store.activeId === id ? remaining[Math.min(index, remaining.length - 1)]!.id : store.activeId;
  return {
    ...store,
    activeId,
    plans: remaining,
  };
}

/**
 * Explicitly replaces the currently active plan with the given name and state.
 */
export function replaceActivePlanWithState(
  store: PlansStore,
  name: string,
  state: PlanState,
  now: number = Date.now(),
): ImportPlanResult {
  const active = getActivePlan(store);
  const others = store.plans.filter((p) => p.id !== active.id);
  const finalName = uniquePlanName(name, others);
  const updated: SchedulePlan = {
    ...active,
    name: finalName,
    state: clonePlanState(state),
    updatedAt: now,
  };
  const next: PlansStore = {
    ...store,
    activeId: updated.id,
    plans: store.plans.map((p) => (p.id === updated.id ? updated : p)),
  };
  return { store: next, plan: updated, replaced: true };
}

/**
 * Imports a shared plan non-destructively:
 * - If fewer than `MAX_PLANS` plans exist, appends a new plan slot and activates it.
 * - Else if an empty plan slot exists, populates that empty slot and activates it.
 * - Else (all 4 slots contain courses), replaces the currently active plan and flags `replaced: true`.
 */
export function importPlanIntoStore(
  store: PlansStore,
  name: string,
  state: PlanState,
  now: number = Date.now(),
): ImportPlanResult {
  if (store.plans.length < MAX_PLANS) {
    const next = createPlan(store, name, state, now);
    return { store: next, plan: getActivePlan(next), replaced: false };
  }

  const emptySlot = store.plans.find((p) => !hasPlanContent(p.state));
  if (emptySlot) {
    const others = store.plans.filter((p) => p.id !== emptySlot.id);
    const finalName = uniquePlanName(name, others);
    const updated: SchedulePlan = {
      ...emptySlot,
      name: finalName,
      state: clonePlanState(state),
      updatedAt: now,
    };
    const next: PlansStore = {
      ...store,
      activeId: updated.id,
      plans: store.plans.map((p) => (p.id === updated.id ? updated : p)),
    };
    return { store: next, plan: updated, replaced: false };
  }

  return replaceActivePlanWithState(store, name, state, now);
}
