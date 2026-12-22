import { beforeEach, describe, expect, it, vi } from "vitest";

import { COURSES } from "@/lib/schedule/courses";
import {
  DEFAULT_VIEW_PREFERENCES,
  hasUrlPlanSearch,
  loadStoredPlan,
  PLAN_STORAGE_KEY,
  resolveHydratedPlan,
  saveStoredPlan,
  type ViewPreferences,
} from "@/lib/schedule/local-storage";
import { addCourse, EMPTY_STATE, setColors, setMeetings } from "@/lib/schedule/state";
import type { Course, PlanState } from "@/lib/schedule/types";
import { decodeState, encodeState } from "@/lib/schedule/url-state";

function sampleCourse(index = 0): Course {
  const found = COURSES.filter((c) => c.sections.length > 0)[index];
  if (!found) throw new Error(`missing sample course at ${index}`);
  return found;
}

describe("localStorage timetable persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("round-trips encoded timetable state and view preferences", () => {
    const courseA = sampleCourse(0);
    const courseB = sampleCourse(1);
    let plan: PlanState = addCourse(EMPTY_STATE, courseA);
    plan = addCourse(plan, courseB);
    plan = setColors(plan, courseA.code, { bg: "#123456", fg: "#abcdef" });
    const sectionId = courseA.sections[0]!.id;
    plan = setMeetings(plan, courseA.code, sectionId, [
      { day: 2, start: 600, end: 680, location: "TB 101" },
    ]);

    const encoded = encodeState(plan);
    const prefs: ViewPreferences = {
      selectedTerm: "FALL",
      selectedLevel: "UG",
      mainView: "split",
    };

    saveStoredPlan(encoded, prefs);

    const loaded = loadStoredPlan();
    expect(loaded).not.toBeNull();
    expect(loaded).toEqual({
      version: 1,
      s: encoded.s ?? "",
      o: encoded.o ?? "",
      ...prefs,
    });

    const hydrated = resolveHydratedPlan({}, COURSES);
    expect(hydrated.source).toBe("storage");
    expect(hydrated.prefs).toEqual(prefs);
    expect(hydrated.state).toEqual(decodeState(encoded, COURSES));
  });

  it("gives URL query parameters (?s= or ?o=) precedence over localStorage", () => {
    const savedCourse = sampleCourse(0);
    const urlCourse = sampleCourse(1);

    const savedPlan = addCourse(EMPTY_STATE, savedCourse);
    saveStoredPlan(encodeState(savedPlan), {
      selectedTerm: "SPRING",
      selectedLevel: "PG",
      mainView: "progress",
    });

    const urlSearch = encodeState(addCourse(EMPTY_STATE, urlCourse));
    expect(hasUrlPlanSearch(urlSearch)).toBe(true);

    const hydratedFromS = resolveHydratedPlan(urlSearch, COURSES);
    expect(hydratedFromS.source).toBe("url");
    expect(hydratedFromS.state.selections.map((s) => s.code)).toEqual([urlCourse.code]);
    expect(hydratedFromS.prefs).toEqual(DEFAULT_VIEW_PREFERENCES);

    expect(hasUrlPlanSearch({ o: "e30" })).toBe(true);
    const hydratedFromO = resolveHydratedPlan({ o: "e30" }, COURSES);
    expect(hydratedFromO.source).toBe("url");
    expect(hydratedFromO.state.selections).toEqual([]);
  });

  it("restores saved state on bare / and drops stale course codes via decodeState", () => {
    const validCourse = sampleCourse(0);
    const validEncoded = encodeState(addCourse(EMPTY_STATE, validCourse));
    const staleS = `NONEXISTENT9999-FALL_L01-112233-ffffff~${validEncoded.s}`;

    saveStoredPlan(
      { s: staleS },
      { selectedTerm: "FALL", selectedLevel: "ALL", mainView: "progress" },
    );

    expect(hasUrlPlanSearch({})).toBe(false);
    const hydrated = resolveHydratedPlan({}, COURSES);
    expect(hydrated.source).toBe("storage");
    expect(hydrated.state.selections.map((s) => s.code)).toEqual([validCourse.code]);
    expect(hydrated.prefs).toEqual({
      selectedTerm: "FALL",
      selectedLevel: "ALL",
      mainView: "progress",
    });
  });

  it("writes empty s and o fields on clear so cleared courses stay cleared on reload", () => {
    const course = sampleCourse(0);
    const prefs: ViewPreferences = {
      selectedTerm: "SPRING",
      selectedLevel: "UG",
      mainView: "schedule",
    };

    saveStoredPlan(encodeState(addCourse(EMPTY_STATE, course)), prefs);
    expect(loadStoredPlan()?.s).not.toBe("");

    // Simulate clearTimetable writing empty s and o while preserving view preferences
    saveStoredPlan({ s: "", o: "" }, prefs);

    const raw = window.localStorage.getItem(PLAN_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!) as Record<string, unknown>;
    expect(parsed["s"]).toBe("");
    expect(parsed["o"]).toBe("");

    const reloaded = resolveHydratedPlan({}, COURSES);
    expect(reloaded.source).toBe("storage");
    expect(reloaded.state).toEqual(EMPTY_STATE);
    expect(reloaded.prefs).toEqual(prefs);
  });

  it("recovers safely from corrupt JSON, wrong version, and invalid preference values", () => {
    window.localStorage.setItem(PLAN_STORAGE_KEY, "{not valid json");
    expect(loadStoredPlan()).toBeNull();
    expect(resolveHydratedPlan({}, COURSES)).toEqual({
      state: EMPTY_STATE,
      prefs: DEFAULT_VIEW_PREFERENCES,
      source: "default",
    });

    window.localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(["unexpected-array"]));
    expect(loadStoredPlan()).toBeNull();

    window.localStorage.setItem(
      PLAN_STORAGE_KEY,
      JSON.stringify({ version: 99, s: "CSC3050", o: "" }),
    );
    expect(loadStoredPlan()).toBeNull();

    window.localStorage.setItem(
      PLAN_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        s: 12345,
        o: null,
        selectedTerm: "WINTER",
        selectedLevel: "PHD",
        mainView: "unknown",
      }),
    );
    expect(loadStoredPlan()).toEqual({
      version: 1,
      s: "",
      o: "",
      ...DEFAULT_VIEW_PREFERENCES,
    });
  });

  it("handles localStorage exceptions without throwing", () => {
    const getSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Access denied", "SecurityError");
    });
    const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });

    expect(() => loadStoredPlan()).not.toThrow();
    expect(loadStoredPlan()).toBeNull();

    expect(() => saveStoredPlan({ s: "CSC3050" }, DEFAULT_VIEW_PREFERENCES)).not.toThrow();

    expect(getSpy).toHaveBeenCalled();
    expect(setSpy).toHaveBeenCalled();
  });
});
