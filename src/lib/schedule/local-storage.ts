import type { Course, PlanState } from "./types";
import { decodeState, type PlanSearch } from "./url-state";

export const PLAN_STORAGE_KEY = "cuhksz_timetable_plan_v1";

export type SelectedTerm = "ALL" | "FALL" | "SPRING";
export type SelectedLevel = "ALL" | "UG" | "PG";
export type MainView = "schedule" | "progress" | "split";

export interface ViewPreferences {
  selectedTerm: SelectedTerm;
  selectedLevel: SelectedLevel;
  mainView: MainView;
}

export interface StoredPlan extends ViewPreferences {
  version: 1;
  s: string;
  o: string;
}

export const DEFAULT_VIEW_PREFERENCES: ViewPreferences = {
  selectedTerm: "ALL",
  selectedLevel: "ALL",
  mainView: "schedule",
};

const VALID_TERMS = new Set<SelectedTerm>(["ALL", "FALL", "SPRING"]);
const VALID_LEVELS = new Set<SelectedLevel>(["ALL", "UG", "PG"]);
const VALID_VIEWS = new Set<MainView>(["schedule", "progress", "split"]);

function isSelectedTerm(value: unknown): value is SelectedTerm {
  return typeof value === "string" && VALID_TERMS.has(value as SelectedTerm);
}

function isSelectedLevel(value: unknown): value is SelectedLevel {
  return typeof value === "string" && VALID_LEVELS.has(value as SelectedLevel);
}

function isMainView(value: unknown): value is MainView {
  return typeof value === "string" && VALID_VIEWS.has(value as MainView);
}

export function hasUrlPlanSearch(search: PlanSearch): boolean {
  return (
    (typeof search.s === "string" && search.s !== "") ||
    (typeof search.o === "string" && search.o !== "")
  );
}

export function storedPlanToSearch(stored: Pick<StoredPlan, "s" | "o">): PlanSearch {
  const search: PlanSearch = {};
  if (stored.s !== "") search.s = stored.s;
  if (stored.o !== "") search.o = stored.o;
  return search;
}

export function loadStoredPlan(): StoredPlan | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PLAN_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (record["version"] !== 1) return null;

    const rawS = record["s"];
    const rawO = record["o"];
    const rawTerm = record["selectedTerm"];
    const rawLevel = record["selectedLevel"];
    const rawView = record["mainView"];

    return {
      version: 1,
      s: typeof rawS === "string" ? rawS : "",
      o: typeof rawO === "string" ? rawO : "",
      selectedTerm: isSelectedTerm(rawTerm) ? rawTerm : DEFAULT_VIEW_PREFERENCES.selectedTerm,
      selectedLevel: isSelectedLevel(rawLevel) ? rawLevel : DEFAULT_VIEW_PREFERENCES.selectedLevel,
      mainView: isMainView(rawView) ? rawView : DEFAULT_VIEW_PREFERENCES.mainView,
    };
  } catch {
    return null;
  }
}

export function saveStoredPlan(search: PlanSearch, prefs: ViewPreferences): void {
  if (typeof window === "undefined") return;
  const payload: StoredPlan = {
    version: 1,
    s: typeof search.s === "string" ? search.s : "",
    o: typeof search.o === "string" ? search.o : "",
    selectedTerm: isSelectedTerm(prefs.selectedTerm)
      ? prefs.selectedTerm
      : DEFAULT_VIEW_PREFERENCES.selectedTerm,
    selectedLevel: isSelectedLevel(prefs.selectedLevel)
      ? prefs.selectedLevel
      : DEFAULT_VIEW_PREFERENCES.selectedLevel,
    mainView: isMainView(prefs.mainView) ? prefs.mainView : DEFAULT_VIEW_PREFERENCES.mainView,
  };
  try {
    window.localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors (e.g., private browsing or quota exceeded).
  }
}

export interface HydratedPlanResult {
  state: PlanState;
  prefs: ViewPreferences;
  source: "url" | "storage" | "default";
}

export function resolveHydratedPlan(
  search: PlanSearch,
  courses: readonly Course[],
): HydratedPlanResult {
  if (hasUrlPlanSearch(search)) {
    return {
      state: decodeState(search, courses),
      prefs: { ...DEFAULT_VIEW_PREFERENCES },
      source: "url",
    };
  }
  const stored = loadStoredPlan();
  if (stored) {
    return {
      state: decodeState(storedPlanToSearch(stored), courses),
      prefs: {
        selectedTerm: stored.selectedTerm,
        selectedLevel: stored.selectedLevel,
        mainView: stored.mainView,
      },
      source: "storage",
    };
  }
  return {
    state: decodeState(search, courses),
    prefs: { ...DEFAULT_VIEW_PREFERENCES },
    source: "default",
  };
}
