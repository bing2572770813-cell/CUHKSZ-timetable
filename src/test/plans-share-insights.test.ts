import { describe, expect, it, vi } from "vitest";

import { computeScheduleInsights } from "@/lib/schedule/analytics";
import {
  clearPlan,
  computePlanStats,
  createDebouncedPlansPersister,
  createDefaultPlansStore,
  createPlan,
  deletePlan,
  duplicatePlan,
  getActivePlan,
  importPlanIntoStore,
  LEGACY_SINGLE_STORAGE_KEYS,
  loadPlansStore,
  MAX_PLANS,
  parsePlansStore,
  PLAN_PERSIST_DEBOUNCE_MS,
  PLAN_STORAGE_KEY,
  renamePlan,
  savePlansStore,
  saveSerializedPlansStore,
  switchPlan,
  updateActivePlanState,
} from "@/lib/schedule/plans";
import {
  buildShareUrl,
  decodeSharePlan,
  encodeSharePlan,
  extractShareTokenFromUrl,
  MAX_SHARE_TOKEN_LENGTH,
} from "@/lib/schedule/shareLink";
import { addCourse, EMPTY_STATE, setColors, setMeetings, setPick } from "@/lib/schedule/state";
import { STORAGE_KEY, type StorageLike } from "@/lib/schedule/storage";
import {
  CUSTOM_SECTION_ID,
  type Block,
  type Course,
  type PlanState,
  type Section,
  type SectionType,
} from "@/lib/schedule/types";
import {
  encodeState,
  fromBase64Url,
  MAX_O_PARAM_LENGTH,
  toBase64Url,
} from "@/lib/schedule/url-state";

function makeSection(id: string, type: SectionType, day: number, start = 540): Section {
  return {
    id,
    term: "FALL",
    type,
    label: `${type} ${id.slice(-2)}`,
    instructor: "Prof. Test",
    meetings: [{ day, start, end: start + 80, location: "TB 201" }],
  };
}

const CSC3050: Course = {
  code: "CSC3050",
  name: "Computer Architecture",
  credits: 3,
  language: "English",
  quota: 60,
  school: "SDS",
  level: "UG",
  terms: ["FALL"],
  prerequisites: [],
  exclusions: [],
  note: "",
  sections: [
    makeSection("FALL_L01", "LEC", 1, 510),
    makeSection("FALL_L02", "LEC", 2, 630),
    makeSection("FALL_T01", "TUT", 3, 810),
  ],
};

const MAT2041: Course = {
  ...CSC3050,
  code: "MAT2041",
  name: "Linear Algebra",
  credits: 4,
  sections: [makeSection("FALL_L01", "LEC", 2, 510), makeSection("FALL_L02", "LEC", 4, 510)],
};

const STA2001: Course = {
  ...CSC3050,
  code: "STA2001",
  name: "Probability and Statistics",
  credits: 3,
  sections: [makeSection("FALL_L01", "LEC", 4, 630)],
};

const FIXTURE_COURSES: Course[] = [CSC3050, MAT2041, STA2001];

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  data: Map<string, string>;
} {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

function makeBlock(key: string, code: string, day: number, start: number, end: number): Block {
  return {
    key,
    code,
    sectionId: "FALL_L01",
    term: "FALL",
    label: "LEC 01",
    day,
    start,
    end,
    location: "TB 101",
    instructor: "TBA",
    bg: "#2f6f5e",
    fg: "#ffffff",
  };
}

describe("multi-plan state & persistence (plans.ts)", () => {
  it("creates a default store with Plan A and computes per-plan stats", () => {
    const state = addCourse(addCourse(EMPTY_STATE, CSC3050), MAT2041);
    const store = createDefaultPlansStore(state, 1000);
    expect(store.plans).toHaveLength(1);
    expect(store.plans[0]?.name).toBe("Plan A");
    expect(getActivePlan(store).id).toBe("plan-a");
    expect(computePlanStats(getActivePlan(store), FIXTURE_COURSES)).toEqual({
      courseCount: 2,
      credits: 7,
    });
  });

  it("migrates legacy single-schedule PlanState from localStorage into Plan A with zero data loss", () => {
    const legacyState = addCourse(addCourse(EMPTY_STATE, CSC3050), MAT2041);
    const storage = createMemoryStorage({
      [LEGACY_SINGLE_STORAGE_KEYS[0]!]: JSON.stringify(legacyState),
    });

    const loaded = loadPlansStore(FIXTURE_COURSES, storage, 2000);
    expect(loaded.plans).toHaveLength(1);
    expect(loaded.plans[0]?.name).toBe("Plan A");
    expect(loaded.plans[0]?.state.selections.map((s) => s.code)).toEqual(["CSC3050", "MAT2041"]);
  });

  it("migrates legacy encoded { s, o } single-schedule payload into Plan A", () => {
    const legacyState = addCourse(EMPTY_STATE, CSC3050);
    const storage = createMemoryStorage({
      [LEGACY_SINGLE_STORAGE_KEYS[1]!]: JSON.stringify(encodeState(legacyState)),
    });

    const loaded = loadPlansStore(FIXTURE_COURSES, storage, 2000);
    expect(loaded.plans[0]?.name).toBe("Plan A");
    expect(loaded.plans[0]?.state.selections.map((s) => s.code)).toEqual(["CSC3050"]);
  });

  it("migrates existing v1 schedules store (cuhksz-timetable:schedules:v1) into PlansStore", () => {
    const stateA = addCourse(EMPTY_STATE, CSC3050);
    const v1Store = {
      version: 1,
      activeId: "plan-default",
      schedules: [
        {
          id: "plan-default",
          name: "方案 1",
          state: stateA,
          updatedAt: 1500,
        },
      ],
    };
    const storage = createMemoryStorage({
      [STORAGE_KEY]: JSON.stringify(v1Store),
    });

    const loaded = loadPlansStore(FIXTURE_COURSES, storage, 2000);
    expect(loaded.plans).toHaveLength(1);
    expect(loaded.plans[0]?.name).toBe("Plan A");
    expect(loaded.plans[0]?.state.selections.map((s) => s.code)).toEqual(["CSC3050"]);
  });

  it("saves and reloads multi-plan store cleanly", () => {
    const storage = createMemoryStorage();
    let store = createDefaultPlansStore(addCourse(EMPTY_STATE, CSC3050), 100);
    store = duplicatePlan(store, store.activeId, 200);
    store = renamePlan(store, store.activeId, "Backup Morning", 300);

    expect(savePlansStore(store, storage)).toBe(true);
    const reloaded = loadPlansStore(FIXTURE_COURSES, storage, 400);
    expect(reloaded.plans).toHaveLength(2);
    expect(reloaded.plans.map((p) => p.name)).toEqual(["Plan A", "Backup Morning"]);
    expect(reloaded.activeId).toBe(store.activeId);
  });

  it("duplicates a plan deeply into a backup slot and enforces MAX_PLANS = 4", () => {
    let store = createDefaultPlansStore(addCourse(EMPTY_STATE, CSC3050), 100);
    store = duplicatePlan(store, "plan-a", 200);
    expect(store.plans).toHaveLength(2);
    expect(store.plans[1]?.name).toBe("Plan B");
    expect(store.activeId).toBe(store.plans[1]?.id);

    // Mutate Plan B and verify Plan A is untouched
    store = updateActivePlanState(store, addCourse(getActivePlan(store).state, MAT2041), 300);
    expect(store.plans[0]?.state.selections.map((s) => s.code)).toEqual(["CSC3050"]);
    expect(store.plans[1]?.state.selections.map((s) => s.code)).toEqual(["CSC3050", "MAT2041"]);

    store = createPlan(store, undefined, EMPTY_STATE, 400);
    store = createPlan(store, undefined, EMPTY_STATE, 500);
    expect(store.plans).toHaveLength(MAX_PLANS);
    expect(store.plans.map((p) => p.name)).toEqual(["Plan A", "Plan B", "Plan C", "Plan D"]);

    // Creating or duplicating beyond MAX_PLANS is a no-op
    const unchangedCreate = createPlan(store, "Plan E", EMPTY_STATE, 600);
    const unchangedDup = duplicatePlan(store, "plan-a", 600);
    expect(unchangedCreate).toBe(store);
    expect(unchangedDup).toBe(store);
  });

  it("supports switching, renaming, clearing, and deleting plans safely", () => {
    let store = createDefaultPlansStore(addCourse(EMPTY_STATE, CSC3050), 100);
    store = createPlan(store, "Plan B", addCourse(EMPTY_STATE, MAT2041), 200);

    // Switch back to Plan A
    store = switchPlan(store, "plan-a");
    expect(getActivePlan(store).name).toBe("Plan A");

    // Rename ignores blank strings
    expect(renamePlan(store, "plan-a", "   ")).toBe(store);
    store = renamePlan(store, "plan-a", "首选课表", 300);
    expect(getActivePlan(store).name).toBe("首选课表");

    // Clear removes courses while preserving the plan slot and name
    store = clearPlan(store, "plan-a", 400);
    expect(getActivePlan(store).name).toBe("首选课表");
    expect(getActivePlan(store).state.selections).toHaveLength(0);

    // Delete switches to remaining plan; deleting final plan resets to empty Plan A
    store = deletePlan(store, "plan-a", 500);
    expect(store.plans).toHaveLength(1);
    expect(getActivePlan(store).name).toBe("Plan B");

    store = deletePlan(store, store.activeId, 600);
    expect(store.plans).toHaveLength(1);
    expect(store.plans[0]?.name).toBe("Plan A");
    expect(store.plans[0]?.state.selections).toHaveLength(0);
  });

  it("imports shared plans non-destructively into free or empty slots before replacing", () => {
    const sharedState = addCourse(EMPTY_STATE, STA2001);
    let store = createDefaultPlansStore(addCourse(EMPTY_STATE, CSC3050), 100);

    // Case 1: < 4 plans -> appends new plan
    const res1 = importPlanIntoStore(store, "Friend Plan", sharedState, 200);
    expect(res1.replaced).toBe(false);
    expect(res1.store.plans).toHaveLength(2);
    expect(res1.plan.name).toBe("Friend Plan");
    expect(res1.store.plans[0]?.state.selections.map((s) => s.code)).toEqual(["CSC3050"]);

    // Case 2: 4 plans with an empty slot -> fills empty slot without overwriting non-empty plans
    store = createPlan(res1.store, "Plan C", addCourse(EMPTY_STATE, MAT2041), 300);
    store = createPlan(store, "Plan D", EMPTY_STATE, 400);
    store = switchPlan(store, "plan-a");
    const res2 = importPlanIntoStore(store, "Shared 2", sharedState, 500);
    expect(res2.replaced).toBe(false);
    expect(res2.store.plans).toHaveLength(4);
    expect(res2.plan.name).toBe("Shared 2");
    expect(res2.store.plans[0]?.state.selections.map((s) => s.code)).toEqual(["CSC3050"]);

    // Case 3: all 4 slots non-empty -> replaces active plan and flags replaced = true
    const res3 = importPlanIntoStore(res2.store, "Shared 3", sharedState, 600);
    expect(res3.replaced).toBe(true);
    expect(res3.store.plans).toHaveLength(4);
    expect(res3.plan.name).toBe("Shared 3");
  });

  it("returns null on corrupted or prototype-polluting storage payloads", () => {
    expect(parsePlansStore("not-json{", FIXTURE_COURSES)).toBeNull();
    expect(parsePlansStore("{}", FIXTURE_COURSES)).toBeNull();
    expect(
      parsePlansStore('{"__proto__":{"polluted":true},"plans":[]}', FIXTURE_COURSES),
    ).toBeNull();
    expect((Object.prototype as Record<string, unknown>)["polluted"]).toBeUndefined();
  });
});

describe("shareable permalink encoding & decoding (shareLink.ts)", () => {
  it("round-trips courses, section picks, colors, custom overrides, and plan name", () => {
    let state: PlanState = addCourse(addCourse(EMPTY_STATE, CSC3050), MAT2041);
    state = setPick(state, "CSC3050", "LEC", "FALL_L02");
    state = setColors(state, "MAT2041", { bg: "#123456", fg: "#fefefe" });
    state = setMeetings(state, "CSC3050", CUSTOM_SECTION_ID, [
      { day: 5, start: 900, end: 980, location: "Review" },
    ]);

    const token = encodeSharePlan(state, "王同学的秋季课表");
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);

    const decoded = decodeSharePlan(token, FIXTURE_COURSES);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe("王同学的秋季课表");
    expect(decoded?.courseCount).toBe(2);
    expect(decoded?.credits).toBe(7);
    expect(decoded?.state).toEqual(state);
  });

  it("returns empty string for empty schedule and extracts tokens from both ?plan= and #plan=", () => {
    expect(encodeSharePlan(EMPTY_STATE, "Plan A")).toBe("");

    const state = addCourse(EMPTY_STATE, CSC3050);
    const queryUrl = buildShareUrl("https://timetable.example.com", "/", state, "Plan A", "query");
    const hashUrl = buildShareUrl("https://timetable.example.com", "/", state, "Plan A", "hash");

    expect(queryUrl).toContain("?plan=");
    expect(hashUrl).toContain("#plan=");

    const tokenFromQuery = extractShareTokenFromUrl(queryUrl);
    const tokenFromHash = extractShareTokenFromUrl(hashUrl);
    expect(tokenFromQuery).toBeTruthy();
    expect(tokenFromHash).toBe(tokenFromQuery);
    expect(extractShareTokenFromUrl({ hash: "#foo=bar&plan=" + tokenFromHash })).toBe(
      tokenFromHash,
    );
    expect(decodeSharePlan(tokenFromHash, FIXTURE_COURSES)?.courseCount).toBe(1);
  });

  it("safely rejects malformed, oversized, unknown-course, or invalid-version tokens without throwing", () => {
    expect(decodeSharePlan("", FIXTURE_COURSES)).toBeNull();
    expect(decodeSharePlan(null, FIXTURE_COURSES)).toBeNull();
    expect(decodeSharePlan("!!!not-base64!!!", FIXTURE_COURSES)).toBeNull();
    expect(decodeSharePlan("a".repeat(MAX_SHARE_TOKEN_LENGTH + 10), FIXTURE_COURSES)).toBeNull();

    // Wrong payload version
    const wrongVersion = btoa(JSON.stringify({ v: 99, s: "CSC3050-FALL_L01-2f6f5e-ffffff" }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(decodeSharePlan(wrongVersion, FIXTURE_COURSES)).toBeNull();

    // Only unknown courses -> returns null instead of empty import
    const unknownOnly = btoa(JSON.stringify({ v: 1, s: "NOPE9999-FALL_L01-2f6f5e-ffffff" }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(decodeSharePlan(unknownOnly, FIXTURE_COURSES)).toBeNull();

    // Prototype pollution payload
    const polluted = btoa(
      '{"v":1,"__proto__":{"isAdmin":true},"s":"CSC3050-FALL_L01-2f6f5e-ffffff"}',
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const safeDecoded = decodeSharePlan(polluted, FIXTURE_COURSES);
    expect(safeDecoded?.courseCount).toBe(1);
    expect((Object.prototype as Record<string, unknown>)["isAdmin"]).toBeUndefined();
  });

  it("round-trips UTF-8 and all mod-4 padding lengths via shared base64url codec and enforces limits", () => {
    expect(MAX_SHARE_TOKEN_LENGTH).toBe(MAX_O_PARAM_LENGTH);

    // Covers byte lengths mod 3 === 0, 1, 2 (and base64 lengths mod 4 === 0, 2, 3) plus UTF-8 CJK/emoji
    const samples = ["a", "ab", "abc", "abcd", "秋季课表 2026 🎓", '{"k":"值+/?="}'];
    for (const sample of samples) {
      const encoded = toBase64Url(sample);
      expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(fromBase64Url(encoded)).toBe(sample);
    }

    expect(fromBase64Url("")).toBeNull();
    expect(fromBase64Url("bad+char/=")).toBeNull();
    expect(fromBase64Url("invalid!token")).toBeNull();
    // Single-character base64 (len % 4 === 1) fails atob and must return null without throwing
    expect(fromBase64Url("a")).toBeNull();

    const encodedLong = toBase64Url("abcdefghij");
    expect(fromBase64Url(encodedLong, encodedLong.length)).toBe("abcdefghij");
    expect(fromBase64Url(encodedLong, encodedLong.length - 1)).toBeNull();
    expect(fromBase64Url("a".repeat(MAX_O_PARAM_LENGTH + 1))).toBeNull();
  });
});

describe("weekly load insights (analytics.ts)", () => {
  it("handles an empty schedule cleanly", () => {
    const insights = computeScheduleInsights([]);
    expect(insights.totalMinutes).toBe(0);
    expect(insights.totalHours).toBe(0);
    expect(insights.activeDays).toEqual([]);
    expect(insights.freeDays).toEqual([1, 2, 3, 4, 5]);
    expect(insights.busiestDay).toBeNull();
    expect(insights.earliestStart).toBeNull();
    expect(insights.latestEnd).toBeNull();
    expect(insights.backToBackStreaks).toEqual([]);
    expect(insights.streakWarnings).toEqual([]);
  });

  it("computes total hours, busiest day, free weekdays, and earliest/latest bounds", () => {
    const blocks: Block[] = [
      makeBlock("a", "CSC3050", 1, 510, 590), // Mon 8:30-9:50 (80m)
      makeBlock("b", "MAT2041", 2, 630, 710), // Tue 10:30-11:50 (80m)
      makeBlock("c", "STA2001", 2, 810, 890), // Tue 13:30-14:50 (80m)
      makeBlock("d", "CSC4120", 4, 960, 1050), // Thu 16:00-17:30 (90m)
    ];

    const insights = computeScheduleInsights(blocks);
    expect(insights.totalMinutes).toBe(330);
    expect(insights.totalHours).toBe(5.5);
    expect(insights.activeDays).toEqual([1, 2, 4]);
    expect(insights.freeDays).toEqual([3, 5]); // Wed, Fri free
    expect(insights.busiestDay).toEqual({
      day: 2,
      dayLabel: "周二",
      minutes: 160,
      hours: 2.7,
      blockCount: 2,
    });
    expect(insights.earliestStart).toBe(510);
    expect(insights.latestEnd).toBe(1050);
    expect(insights.streakWarnings).toEqual([]);
  });

  it("merges overlapping blocks so double-booked time is not double-counted", () => {
    const blocks: Block[] = [
      makeBlock("a", "CSC3050", 1, 540, 620), // 9:00-10:20
      makeBlock("b", "MAT2041", 1, 560, 640), // 9:20-10:40 (overlaps 60m)
    ];
    const insights = computeScheduleInsights(blocks);
    // Merged span is 9:00-10:40 = 100 minutes (not 160)
    expect(insights.totalMinutes).toBe(100);
    expect(insights.busiestDay?.minutes).toBe(100);
    expect(insights.busiestDay?.blockCount).toBe(2);
  });

  it("merges overlapping, touching, and nested blocks and ignores out-of-range days", () => {
    const blocks: Block[] = [
      makeBlock("a", "CSC3050", 1, 540, 660), // 9:00-11:00
      makeBlock("b", "MAT2041", 1, 560, 620), // nested 9:20-10:20
      makeBlock("c", "STA2001", 1, 660, 720), // touching 11:00-12:00
      makeBlock("invalid-day-0", "BAD0", 0, 540, 620),
      makeBlock("invalid-day-7", "BAD7", 7, 540, 620),
      makeBlock("empty-span", "BAD0M", 2, 600, 600),
    ];
    const insights = computeScheduleInsights(blocks);
    // Merged Mon span is 9:00-12:00 = 180 minutes; out-of-range days and zero-length spans are ignored
    expect(insights.totalMinutes).toBe(180);
    expect(insights.activeDays).toEqual([1]);
    expect(insights.busiestDay?.minutes).toBe(180);
    expect(insights.busiestDay?.blockCount).toBe(3);
  });

  it("detects back-to-back streaks with <=15 min passing gap and flags 3+ consecutive classes", () => {
    const blocks: Block[] = [
      // Tuesday: 3 back-to-back classes with 10-min passing gaps (8:30-9:50, 10:00-11:20, 11:30-12:50)
      makeBlock("t1", "CSC3050", 2, 510, 590),
      makeBlock("t2", "MAT2041", 2, 600, 680),
      makeBlock("t3", "STA2001", 2, 690, 770),
      // Thursday: 2 classes with a 40-min lunch gap (not a streak)
      makeBlock("th1", "CSC3050", 4, 600, 680),
      makeBlock("th2", "MAT2041", 4, 720, 800),
    ];

    const insights = computeScheduleInsights(blocks);
    expect(insights.backToBackStreaks).toHaveLength(1);
    expect(insights.streakWarnings).toHaveLength(1);
    expect(insights.streakWarnings[0]).toMatchObject({
      day: 2,
      dayLabel: "周二",
      count: 3,
      start: 510,
      end: 770,
      durationMinutes: 260,
      courses: ["CSC3050", "MAT2041", "STA2001"],
    });
  });
});

describe("debounced localStorage persistence and single JSON serialization", () => {
  it("writes pre-serialized JSON via saveSerializedPlansStore without re-stringifying", () => {
    const storage = createMemoryStorage();
    const store = createDefaultPlansStore(addCourse(EMPTY_STATE, CSC3050), 100);
    const serialized = JSON.stringify(store);

    const stringifySpy = vi.spyOn(JSON, "stringify");
    const setItemSpy = vi.spyOn(storage, "setItem");

    try {
      expect(saveSerializedPlansStore(serialized, storage)).toBe(true);
      expect(stringifySpy).not.toHaveBeenCalled();
      expect(setItemSpy).toHaveBeenCalledTimes(1);
      expect(setItemSpy).toHaveBeenCalledWith(PLAN_STORAGE_KEY, serialized);
    } finally {
      stringifySpy.mockRestore();
    }
  });

  it("preserves savePlansStore return value and error handling when storage throws or is null", () => {
    const store = createDefaultPlansStore(addCourse(EMPTY_STATE, CSC3050), 100);
    expect(savePlansStore(store, null)).toBe(false);
    expect(saveSerializedPlansStore("{}", null)).toBe(false);

    const throwingStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(savePlansStore(store, throwingStorage)).toBe(false);
    expect(saveSerializedPlansStore("{}", throwingStorage)).toBe(false);
  });

  it("coalesces a 60-event color-picker drag into 1 JSON.stringify and 1 storage.setItem write", () => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    let store = createDefaultPlansStore(addCourse(EMPTY_STATE, CSC3050), 100);
    const persister = createDebouncedPlansPersister({
      storage,
      delayMs: PLAN_PERSIST_DEBOUNCE_MS,
    });

    const stringifySpy = vi.spyOn(JSON, "stringify");
    const setItemSpy = vi.spyOn(storage, "setItem");

    try {
      for (let i = 0; i < 60; i++) {
        const hex = `#${((0x100000 + i * 0x010203) & 0xffffff).toString(16).padStart(6, "0")}`;
        const nextState = setColors(getActivePlan(store).state, "CSC3050", { bg: hex });
        store = updateActivePlanState(store, nextState, 100 + i);
        persister.schedule(store);
        vi.advanceTimersByTime(16);
      }

      // Nothing persisted while dragging continuously within the 150 ms debounce window
      expect(stringifySpy).toHaveBeenCalledTimes(0);
      expect(setItemSpy).toHaveBeenCalledTimes(0);

      // After the debounce settles, serialize once and write once
      vi.advanceTimersByTime(PLAN_PERSIST_DEBOUNCE_MS);
      expect(stringifySpy).toHaveBeenCalledTimes(1);
      expect(setItemSpy).toHaveBeenCalledTimes(1);

      const reloaded = loadPlansStore(FIXTURE_COURSES, storage, 999);
      expect(getActivePlan(reloaded).state.selections[0]?.bg).toBe(
        getActivePlan(store).state.selections[0]?.bg,
      );
    } finally {
      stringifySpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("flushes pending writes synchronously on pagehide/unload and cancels on cross-tab sync", () => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    const initial = createDefaultPlansStore(addCourse(EMPTY_STATE, CSC3050), 100);
    const persister = createDebouncedPlansPersister({
      storage,
      delayMs: PLAN_PERSIST_DEBOUNCE_MS,
    });
    const setItemSpy = vi.spyOn(storage, "setItem");

    try {
      persister.schedule(initial);
      expect(setItemSpy).toHaveBeenCalledTimes(0);

      // Flush synchronously before timer expires (e.g. pagehide / beforeunload / visibilitychange)
      expect(persister.flush()).toBe(true);
      expect(setItemSpy).toHaveBeenCalledTimes(1);

      // Advancing past debounce window must not double-write
      vi.advanceTimersByTime(PLAN_PERSIST_DEBOUNCE_MS * 2);
      expect(setItemSpy).toHaveBeenCalledTimes(1);

      // Schedule a new edit, then cancel as if a cross-tab storage event arrived
      const localEdit = renamePlan(initial, initial.activeId, "Local Pending", 200);
      persister.schedule(localEdit);
      persister.cancel();
      vi.advanceTimersByTime(PLAN_PERSIST_DEBOUNCE_MS * 2);
      expect(setItemSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves lastPersistedJson unchanged when storage.setItem fails so subsequent edits retry", () => {
    vi.useFakeTimers();
    let shouldFail = true;
    const data = new Map<string, string>();
    const flakyStorage: StorageLike = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        if (shouldFail) throw new Error("QuotaExceededError");
        data.set(key, value);
      },
    };

    const store = createDefaultPlansStore(addCourse(EMPTY_STATE, CSC3050), 100);
    const persister = createDebouncedPlansPersister({
      storage: flakyStorage,
      delayMs: PLAN_PERSIST_DEBOUNCE_MS,
    });

    try {
      persister.schedule(store);
      vi.advanceTimersByTime(PLAN_PERSIST_DEBOUNCE_MS);
      expect(persister.getLastPersistedJson()).toBeNull();
      expect(data.has(PLAN_STORAGE_KEY)).toBe(false);

      // Storage recovers; scheduling the same store snapshot must still persist
      shouldFail = false;
      persister.schedule(store);
      vi.advanceTimersByTime(PLAN_PERSIST_DEBOUNCE_MS);
      expect(persister.getLastPersistedJson()).toBe(JSON.stringify(store));
      expect(data.has(PLAN_STORAGE_KEY)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
