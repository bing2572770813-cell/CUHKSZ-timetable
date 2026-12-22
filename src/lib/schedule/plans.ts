import { isHexColor, presetAt } from "./palette";
import { EMPTY_STATE } from "./state";
import {
  CUSTOM_SECTION_ID,
  SECTION_TYPES,
  type Course,
  type Meeting,
  type Overrides,
  type PlansCollection,
  type PlanState,
  type SavedPlan,
  type SectionType,
  type Selection,
} from "./types";
import { decodeState, encodeState, type PlanSearch } from "./url-state";

export const PLANS_STORAGE_KEY = "cuhksz_timetable_plans_v1";
export const MAX_PLANS = 8;
export const MAX_PLAN_NAME_LENGTH = 24;
export const DEFAULT_PLAN_ID = "plan-1";
export const DEFAULT_PLAN_NAME = "方案 A";
export const IMPORTED_PLAN_ID = "plan-imported";
export const IMPORTED_PLAN_NAME = "分享导入";

const PLAN_LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;
const MAX_MEETINGS = 12;
const MAX_LOCATION = 40;

export function clonePlanState(state: PlanState): PlanState {
  const selections: Selection[] = state.selections.map((sel) => ({
    code: sel.code,
    picks: { ...sel.picks },
    bg: sel.bg,
    fg: sel.fg,
  }));
  const overrides: Overrides = {};
  for (const [code, perSection] of Object.entries(state.overrides)) {
    overrides[code] = Object.fromEntries(
      Object.entries(perSection).map(([sectionId, meetings]) => [
        sectionId,
        meetings.map((m) => ({ ...m })),
      ]),
    );
  }
  return { selections, overrides };
}

export function createInitialCollection(initialState: PlanState = EMPTY_STATE): PlansCollection {
  return {
    plans: [
      {
        id: DEFAULT_PLAN_ID,
        name: DEFAULT_PLAN_NAME,
        state: clonePlanState(initialState),
      },
    ],
    activePlanId: DEFAULT_PLAN_ID,
  };
}

export function getActivePlan(collection: PlansCollection): SavedPlan {
  return (
    collection.plans.find((plan) => plan.id === collection.activePlanId) ??
    collection.plans[0] ?? {
      id: DEFAULT_PLAN_ID,
      name: DEFAULT_PLAN_NAME,
      state: clonePlanState(EMPTY_STATE),
    }
  );
}

function nextPlanId(plans: readonly SavedPlan[]): string {
  const used = new Set(plans.map((p) => p.id));
  for (let i = 1; i <= plans.length + 2; i += 1) {
    const candidate = `plan-${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return `plan-${Date.now()}`;
}

export function normalizePlanName(raw: string): string {
  return raw.trim().slice(0, MAX_PLAN_NAME_LENGTH);
}

function uniqueName(plans: readonly SavedPlan[], base: string): string {
  const used = new Set(plans.map((p) => p.name));
  const trimmed = normalizePlanName(base);
  if (!used.has(trimmed)) return trimmed;
  for (let i = 2; i <= 99; i += 1) {
    const suffix = ` ${i}`;
    const candidate = `${trimmed.slice(0, MAX_PLAN_NAME_LENGTH - suffix.length)}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
  return trimmed;
}

export function nextPlanName(plans: readonly SavedPlan[], duplicateOf?: string): string {
  const used = new Set(plans.map((p) => p.name));
  if (duplicateOf && !/^方案 [A-Z]$/.test(duplicateOf.trim())) {
    const base = normalizePlanName(duplicateOf);
    const suffix = " 副本";
    const withCopy = `${base.slice(0, MAX_PLAN_NAME_LENGTH - suffix.length)}${suffix}`;
    return uniqueName(plans, withCopy);
  }
  for (const letter of PLAN_LETTERS) {
    const candidate = `方案 ${letter}`;
    if (!used.has(candidate)) return candidate;
  }
  for (let i = 1; i <= 99; i += 1) {
    const candidate = `方案 ${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return DEFAULT_PLAN_NAME;
}

export function createPlan(collection: PlansCollection): PlansCollection {
  if (collection.plans.length >= MAX_PLANS) return collection;
  const id = nextPlanId(collection.plans);
  const name = nextPlanName(collection.plans);
  return {
    plans: [...collection.plans, { id, name, state: clonePlanState(EMPTY_STATE) }],
    activePlanId: id,
  };
}

export function duplicatePlan(collection: PlansCollection, planId?: string): PlansCollection {
  if (collection.plans.length >= MAX_PLANS) return collection;
  const source =
    (planId ? collection.plans.find((p) => p.id === planId) : undefined) ??
    getActivePlan(collection);
  const id = nextPlanId(collection.plans);
  const name = nextPlanName(collection.plans, source.name);
  return {
    plans: [...collection.plans, { id, name, state: clonePlanState(source.state) }],
    activePlanId: id,
  };
}

export function renamePlan(
  collection: PlansCollection,
  planId: string,
  name: string,
): PlansCollection {
  const normalized = normalizePlanName(name);
  if (!normalized) return collection;
  let changed = false;
  const plans = collection.plans.map((plan) => {
    if (plan.id !== planId) return plan;
    if (plan.name === normalized) return plan;
    changed = true;
    return { ...plan, name: normalized };
  });
  return changed ? { ...collection, plans } : collection;
}

export function deletePlan(collection: PlansCollection, planId: string): PlansCollection {
  if (collection.plans.length <= 1) return collection;
  const index = collection.plans.findIndex((p) => p.id === planId);
  if (index === -1) return collection;
  const plans = collection.plans.filter((p) => p.id !== planId);
  const activePlanId =
    collection.activePlanId === planId
      ? (plans[Math.max(0, index - 1)]?.id ?? plans[0]!.id)
      : collection.activePlanId;
  return { plans, activePlanId };
}

export function switchPlan(collection: PlansCollection, planId: string): PlansCollection {
  if (collection.activePlanId === planId) return collection;
  if (!collection.plans.some((p) => p.id === planId)) return collection;
  return { ...collection, activePlanId: planId };
}

export function updatePlanState(
  collection: PlansCollection,
  planId: string,
  updater: (prev: PlanState) => PlanState,
): PlansCollection {
  let changed = false;
  const plans = collection.plans.map((plan) => {
    if (plan.id !== planId) return plan;
    const nextState = updater(plan.state);
    if (nextState === plan.state) return plan;
    changed = true;
    return { ...plan, state: nextState };
  });
  return changed ? { ...collection, plans } : collection;
}

export function updateActivePlanState(
  collection: PlansCollection,
  updater: (prev: PlanState) => PlanState,
): PlansCollection {
  const active = getActivePlan(collection);
  return updatePlanState(collection, active.id, updater);
}

function sanitizeMeetings(raw: unknown): Meeting[] | null {
  if (!Array.isArray(raw)) return null;
  const meetings: Meeting[] = [];
  for (const item of raw.slice(0, MAX_MEETINGS)) {
    if (typeof item !== "object" || item === null) continue;
    const m = item as Record<string, unknown>;
    const { day, start, end, location } = m;
    if (typeof day !== "number" || typeof start !== "number" || typeof end !== "number") continue;
    if (!Number.isInteger(day) || !Number.isInteger(start) || !Number.isInteger(end)) continue;
    if (day < 1 || day > 6 || start < 0 || end > 24 * 60 || start >= end) continue;
    meetings.push({
      day,
      start,
      end,
      location: typeof location === "string" ? location.slice(0, MAX_LOCATION) : "",
    });
  }
  return meetings;
}

export function sanitizePlanState(raw: unknown, courses: readonly Course[]): PlanState {
  if (typeof raw !== "object" || raw === null) return clonePlanState(EMPTY_STATE);
  const record = raw as Record<string, unknown>;
  const rawSelections = Array.isArray(record["selections"]) ? record["selections"] : [];
  const selections: Selection[] = [];
  const selectedCourses: Course[] = [];
  const seenCodes = new Set<string>();

  for (const item of rawSelections) {
    if (typeof item !== "object" || item === null) continue;
    const sel = item as Record<string, unknown>;
    const code = sel["code"];
    if (typeof code !== "string" || seenCodes.has(code)) continue;
    const course = courses.find((c) => c.code === code);
    if (!course) continue;
    seenCodes.add(code);
    selectedCourses.push(course);

    const rawPicks =
      typeof sel["picks"] === "object" && sel["picks"] !== null
        ? (sel["picks"] as Record<string, unknown>)
        : {};
    const picks: Partial<Record<SectionType, string>> = {};
    for (const type of SECTION_TYPES) {
      const ofType = course.sections.filter((s) => s.type === type);
      const pickedId = rawPicks[type];
      const matched =
        (typeof pickedId === "string" ? ofType.find((s) => s.id === pickedId) : undefined) ??
        ofType[0];
      if (matched) picks[type] = matched.id;
    }

    const preset = presetAt(selections.length);
    const bg = typeof sel["bg"] === "string" ? sel["bg"].toLowerCase() : "";
    const fg = typeof sel["fg"] === "string" ? sel["fg"].toLowerCase() : "";
    selections.push({
      code: course.code,
      picks,
      bg: isHexColor(bg) ? bg : preset.bg,
      fg: isHexColor(fg) ? fg : preset.fg,
    });
  }

  const overrides: Overrides = {};
  const rawOverrides = record["overrides"];
  if (typeof rawOverrides === "object" && rawOverrides !== null) {
    const overrideMap = rawOverrides as Record<string, unknown>;
    for (const course of selectedCourses) {
      const perCourse = overrideMap[course.code];
      if (typeof perCourse !== "object" || perCourse === null) continue;
      const result: Record<string, Meeting[]> = {};
      for (const [sectionId, rawMeetings] of Object.entries(perCourse as Record<string, unknown>)) {
        const known =
          sectionId === CUSTOM_SECTION_ID || course.sections.some((s) => s.id === sectionId);
        const meetings = sanitizeMeetings(rawMeetings);
        if (known && meetings) result[sectionId] = meetings;
      }
      if (Object.keys(result).length > 0) overrides[course.code] = result;
    }
  }

  return { selections, overrides };
}

export function parseStoredPlans(
  raw: string | null,
  courses: readonly Course[],
): PlansCollection | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record["plans"])) return null;

  const plans: SavedPlan[] = [];
  const seenIds = new Set<string>();
  for (const item of record["plans"]) {
    if (plans.length >= MAX_PLANS + 1) break;
    if (typeof item !== "object" || item === null) continue;
    const p = item as Record<string, unknown>;
    const rawId = typeof p["id"] === "string" ? p["id"].trim() : "";
    if (!rawId || seenIds.has(rawId)) continue;
    const rawName = typeof p["name"] === "string" ? normalizePlanName(p["name"]) : "";
    seenIds.add(rawId);
    plans.push({
      id: rawId,
      name: rawName || nextPlanName(plans),
      state: sanitizePlanState(p["state"], courses),
    });
  }

  if (plans.length === 0) return null;
  const rawActiveId = typeof record["activePlanId"] === "string" ? record["activePlanId"] : "";
  const activePlanId = plans.some((p) => p.id === rawActiveId) ? rawActiveId : plans[0]!.id;
  return { plans, activePlanId };
}

function sameEncodedSearch(a: PlanSearch, b: PlanSearch): boolean {
  return (a.s ?? "") === (b.s ?? "") && (a.o ?? "") === (b.o ?? "");
}

export function reconcilePlansWithUrl(
  stored: PlansCollection | null,
  search: PlanSearch,
  courses: readonly Course[],
): { collection: PlansCollection; importedFromUrl: boolean } {
  const hasUrlParams = Boolean(search.s || search.o);
  if (!stored) {
    return {
      collection: createInitialCollection(decodeState(search, courses)),
      importedFromUrl: false,
    };
  }
  if (!hasUrlParams) {
    return { collection: stored, importedFromUrl: false };
  }

  const urlState = decodeState(search, courses);
  if (urlState.selections.length === 0) {
    return { collection: stored, importedFromUrl: false };
  }

  const activePlan = getActivePlan(stored);
  if (sameEncodedSearch(encodeState(urlState), encodeState(activePlan.state))) {
    return { collection: stored, importedFromUrl: false };
  }

  const existingImported = stored.plans.find((p) => p.id === IMPORTED_PLAN_ID);
  if (existingImported) {
    return {
      collection: {
        plans: stored.plans.map((plan) =>
          plan.id === IMPORTED_PLAN_ID ? { ...plan, state: clonePlanState(urlState) } : plan,
        ),
        activePlanId: IMPORTED_PLAN_ID,
      },
      importedFromUrl: true,
    };
  }

  const importedPlan: SavedPlan = {
    id: IMPORTED_PLAN_ID,
    name: uniqueName(stored.plans, IMPORTED_PLAN_NAME),
    state: clonePlanState(urlState),
  };
  return {
    collection: {
      plans: [...stored.plans, importedPlan],
      activePlanId: IMPORTED_PLAN_ID,
    },
    importedFromUrl: true,
  };
}

export function loadStoredPlans(courses: readonly Course[]): PlansCollection | null {
  if (typeof window === "undefined") return null;
  try {
    return parseStoredPlans(window.localStorage.getItem(PLANS_STORAGE_KEY), courses);
  } catch {
    return null;
  }
}

export function saveStoredPlans(collection: PlansCollection): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PLANS_STORAGE_KEY, JSON.stringify(collection));
  } catch {
    // ignore storage quota or availability errors
  }
}
