import { describe, expect, it } from "vitest";

import {
  buildCourseCatalog,
  buildCourseIndex,
  buildCourseSearchIndex,
  getLoadedCourseCatalog,
  loadCourseCatalog,
  resetCourseCatalogCache,
} from "@/lib/schedule/catalog";
import {
  findConflicts,
  findExclusions,
  indexConflictsByBlockKey,
  indexConflictsFromList,
  layoutBlocks,
  overlaps,
} from "@/lib/schedule/conflicts";
import { COURSES, EXAMPLE_CODES } from "@/lib/schedule/courses";
import { drawTimetableCanvas, generateIcs } from "@/lib/schedule/export";
import {
  ALL_FILTER,
  evaluateCourseFits,
  excludedCodesForSelection,
  filterCourses,
  filterCoursesByTermAndLevel,
  formatTerm,
  hasUsableTime,
  matchesTimeFilter,
  occupiedMeetingsForTerm,
  optionalTermLabel,
  pickSummaryLecture,
} from "@/lib/schedule/filters";
import { isEditableTarget, isSearchShortcut } from "@/lib/schedule/keyboard";
import { PRESETS } from "@/lib/schedule/palette";
import {
  AUTO_FILTER_CLASH_FREE_THRESHOLD,
  buildSwitchOverlayData,
  getEligibleSectionsForType,
  getSwitchableSectionTypes,
  resolveTermFilterFromLabel,
} from "@/lib/schedule/section-switching";
import {
  addCourse,
  arePlanStatesEqual,
  blocksForTerm,
  buildExclusionIndex,
  courseHasBlocks,
  defaultPicks,
  EMPTY_STATE,
  evaluateCourseFit,
  fittingPicks,
  getExcludedCodes,
  groupMeetingsByDay,
  hasIntervalOverlap,
  resolveBlocks,
  resolveOccupiedByDayFromSignature,
  resolveScheduleBlocks,
  scheduleSignature,
  setColors,
  setMeetings,
  setPick,
} from "@/lib/schedule/state";
import {
  createDefaultStore,
  createSchedule,
  deleteSchedule,
  duplicateSchedule,
  getActiveSchedule,
  importSharedSchedule,
  importSharedScheduleWithMeta,
  loadScheduleStore,
  parseScheduleStore,
  renameSchedule,
  saveScheduleStore,
  STORAGE_KEY,
  STORAGE_VERSION,
  switchSchedule,
  syncScheduleFromUrl,
  updateActiveScheduleState,
  type StorageLike,
} from "@/lib/schedule/storage";
import { parseCatalogTime } from "@/lib/schedule/time";
import {
  CUSTOM_SECTION_ID,
  TIME_SLOT_BIT,
  type Block,
  type Course,
  type PlanState,
  type Section,
  type SectionType,
} from "@/lib/schedule/types";
import { decodeState, encodeState } from "@/lib/schedule/url-state";

function course(code: string): Course {
  const found = COURSES.find((c) => c.code === code);
  if (!found) throw new Error(`missing ${code}`);
  return found;
}

function block(key: string, day: number, start: number, end: number): Block {
  return {
    key,
    code: key,
    sectionId: "L1",
    label: "LEC 01",
    day,
    start,
    end,
    location: "",
    instructor: "",
    bg: "#000000",
    fg: "#ffffff",
  };
}

describe("time conflicts", () => {
  it("flags two slots that share time on the same day", () => {
    expect(overlaps({ day: 1, start: 630, end: 710 }, { day: 1, start: 700, end: 760 })).toBe(true);
  });

  it("does not flag slots that only touch, or that fall on different days", () => {
    expect(overlaps({ day: 1, start: 540, end: 620 }, { day: 1, start: 620, end: 700 })).toBe(
      false,
    );
    expect(overlaps({ day: 1, start: 630, end: 710 }, { day: 2, start: 630, end: 710 })).toBe(
      false,
    );
  });

  it("reports the clashing courses and the shared time span", () => {
    const conflicts = findConflicts([
      block("A", 3, 630, 710),
      block("B", 3, 690, 760),
      block("C", 4, 630, 710),
    ]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ day: 3, start: 690, end: 710 });
    expect([conflicts[0]?.a.code, conflicts[0]?.b.code]).toEqual(["A", "B"]);
  });
});

describe("exclusions", () => {
  it("flags selected courses that are exclusions of each other, in either direction", () => {
    const oneWay: Course[] = [
      { ...course("STA2001"), exclusions: [] },
      { ...course("ECO2121"), exclusions: ["STA2001"] },
    ];
    expect(findExclusions(["STA2001", "ECO2121"], oneWay)).toEqual([
      { a: "STA2001", b: "ECO2121" },
    ]);
    expect(findExclusions(["STA2001", "CSS3310"], COURSES)).toEqual([]);
  });
});

describe("side-by-side layout", () => {
  it("gives two clashing blocks half the column each", () => {
    const slots = layoutBlocks([block("A", 1, 630, 710), block("B", 1, 630, 710)]);
    expect(slots.get("A")).toEqual({ col: 0, cols: 2 });
    expect(slots.get("B")).toEqual({ col: 1, cols: 2 });
  });

  it("keeps a block with no clash at full width and splits three ways for three", () => {
    const slots = layoutBlocks([
      block("A", 1, 630, 710),
      block("B", 1, 640, 700),
      block("C", 1, 650, 720),
      block("D", 1, 800, 850),
    ]);
    expect(slots.get("C")).toEqual({ col: 2, cols: 3 });
    expect(slots.get("D")).toEqual({ col: 0, cols: 1 });
  });
});

/** Section ids in the real course data look like "FALL_L03", i.e. they contain the character that
 * used to separate selections in the link, so these fixtures keep that shape on purpose. */
function section(id: string, type: SectionType, day: number, start = 540): Section {
  return {
    id,
    term: "FALL",
    type,
    label: `${type} ${id.slice(-2)}`,
    instructor: "TBA",
    meetings: [{ day, start, end: start + 80, location: "LT-1" }],
  };
}

const ALPHA: Course = {
  code: "ALPHA1000",
  name: "Fixture Alpha",
  credits: 3,
  language: "English",
  quota: 40,
  school: "SDS",
  level: "UG",
  terms: ["FALL"],
  prerequisites: [],
  exclusions: [],
  note: "",
  sections: [
    section("FALL_L01", "LEC", 1),
    section("FALL_L03", "LEC", 1, 700),
    section("FALL_T01", "TUT", 2),
  ],
};

const BETA: Course = {
  ...ALPHA,
  code: "BETA2000",
  name: "Fixture Beta",
  sections: [section("FALL_L02", "LEC", 3)],
};

const FIXTURES: Course[] = [ALPHA, BETA];

describe("link sharing", () => {
  it("restores courses, chosen sections, colors and edited time slots from the link", () => {
    let state: PlanState = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);
    state = setPick(state, "ALPHA1000", "LEC", "FALL_L03");
    state = setPick(state, "ALPHA1000", "TUT", "FALL_T01");
    state = setColors(state, "BETA2000", { bg: "#123abc", fg: "#fefefe" });
    state = setMeetings(state, "ALPHA1000", "FALL_L01", [
      { day: 5, start: 600, end: 680, location: "新教室 A" },
    ]);
    state = setMeetings(state, "ALPHA1000", CUSTOM_SECTION_ID, [
      { day: 6, start: 1140, end: 1200, location: "答疑" },
    ]);

    const restored = decodeState(encodeState(state), FIXTURES);

    expect(restored).toEqual(state);
    expect(resolveBlocks(restored, FIXTURES)).toEqual(resolveBlocks(state, FIXTURES));
  });

  it("keeps every selection apart and keeps the section the user picked", () => {
    let state: PlanState = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);
    state = setPick(state, "ALPHA1000", "LEC", "FALL_L03");

    const search = encodeState(state);
    const restored = decodeState(search, FIXTURES);

    expect(search.s?.split("~")).toHaveLength(2);
    expect(restored.selections.map((s) => s.code)).toEqual(["ALPHA1000", "BETA2000"]);
    expect(restored.selections[0]?.picks).toEqual({ LEC: "FALL_L03", TUT: "FALL_T01" });
  });

  it("still opens links written before the separator change", () => {
    const restored = decodeState(
      { s: "ALPHA1000-L1-000000-ffffff_BETA2000-L2-zzz-ffffff" },
      FIXTURES,
    );

    expect(restored.selections.map((s) => s.code)).toEqual(["ALPHA1000", "BETA2000"]);
    expect(restored.selections[0]?.picks).toEqual({ LEC: "FALL_L01", TUT: "FALL_T01" });
    expect(restored.selections[0]?.bg).toBe("#000000");
  });

  it("drops unknown courses and falls back to the first section for unknown ids", () => {
    const restored = decodeState(
      { s: "ZZZ9999-FALL_L01-000000-ffffff~ALPHA1000-NOPE-zzz-ffffff" },
      FIXTURES,
    );

    expect(restored.selections.map((s) => s.code)).toEqual(["ALPHA1000"]);
    expect(restored.selections[0]?.picks).toEqual({ LEC: "FALL_L01", TUT: "FALL_T01" });
    expect(restored.selections[0]?.bg).toBe(PRESETS[0]?.bg);
    expect(restored.selections[0]?.fg).toBe(PRESETS[0]?.fg);
  });

  it("writes nothing to the link for an empty timetable", () => {
    expect(encodeState(EMPTY_STATE)).toEqual({});
  });
});

describe("resolved blocks", () => {
  it("never emits a block the calendar cannot draw", () => {
    const undrawable: string[] = [];
    for (const course of COURSES) {
      for (const block of resolveBlocks(addCourse(EMPTY_STATE, course), COURSES)) {
        const drawable =
          block.end > block.start && block.day >= 1 && block.day <= 6 && block.start >= 0;
        if (!drawable) {
          undrawable.push(
            `${course.code} ${block.sectionId} day=${block.day} ${block.start}–${block.end}`,
          );
        }
      }
    }
    expect(undrawable.length, undrawable.slice(0, 5).join("\n")).toBe(0);
  });

  it("never pairs a section with itself as a conflict", () => {
    const selfConflicts: string[] = [];
    for (const course of COURSES) {
      const state = addCourse(EMPTY_STATE, course);
      for (const conflict of findConflicts(resolveBlocks(state, COURSES))) {
        if (conflict.a.sectionId === conflict.b.sectionId) {
          selfConflicts.push(
            `${course.code} ${conflict.a.sectionId} day=${conflict.day} ${conflict.start}–${conflict.end}`,
          );
        }
      }
    }
    expect(selfConflicts.length, selfConflicts.slice(0, 5).join("\n")).toBe(0);
  });

  it("tags each block with the term of the section it came from", () => {
    const course = COURSES.find((c) => c.code === "STA2001")!;
    const picked = (sectionId: string) =>
      resolveBlocks(
        setPick(addCourse(EMPTY_STATE, course), course.code, "LEC", sectionId),
        COURSES,
      );

    const fall = picked("FALL_L01");
    const spring = picked("SPRING_L01");
    expect(fall.length).toBeGreaterThan(0);
    expect(fall.every((block) => block.term === "FALL")).toBe(true);
    expect(spring.every((block) => block.term === "SPRING")).toBe(true);
  });

  it("narrows the calendar to one term but keeps custom time slots", () => {
    const base: Block = {
      key: "a",
      code: "A",
      sectionId: "L1",
      label: "LEC 01",
      day: 1,
      start: 540,
      end: 620,
      location: "",
      instructor: "",
      bg: "#000000",
      fg: "#ffffff",
    };
    const blocks: Block[] = [
      { ...base, key: "fall", term: "FALL" },
      { ...base, key: "spring", term: "SPRING", day: 2 },
      { ...base, key: "custom", day: 3 },
    ];

    expect(blocksForTerm(blocks, "FALL").map((block) => block.key)).toEqual(["fall", "custom"]);
    expect(blocksForTerm(blocks, "SPRING").map((block) => block.key)).toEqual(["spring", "custom"]);
    expect(blocksForTerm(blocks, "ALL")).toHaveLength(3);
  });
});

describe("schedule filter rules", () => {
  it("formats term labels consistently", () => {
    expect(formatTerm("FALL")).toBe("秋季");
    expect(formatTerm("SPRING")).toBe("春季");
    expect(optionalTermLabel("ALL")).toBeUndefined();
    expect(optionalTermLabel("FALL")).toBe("秋季");
    expect(optionalTermLabel("SPRING")).toBe("春季");
  });

  it("filters courses by term and level", () => {
    const springPg: Course = {
      ...BETA,
      code: "GAMMA5000",
      level: "PG",
      terms: ["SPRING"],
    };
    const pool = [ALPHA, springPg];
    expect(filterCoursesByTermAndLevel(pool, "ALL", "ALL")).toHaveLength(2);
    expect(filterCoursesByTermAndLevel(pool, "FALL", "ALL").map((c) => c.code)).toEqual([
      "ALPHA1000",
    ]);
    expect(filterCoursesByTermAndLevel(pool, "ALL", "PG").map((c) => c.code)).toEqual([
      "GAMMA5000",
    ]);
    expect(filterCoursesByTermAndLevel(pool, "FALL", "PG")).toHaveLength(0);
  });

  it("identifies excluded codes in either direction and evaluates course fit status", () => {
    const noTime: Course = {
      ...BETA,
      code: "NOTIME1000",
      sections: [{ ...section("FALL_L09", "LEC", 1), meetings: [] }],
    };
    const excluded: Course = {
      ...BETA,
      code: "EXCL1000",
      exclusions: ["ALPHA1000"],
    };
    const clashing: Course = {
      ...BETA,
      code: "CLASH1000",
      sections: [section("FALL_L04", "LEC", 1, 540)],
    };
    const pool = [ALPHA, BETA, noTime, excluded, clashing];
    const state = addCourse(EMPTY_STATE, ALPHA);

    expect(hasUsableTime(noTime)).toBe(false);
    expect(hasUsableTime(ALPHA)).toBe(true);
    expect(occupiedMeetingsForTerm(state, pool, "FALL")).toHaveLength(2);
    expect(excludedCodesForSelection(["ALPHA1000"], pool).has("EXCL1000")).toBe(true);

    const fitMap = evaluateCourseFits(pool, pool, state, "ALL");
    expect(fitMap.get("ALPHA1000")?.status).toBe("selected");
    expect(fitMap.get("EXCL1000")?.status).toBe("excluded");
    expect(fitMap.get("NOTIME1000")?.status).toBe("no-time");
    expect(fitMap.get("CLASH1000")?.status).toBe("clash");
    expect(fitMap.get("BETA2000")?.status).toBe("fit");

    const available = filterCourses(pool, state, fitMap, {
      school: ALL_FILTER,
      keyword: "",
      onlyAvailableNoConflict: true,
      selectedDays: [3],
      selectedTimeSlot: "MORNING",
    });
    expect(available.map((c) => c.code)).toEqual(["BETA2000"]);
  });

  it("matches time slots and days accurately and filters by school and keyword", () => {
    const eveningCourse: Course = {
      ...BETA,
      code: "EVE3000",
      name: "晚间研讨课",
      school: "HSS",
      sections: [section("FALL_L05", "LEC", 4, 19 * 60)],
    };
    const pool = [ALPHA, BETA, eveningCourse];
    const fitMap = evaluateCourseFits(pool, pool, EMPTY_STATE, "ALL");

    expect(matchesTimeFilter(eveningCourse, EMPTY_STATE, [4], "EVENING")).toBe(true);
    expect(matchesTimeFilter(eveningCourse, EMPTY_STATE, [4], "MORNING")).toBe(false);
    expect(matchesTimeFilter(eveningCourse, EMPTY_STATE, [1], "EVENING")).toBe(false);

    const bySchool = filterCourses(pool, EMPTY_STATE, fitMap, {
      school: "HSS",
      keyword: "",
      onlyAvailableNoConflict: false,
      selectedDays: [],
      selectedTimeSlot: "ALL",
    });
    expect(bySchool.map((c) => c.code)).toEqual(["EVE3000"]);

    const byKeyword = filterCourses(pool, EMPTY_STATE, fitMap, {
      school: ALL_FILTER,
      keyword: "研讨",
      onlyAvailableNoConflict: false,
      selectedDays: [],
      selectedTimeSlot: "ALL",
    });
    expect(byKeyword.map((c) => c.code)).toEqual(["EVE3000"]);
  });

  it("picks the fitting lecture for summary or falls back to the first usable lecture", () => {
    const picked = pickSummaryLecture(ALPHA, { status: "fit", picks: { LEC: "FALL_L03" } });
    expect(picked?.id).toBe("FALL_L03");

    const fallback = pickSummaryLecture(ALPHA);
    expect(fallback?.id).toBe("FALL_L01");
  });
});

describe("lazy catalog loader & indexed lookups", () => {
  it("loads and caches the course catalog with an O(1) byCode index", async () => {
    resetCourseCatalogCache();
    expect(getLoadedCourseCatalog()).toBeNull();

    const first = await loadCourseCatalog();
    const second = await loadCourseCatalog();

    expect(first).toBe(second);
    expect(getLoadedCourseCatalog()).toBe(first);
    expect(first.courses.length).toBe(COURSES.length);
    expect(first.byCode.get("STA2001")?.code).toBe("STA2001");
  });

  it("supports Map lookups in resolveBlocks, findExclusions, and decodeState", () => {
    const byCode = buildCourseIndex(FIXTURES);
    const state = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);

    expect(resolveBlocks(state, byCode)).toEqual(resolveBlocks(state, FIXTURES));
    expect(decodeState(encodeState(state), byCode)).toEqual(state);

    const oneWay = buildCourseIndex([
      { ...ALPHA, exclusions: [] },
      { ...BETA, exclusions: ["ALPHA1000"] },
    ]);
    expect(findExclusions(["ALPHA1000", "BETA2000"], oneWay)).toEqual([
      { a: "ALPHA1000", b: "BETA2000" },
    ]);
  });

  it("stores precomputed finite numeric times on every catalog meeting", () => {
    for (const c of COURSES) {
      for (const sec of c.sections) {
        for (const meeting of sec.meetings) {
          expect(Number.isFinite(meeting.start)).toBe(true);
          expect(Number.isFinite(meeting.end)).toBe(true);
        }
      }
    }
  });
});

describe("optimized fit checking & color-change invariance", () => {
  it("builds a symmetric exclusion index for O(selected) lookups", () => {
    const index = buildExclusionIndex([
      { ...ALPHA, exclusions: ["BETA2000"] },
      { ...BETA, exclusions: [] },
    ]);
    expect(getExcludedCodes(["ALPHA1000"], index)).toEqual(new Set(["BETA2000"]));
    expect(getExcludedCodes(["BETA2000"], index)).toEqual(new Set(["ALPHA1000"]));
    expect(getExcludedCodes([], index).size).toBe(0);
  });

  it("evaluates selected, excluded, no-time, clash, and fit statuses accurately", () => {
    const occupied = groupMeetingsByDay([{ day: 1, start: 540, end: 620, location: "LT-1" }]);
    const noTimeCourse: Course = {
      ...BETA,
      code: "NOTIME1000",
      sections: [{ ...section("FALL_L01", "LEC", 1), meetings: [] }],
    };
    const clashCourse: Course = {
      ...BETA,
      code: "CLASH1000",
      sections: [section("FALL_L01", "LEC", 1, 560)],
    };

    expect(evaluateCourseFit(ALPHA, {}, new Set(["ALPHA1000"]), new Set(), occupied)).toEqual({
      status: "selected",
      picks: null,
    });

    expect(evaluateCourseFit(ALPHA, {}, new Set(), new Set(["ALPHA1000"]), occupied)).toEqual({
      status: "excluded",
      picks: null,
    });

    expect(evaluateCourseFit(noTimeCourse, {}, new Set(), new Set(), occupied)).toEqual({
      status: "no-time",
      picks: null,
    });

    expect(evaluateCourseFit(clashCourse, {}, new Set(), new Set(), occupied)).toEqual({
      status: "clash",
      picks: null,
    });

    // ALPHA has FALL_L01 at day 1 540..620 (clashes) and FALL_L03 at day 1 700..780 (fits).
    const fit = evaluateCourseFit(ALPHA, {}, new Set(), new Set(), occupied);
    expect(fit).toEqual({ status: "fit", picks: { LEC: "FALL_L03", TUT: "FALL_T01" } });
  });

  it("keeps scheduleSignature and occupied intervals invariant across color changes", () => {
    const base = addCourse(EMPTY_STATE, ALPHA);
    const recolored = setColors(base, "ALPHA1000", { bg: "#123456", fg: "#ffffff" });

    expect(scheduleSignature(recolored.selections)).toBe(scheduleSignature(base.selections));

    const byCode = buildCourseIndex(FIXTURES);
    const occA = resolveOccupiedByDayFromSignature(
      scheduleSignature(base.selections),
      base.overrides,
      byCode,
      "ALL",
    );
    const occB = resolveOccupiedByDayFromSignature(
      scheduleSignature(recolored.selections),
      recolored.overrides,
      byCode,
      "ALL",
    );
    expect(occB).toEqual(occA);
    expect(fittingPicks(recolored.overrides, BETA, occB)).toEqual({ LEC: "FALL_L02" });
  });

  it("detects whether a single selected course has drawable blocks", () => {
    const noTime: Course = {
      ...BETA,
      code: "EMPTY1000",
      sections: [{ ...section("FALL_L01", "LEC", 1), meetings: [] }],
    };
    const searchIndex = buildCourseSearchIndex([ALPHA, noTime]);
    expect(
      courseHasBlocks(addCourse(EMPTY_STATE, ALPHA), ALPHA, searchIndex.get("ALPHA1000")),
    ).toBe(true);
    expect(
      courseHasBlocks(addCourse(EMPTY_STATE, noTime), noTime, searchIndex.get("EMPTY1000")),
    ).toBe(false);
  });

  it("merges overlapping and adjacent intervals and answers overlap queries via binary search", () => {
    const occupied = groupMeetingsByDay([
      { day: 1, start: 600, end: 680 },
      { day: 1, start: 680, end: 740 }, // adjacent -> merges into [600, 740)
      { day: 1, start: 540, end: 620 }, // overlaps -> merges into [540, 740)
      { day: 1, start: 900, end: 980 }, // separate interval
      { day: 3, start: 500, end: 560 },
    ]);

    expect(occupied.byDay[1]).toEqual([
      { start: 540, end: 740 },
      { start: 900, end: 980 },
    ]);
    expect(occupied.byDay[3]).toEqual([{ start: 500, end: 560 }]);
    expect((occupied.dayMask & (1 << 1)) !== 0).toBe(true);
    expect((occupied.dayMask & (1 << 2)) !== 0).toBe(false);

    // Touching boundaries do not overlap.
    expect(hasIntervalOverlap(occupied, 1, 480, 540)).toBe(false);
    expect(hasIntervalOverlap(occupied, 1, 740, 900)).toBe(false);
    expect(hasIntervalOverlap(occupied, 1, 980, 1040)).toBe(false);
    // Unoccupied day bails out in O(1).
    expect(hasIntervalOverlap(occupied, 2, 540, 740)).toBe(false);
    // Interior and partial overlaps are detected.
    expect(hasIntervalOverlap(occupied, 1, 500, 541)).toBe(true);
    expect(hasIntervalOverlap(occupied, 1, 739, 760)).toBe(true);
    expect(hasIntervalOverlap(occupied, 1, 920, 950)).toBe(true);
    expect(hasIntervalOverlap(occupied, 3, 520, 580)).toBe(true);
  });

  it("pre-indexes search strings, section groups, bitmasks, and exclusions in buildCourseCatalog", () => {
    const catalog = buildCourseCatalog([{ ...ALPHA, exclusions: ["BETA2000"] }, BETA]);
    const alphaEntry = catalog.indexByCode.get("ALPHA1000");
    expect(alphaEntry).toBeDefined();
    expect(alphaEntry?.codeLower).toBe("alpha1000");
    expect(alphaEntry?.nameLower).toBe("fixture alpha");
    expect(alphaEntry?.sectionsByType.LEC).toHaveLength(2);
    expect(alphaEntry?.sectionsByType.TUT).toHaveLength(1);
    expect(alphaEntry?.hasDefaultUsableTime).toBe(true);
    expect(alphaEntry?.defaultLecture?.id).toBe("FALL_L01");
    expect((alphaEntry!.dayMask & (1 << 1)) !== 0).toBe(true);
    expect((alphaEntry!.dayMask & (1 << 2)) !== 0).toBe(true);
    expect((alphaEntry!.dayMask & (1 << 3)) !== 0).toBe(false);
    expect((alphaEntry!.slotMask & TIME_SLOT_BIT.MORNING) !== 0).toBe(true);
    expect((alphaEntry!.slotMask & TIME_SLOT_BIT.AFTERNOON) !== 0).toBe(true);
    expect(catalog.exclusionIndex.get("BETA2000")?.has("ALPHA1000")).toBe(true);
  });

  it("resolves color-independent schedule geometry and detects multi-way sweep-line conflicts", () => {
    const base = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);
    const recolored = setColors(base, "ALPHA1000", { bg: "#abcdef", fg: "#111111" });
    const byCode = buildCourseIndex(FIXTURES);

    const geomA = resolveScheduleBlocks(
      scheduleSignature(base.selections),
      base.overrides,
      byCode,
      "ALL",
    );
    const geomB = resolveScheduleBlocks(
      scheduleSignature(recolored.selections),
      recolored.overrides,
      byCode,
      "ALL",
    );
    expect(geomB).toEqual(geomA);
    expect(geomA.every((b) => b.bg === "" && b.fg === "")).toBe(true);

    const threeWay = findConflicts([
      block("C", 1, 650, 720),
      block("A", 1, 630, 710),
      block("B", 1, 640, 700),
      block("TOUCH", 1, 720, 780),
    ]);
    expect(threeWay).toHaveLength(3);
    expect(threeWay.map((c) => `${c.a.code}-${c.b.code}`)).toEqual(["A-B", "A-C", "B-C"]);
  });

  it("completes schedule-edit conflict checks, O(selected) exclusions, and visible fitMap in < 5ms", () => {
    const catalog = buildCourseCatalog(COURSES);
    const sampleCodes = ["STA2001", "CSC3050", "MAT3007", "DDA2001", "ECO2011", "ENG2002"];
    let state = EMPTY_STATE;
    for (const code of sampleCodes) {
      const c = catalog.byCode.get(code);
      if (c) state = addCourse(state, c);
    }

    // Warm up JIT once before measuring steady-state interactive edit latency.
    const sig = scheduleSignature(state.selections);
    const warmBlocks = resolveScheduleBlocks(sig, state.overrides, catalog.byCode, "ALL");
    findConflicts(warmBlocks);
    layoutBlocks(warmBlocks);
    const warmOcc = groupMeetingsByDay(warmBlocks);
    const selectedSet = new Set(state.selections.map((s) => s.code));
    const selectedList = [...selectedSet];
    const warmExcluded = getExcludedCodes(selectedList, catalog.exclusionIndex);
    for (const c of catalog.courses.slice(0, 60)) {
      evaluateCourseFit(
        c,
        state.overrides,
        selectedSet,
        warmExcluded,
        warmOcc,
        undefined,
        catalog.indexByCode.get(c.code),
      );
    }

    // 1. Schedule edit pipeline (resolve geometry + sweep-line conflicts + layout + merged intervals + O(selected) exclusions)
    // Measure median of 5 runs so a single GC or CI-runner scheduler pause does not cause spurious flakes.
    const editSamples: number[] = [];
    let geom = warmBlocks;
    let conflicts = findConflicts(warmBlocks);
    let slots = layoutBlocks(warmBlocks);
    let occupied = warmOcc;
    let exclusions = findExclusions(selectedList, catalog.byCode);
    let excluded = warmExcluded;
    for (let i = 0; i < 5; i += 1) {
      const editStart = performance.now();
      geom = resolveScheduleBlocks(sig, state.overrides, catalog.byCode, "ALL");
      conflicts = findConflicts(geom);
      slots = layoutBlocks(geom);
      occupied = groupMeetingsByDay(geom);
      exclusions = findExclusions(selectedList, catalog.byCode);
      excluded = getExcludedCodes(selectedList, catalog.exclusionIndex);
      editSamples.push(performance.now() - editStart);
    }
    const editMs = [...editSamples].sort((a, b) => a - b)[2]!;

    expect(geom.length).toBeGreaterThan(0);
    expect(slots.size).toBe(geom.length);
    expect(conflicts.length).toBeGreaterThanOrEqual(0);
    expect(exclusions.length).toBeGreaterThanOrEqual(0);
    expect(editMs).toBeLessThan(5);

    // 2. Visible window fitMap (60 rows against merged intervals & pre-indexed sections)
    const fitSamples: number[] = [];
    let evaluated = 0;
    for (let i = 0; i < 5; i += 1) {
      const fitStart = performance.now();
      evaluated = 0;
      for (const c of catalog.courses.slice(0, 60)) {
        evaluateCourseFit(
          c,
          state.overrides,
          selectedSet,
          excluded,
          occupied,
          undefined,
          catalog.indexByCode.get(c.code),
        );
        evaluated += 1;
      }
      fitSamples.push(performance.now() - fitStart);
    }
    const fitMs = [...fitSamples].sort((a, b) => a - b)[2]!;
    expect(evaluated).toBe(60);
    expect(fitMs).toBeLessThan(5);

    // 3. O(selected) proof: resolveScheduleBlocks + findExclusions only reads selected codes from the Map, never iterates full catalog.
    let mapGetCount = 0;
    class InstrumentedCourseMap extends Map<string, Course> {
      override get(key: string): Course | undefined {
        mapGetCount += 1;
        return super.get(key);
      }
      override forEach(): never {
        throw new Error("O(catalog) iteration detected during schedule conflict check");
      }
      override entries(): never {
        throw new Error("O(catalog) iteration detected during schedule conflict check");
      }
      override keys(): never {
        throw new Error("O(catalog) iteration detected during schedule conflict check");
      }
      override values(): never {
        throw new Error("O(catalog) iteration detected during schedule conflict check");
      }
      override [Symbol.iterator](): never {
        throw new Error("O(catalog) iteration detected during schedule conflict check");
      }
    }
    const instrumentedByCode = new InstrumentedCourseMap(catalog.byCode);

    const selectedCount = state.selections.length;
    const oSelectedBlocks = resolveScheduleBlocks(sig, state.overrides, instrumentedByCode, "ALL");
    findConflicts(oSelectedBlocks);
    findExclusions(selectedList, instrumentedByCode);
    // At most 2 Map.get calls per selected course (1 in resolveScheduleBlocks, 1 in findExclusions) — strictly O(selected), never O(1,243).
    expect(mapGetCount).toBeLessThanOrEqual(selectedCount * 2);
  });
});

describe("semicolon meeting time parsing", () => {
  it("parses standard HH:MM and semicolon-concatenated catalog time strings", () => {
    expect(parseCatalogTime("8:30")).toBe(510);
    expect(parseCatalogTime("8:30;19")).toBe(510);
    expect(parseCatalogTime("9:50;19")).toBe(590);
    expect(parseCatalogTime("10:30;09")).toBe(630);
    expect(parseCatalogTime("19:30;18")).toBe(1170);
    expect(parseCatalogTime("invalid")).toBeNull();
  });

  it("parses previously malformed semicolon meetings in COURSES into valid non-zero ranges", () => {
    const act2111 = course("ACT2111");
    const fallL08 = act2111.sections.find((s) => s.id === "FALL_L08");
    expect(fallL08?.meetings).toEqual([
      { day: 2, start: 8 * 60 + 30, end: 9 * 60 + 50, location: "Teaching Complex B206" },
    ]);

    const malformedMeetings: string[] = [];
    let totalMeetings = 0;
    for (const item of COURSES) {
      for (const sec of item.sections) {
        for (const meeting of sec.meetings) {
          totalMeetings += 1;
          if (
            (meeting.start === 0 && meeting.end === 0) ||
            meeting.start < 0 ||
            meeting.end <= meeting.start ||
            meeting.location.includes(";")
          ) {
            malformedMeetings.push(
              `${item.code}:${sec.id} (${meeting.start}-${meeting.end} @ ${meeting.location})`,
            );
          }
        }
      }
    }
    expect(totalMeetings).toBeGreaterThan(1000);
    expect(malformedMeetings).toEqual([]);
  });
});

describe("onboarding example courses", () => {
  it("contains only valid catalog courses with drawable meetings", () => {
    expect(EXAMPLE_CODES.length).toBeGreaterThanOrEqual(3);
    let state = EMPTY_STATE;
    for (const code of EXAMPLE_CODES) {
      const found = COURSES.find((c) => c.code === code);
      expect(found, `EXAMPLE_CODES contains missing course ${code}`).toBeDefined();
      const picks = fittingPicks(
        state,
        found!,
        resolveBlocks(state, COURSES).map((b) => ({
          day: b.day,
          start: b.start,
          end: b.end,
          location: b.location,
        })),
      );
      state = picks ? addCourse(state, found!, picks) : addCourse(state, found!);
    }
    const blocks = resolveBlocks(state, COURSES);
    expect(blocks.length).toBeGreaterThanOrEqual(EXAMPLE_CODES.length);
    for (const code of EXAMPLE_CODES) {
      expect(
        blocks.some((b) => b.code === code),
        `example course ${code} produced no drawable blocks`,
      ).toBe(true);
    }
    expect(findConflicts(blocks)).toEqual([]);

    // Also verify EXAMPLE_CODES works cleanly when filtered to FALL or SPRING
    for (const term of ["FALL", "SPRING"] as const) {
      let termState = EMPTY_STATE;
      for (const code of EXAMPLE_CODES) {
        const found = COURSES.find((c) => c.code === code)!;
        const occupied = blocksForTerm(resolveBlocks(termState, COURSES), term).map((b) => ({
          day: b.day,
          start: b.start,
          end: b.end,
          location: b.location,
        }));
        const picks =
          fittingPicks(termState, found, occupied, term, true) ?? defaultPicks(found, term);
        termState = addCourse(termState, found, picks);
      }
      const termBlocks = blocksForTerm(resolveBlocks(termState, COURSES), term);
      for (const code of EXAMPLE_CODES) {
        expect(
          termBlocks.some((b) => b.code === code),
          `example course ${code} produced no drawable blocks in ${term}`,
        ).toBe(true);
      }
    }
  });
});

function createMemoryStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe("localStorage persistence & multi-schedule CRUD", () => {
  it("persists and restores schedules including picks, colors, and overrides", () => {
    const storage = createMemoryStorage();
    let state = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);
    state = setPick(state, "ALPHA1000", "LEC", "FALL_L03");
    state = setColors(state, "BETA2000", { bg: "#123abc", fg: "#fefefe" });
    state = setMeetings(state, "ALPHA1000", CUSTOM_SECTION_ID, [
      { day: 5, start: 600, end: 680, location: "Lab 1" },
    ]);

    let store = createDefaultStore(EMPTY_STATE, 1000);
    store = updateActiveScheduleState(store, state, 2000);
    expect(saveScheduleStore(store, storage)).toBe(true);

    const restored = loadScheduleStore(FIXTURES, storage, 3000);
    expect(restored.schedules).toHaveLength(1);
    expect(getActiveSchedule(restored).state).toEqual(state);
  });

  it("recovers gracefully from corrupt localStorage JSON and drops unknown courses", () => {
    const storage = createMemoryStorage();
    storage.setItem(STORAGE_KEY, "{not valid json");
    const fallback = loadScheduleStore(FIXTURES, storage, 1000);
    expect(fallback.schedules).toHaveLength(1);
    expect(getActiveSchedule(fallback).state).toEqual(EMPTY_STATE);

    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        activeId: "p1",
        schedules: [
          {
            id: "p1",
            name: "Plan A",
            updatedAt: 100,
            state: {
              selections: [
                { code: "MISSING9999", picks: {}, bg: "#000000", fg: "#ffffff" },
                { code: "ALPHA1000", picks: { LEC: "FALL_L03" }, bg: "#112233", fg: "#ffffff" },
              ],
              overrides: {},
            },
          },
        ],
      }),
    );
    const cleaned = loadScheduleStore(FIXTURES, storage, 2000);
    expect(getActiveSchedule(cleaned).state.selections.map((s) => s.code)).toEqual(["ALPHA1000"]);
  });

  it("supports create, switch, rename, duplicate, delete, and shared-link import", () => {
    const stateA = addCourse(EMPTY_STATE, ALPHA);
    const stateB = addCourse(EMPTY_STATE, BETA);

    let store = createDefaultStore(stateA, 1000);
    const firstId = store.activeId;

    // Create
    store = createSchedule(store, "备选方案", stateB, 1001);
    const secondId = store.activeId;
    expect(store.schedules).toHaveLength(2);
    expect(getActiveSchedule(store).name).toBe("备选方案");
    expect(getActiveSchedule(store).state.selections.map((s) => s.code)).toEqual(["BETA2000"]);

    // Rename
    store = renameSchedule(store, secondId, "  主力课表  ", 1002);
    expect(getActiveSchedule(store).name).toBe("主力课表");
    // Blank rename is ignored
    store = renameSchedule(store, secondId, "   ", 1003);
    expect(getActiveSchedule(store).name).toBe("主力课表");

    // Duplicate
    store = duplicateSchedule(store, secondId, 1004);
    const copyId = store.activeId;
    expect(store.schedules).toHaveLength(3);
    expect(getActiveSchedule(store).name).toBe("主力课表 副本");
    expect(getActiveSchedule(store).state).toEqual(stateB);

    // Switch
    store = switchSchedule(store, firstId);
    expect(store.activeId).toBe(firstId);
    expect(getActiveSchedule(store).state).toEqual(stateA);

    // Import shared schedule without clobbering existing plans
    const sharedState = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);
    store = importSharedSchedule(store, sharedState, 1005);
    expect(store.schedules).toHaveLength(4);
    expect(getActiveSchedule(store).name).toBe("分享课表");
    expect(getActiveSchedule(store).state).toEqual(sharedState);

    // Delete down to last schedule resets cleanly instead of leaving empty array
    store = deleteSchedule(store, store.activeId, 1006);
    store = deleteSchedule(store, copyId, 1007);
    store = deleteSchedule(store, secondId, 1008);
    expect(store.schedules).toHaveLength(1);
    store = deleteSchedule(store, firstId, 1009);
    expect(store.schedules).toHaveLength(1);
    expect(getActiveSchedule(store).state).toEqual(EMPTY_STATE);
  });

  it("handles Back/Forward URL sync and shared-link metadata without clobbering saved plans", () => {
    const stateA = addCourse(EMPTY_STATE, ALPHA);
    const stateB = addCourse(EMPTY_STATE, BETA);
    const stateAB = addCourse(stateA, BETA);

    let store = createDefaultStore(stateA, 1000);
    store = createSchedule(store, "方案 B", stateB, 1001);
    expect(store.version).toBe(STORAGE_VERSION);

    // Navigating Back to "/" (empty URL) must NOT overwrite active saved plan with EMPTY_STATE
    const afterEmptyUrl = syncScheduleFromUrl(store, EMPTY_STATE, 1002);
    expect(afterEmptyUrl.schedules).toHaveLength(2);
    expect(getActiveSchedule(afterEmptyUrl).state).toEqual(stateB);

    // Navigating Back to a URL matching Plan 1 switches to Plan 1 cleanly
    const afterMatchUrl = syncScheduleFromUrl(store, stateA, 1003);
    expect(afterMatchUrl.schedules).toHaveLength(2);
    expect(getActiveSchedule(afterMatchUrl).state).toEqual(stateA);

    // Importing a brand-new shared schedule returns action="created" and preserves existing plans
    const imported = importSharedScheduleWithMeta(afterMatchUrl, stateAB, 1004);
    expect(imported.action).toBe("created");
    expect(imported.schedule.name).toBe("分享课表");
    expect(imported.store.schedules).toHaveLength(3);

    // Importing the same shared schedule again switches/noops without creating duplicates
    const switchedBack = importSharedScheduleWithMeta(
      switchSchedule(imported.store, imported.store.schedules[0]!.id),
      stateAB,
      1005,
    );
    expect(switchedBack.action).toBe("switched");
    expect(switchedBack.store.schedules).toHaveLength(3);

    // parseScheduleStore handles cross-tab payload serialization cleanly
    const reparsed = parseScheduleStore(JSON.stringify(switchedBack.store), FIXTURES, 1006);
    expect(reparsed?.schedules).toHaveLength(3);
    expect(reparsed?.activeId).toBe(switchedBack.store.activeId);
  });
});

describe("iCalendar (.ics) export", () => {
  it("generates a valid RFC 5545 calendar with weekly recurring events and escaped fields", () => {
    const blocks: Block[] = [
      {
        key: "ALPHA1000:FALL_L01:0",
        code: "ALPHA1000",
        sectionId: "FALL_L01",
        term: "FALL",
        label: "LEC 01",
        day: 1,
        start: 8 * 60 + 30,
        end: 9 * 60 + 50,
        location: "Teaching A, Room 101; Bldg B",
        instructor: "Prof. Zhang",
        bg: "#2f6f5e",
        fg: "#ffffff",
      },
      {
        key: "BETA2000:FALL_L02:0",
        code: "BETA2000",
        sectionId: "FALL_L02",
        term: "FALL",
        label: "LEC 02",
        day: 3,
        start: 13 * 60 + 30,
        end: 14 * 60 + 50,
        location: "LT-2",
        instructor: "Dr. Li",
        bg: "#3b5998",
        fg: "#ffffff",
      },
      // Invalid block (end <= start) should be omitted
      {
        key: "BAD:0",
        code: "ALPHA1000",
        sectionId: "BAD",
        label: "LEC 99",
        day: 2,
        start: 600,
        end: 600,
        location: "",
        instructor: "",
        bg: "#000000",
        fg: "#ffffff",
      },
    ];

    const ics = generateIcs(blocks, FIXTURES, {
      calendarName: "我的秋季课表",
      semesterStart: new Date(2026, 8, 2), // Wed Sep 2, 2026 -> normalized to Mon Aug 31, 2026
      weeks: 14,
      dtStamp: new Date(Date.UTC(2026, 8, 1, 0, 0, 0)),
    });

    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("END:VCALENDAR\r\n");
    expect(ics).toContain("BEGIN:VTIMEZONE\r\n");
    expect(ics).toContain("TZID:Asia/Shanghai\r\n");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain("DTSTART;TZID=Asia/Shanghai:20260831T083000\r\n");
    expect(ics).toContain("DTEND;TZID=Asia/Shanghai:20260831T095000\r\n");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=14\r\n");
    expect(ics).toContain("DTSTART;TZID=Asia/Shanghai:20260902T133000\r\n");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=WE;COUNT=14\r\n");
    expect(ics).toContain("LOCATION:Teaching A\\, Room 101\\; Bldg B\r\n");
    expect(ics).toContain("SUMMARY:ALPHA1000 Fixture Alpha (LEC 01)\r\n");
  });

  it("folds long UTF-8 CJK lines at 75 octets without splitting multi-byte characters", () => {
    const longCourse: Course = {
      ...ALPHA,
      code: "LONG3001",
      name: "人工智能与机器学习高级专题研讨课程及实践项目设计导论",
    };
    const blocks: Block[] = [
      {
        key: "LONG3001:FALL_L01:0",
        code: "LONG3001",
        sectionId: "FALL_L01",
        term: "FALL",
        label: "LEC 01",
        day: 2,
        start: 10 * 60 + 30,
        end: 11 * 60 + 50,
        location: "教学楼 A 座 101 室",
        instructor: "张教授",
        bg: "#2f6f5e",
        fg: "#ffffff",
      },
    ];

    const ics = generateIcs(blocks, [longCourse], {
      calendarName: "我的 2026 秋季主力选课方案",
      semesterStart: new Date(2026, 8, 1),
      dtStamp: new Date(Date.UTC(2026, 8, 1, 0, 0, 0)),
    });

    const rawLines = ics.split("\r\n").filter((line) => line.length > 0);
    const encoder = new TextEncoder();
    for (const line of rawLines) {
      expect(encoder.encode(line).length, `Line exceeds 75 octets: ${line}`).toBeLessThanOrEqual(
        75,
      );
      expect(line).not.toContain("\uFFFD");
    }
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain(
      "SUMMARY:LONG3001 人工智能与机器学习高级专题研讨课程及实践项目设计导论 (LEC 01)",
    );
    expect(unfolded).toContain("学分：3 · 学院：SDS");
  });
});

describe("PNG canvas timetable renderer", () => {
  it("draws course blocks, titles, and conflict badges without errors", () => {
    const drawnTexts: string[] = [];
    const mockCtx = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textBaseline: "alphabetic",
      textAlign: "left",
      globalAlpha: 1,
      fillRect: () => undefined,
      strokeRect: () => undefined,
      beginPath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      arcTo: () => undefined,
      closePath: () => undefined,
      fill: () => undefined,
      stroke: () => undefined,
      save: () => undefined,
      restore: () => undefined,
      clip: () => undefined,
      setLineDash: () => undefined,
      measureText: (text: string) => ({ width: text.length * 7 }),
      fillText: (text: string) => {
        drawnTexts.push(text);
      },
    } as unknown as CanvasRenderingContext2D;

    const blocks: Block[] = [
      {
        key: "ALPHA1000:FALL_L01:0",
        code: "ALPHA1000",
        sectionId: "FALL_L01",
        term: "FALL",
        label: "LEC 01",
        day: 1,
        start: 9 * 60,
        end: 10 * 60 + 20,
        location: "LT-1",
        instructor: "Prof. A",
        bg: "#2f6f5e",
        fg: "#ffffff",
      },
    ];

    const dims = drawTimetableCanvas(
      mockCtx,
      blocks,
      new Map([["ALPHA1000:FALL_L01:0", { col: 0, cols: 1 }]]),
      new Set(["ALPHA1000:FALL_L01:0"]),
      { title: "秋季方案", subtitle: "已选 1 门 · 3 学分", courses: FIXTURES },
    );

    expect(dims.width).toBe(1280);
    expect(dims.height).toBeGreaterThanOrEqual(520);
    expect(drawnTexts).toContain("秋季方案");
    expect(drawnTexts).toContain("ALPHA1000 LEC 01");
    expect(drawnTexts).toContain("Fixture Alpha");
    expect(drawnTexts).toContain("冲突");
  });
});

describe("indexConflictsByBlockKey", () => {
  it("indexes overlapping blocks symmetrically with exact shared overlap windows", () => {
    const a = block("A", 1, 540, 620); // 9:00-10:20
    const b = block("B", 1, 560, 640); // 9:20-10:40
    const c = block("C", 2, 540, 620); // Tuesday 9:00-10:20 (no clash)

    const indexed = indexConflictsByBlockKey([a, b, c]);
    expect(indexed.has("C")).toBe(false);
    expect(indexed.get("A")).toEqual([{ other: b, day: 1, start: 560, end: 620 }]);
    expect(indexed.get("B")).toEqual([{ other: a, day: 1, start: 560, end: 620 }]);

    // indexConflictsFromList produces the exact same index without re-running sweep-line detection
    const precomputed = findConflicts([a, b, c]);
    expect(indexConflictsFromList(precomputed)).toEqual(indexed);
  });
});

describe("structural plan equality and indexed fast paths", () => {
  it("compares PlanStates structurally without URL encoding overhead", () => {
    const base = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);
    const identical = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);
    const diffPick = setPick(base, "ALPHA1000", "LEC", "FALL_L03");
    const diffColor = setColors(base, "ALPHA1000", { bg: "#123456" });
    const diffOverride = setMeetings(base, "ALPHA1000", "FALL_L01", [
      { day: 3, start: 600, end: 680, location: "Room X" },
    ]);

    expect(arePlanStatesEqual(base, base)).toBe(true);
    expect(arePlanStatesEqual(base, identical)).toBe(true);
    expect(arePlanStatesEqual(base, diffPick)).toBe(false);
    expect(arePlanStatesEqual(base, diffColor)).toBe(false);
    expect(arePlanStatesEqual(base, diffOverride)).toBe(false);
    expect(arePlanStatesEqual(base, EMPTY_STATE)).toBe(false);
  });

  it("matches unindexed resolveBlocks and findExclusions when using prebuilt catalog indexes", () => {
    const catalog = buildCourseCatalog(COURSES);
    let state = EMPTY_STATE;
    for (const code of ["STA2001", "CSC3050", "MAT3007", "DDA2001", "ECO2011"]) {
      const c = catalog.byCode.get(code);
      if (c) state = addCourse(state, c);
    }

    expect(resolveBlocks(state, catalog.byCode, catalog.indexByCode)).toEqual(
      resolveBlocks(state, catalog.byCode),
    );
    const sig = scheduleSignature(state.selections);
    expect(
      resolveScheduleBlocks(sig, state.overrides, catalog.byCode, "FALL", catalog.indexByCode),
    ).toEqual(resolveScheduleBlocks(sig, state.overrides, catalog.byCode, "FALL"));

    const codesWithExclusion = ["MAT1001", "MAT1010", "STA2001", "CSC1001"];
    expect(findExclusions(codesWithExclusion, catalog.byCode, catalog.exclusionIndex)).toEqual(
      findExclusions(codesWithExclusion, catalog.byCode),
    );
  });
});

describe("keyboard shortcut helpers", () => {
  it("detects editable targets accurately", () => {
    expect(isEditableTarget({ tagName: "INPUT" } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: "textarea" } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: "SELECT" } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableTarget({ tagName: "DIV", isContentEditable: true } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableTarget({ tagName: "DIV", isContentEditable: false } as unknown as EventTarget),
    ).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it("matches / outside editable elements and Cmd/Ctrl+K anywhere except during IME composition", () => {
    const bodyTarget = { tagName: "BODY", isContentEditable: false } as unknown as EventTarget;
    const inputTarget = { tagName: "INPUT" } as unknown as EventTarget;

    expect(isSearchShortcut({ key: "/", target: bodyTarget })).toBe(true);
    expect(isSearchShortcut({ key: "/", target: inputTarget })).toBe(false);
    expect(isSearchShortcut({ key: "/", ctrlKey: true, target: bodyTarget })).toBe(false);
    expect(isSearchShortcut({ key: "/", isComposing: true, target: bodyTarget })).toBe(false);

    expect(isSearchShortcut({ key: "k", metaKey: true, target: inputTarget })).toBe(true);
    expect(isSearchShortcut({ key: "K", ctrlKey: true, target: bodyTarget })).toBe(true);
    expect(isSearchShortcut({ key: "k", ctrlKey: true, altKey: true, target: bodyTarget })).toBe(
      false,
    );
    expect(
      isSearchShortcut({ key: "k", metaKey: true, isComposing: true, target: bodyTarget }),
    ).toBe(false);
  });

  it("ignores / and Cmd/Ctrl+K while a modal dialog is open", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.appendChild(dialog);
    try {
      expect(isSearchShortcut({ key: "/", target: document.body })).toBe(false);
      expect(isSearchShortcut({ key: "k", metaKey: true, target: document.body })).toBe(false);
      expect(isSearchShortcut({ key: "k", ctrlKey: true, target: dialog })).toBe(false);
    } finally {
      dialog.remove();
    }
  });
});

describe("indexed catalog hot paths", () => {
  it("produces identical results for indexed vs unindexed evaluateCourseFits and filterCourses", () => {
    const catalog = buildCourseCatalog(FIXTURES);
    const state = addCourse(EMPTY_STATE, ALPHA);

    const alphaEntry = catalog.indexByCode.get("ALPHA1000");
    expect(alphaEntry?.sectionsByTypeByTerm.FALL.LEC).toHaveLength(2);
    expect(alphaEntry?.sectionsByTypeByTerm.SPRING.LEC).toHaveLength(0);
    expect(alphaEntry?.sectionsByTypeByTerm.FALL.TUT).toHaveLength(1);
    expect(alphaEntry?.sectionsByTypeByTerm.SPRING.TUT).toHaveLength(0);

    for (const term of ["ALL", "FALL", "SPRING"] as const) {
      const baseline = evaluateCourseFits(FIXTURES, FIXTURES, state, term);
      const indexed = evaluateCourseFits(FIXTURES, FIXTURES, state, term, {
        byCode: catalog.byCode,
        indexByCode: catalog.indexByCode,
        exclusionIndex: catalog.exclusionIndex,
      });
      expect(indexed).toEqual(baseline);

      const criteria = {
        school: ALL_FILTER,
        keyword: "beta",
        onlyAvailableNoConflict: false,
        selectedDays: [2],
        selectedTimeSlot: "MORNING" as const,
      };
      expect(filterCourses(FIXTURES, state, indexed, criteria, catalog.indexByCode)).toEqual(
        filterCourses(FIXTURES, state, baseline, criteria),
      );
    }
  });
});

describe("on-grid section switching logic", () => {
  it("resolves term filter from localized termLabel", () => {
    expect(resolveTermFilterFromLabel("秋季")).toBe("FALL");
    expect(resolveTermFilterFromLabel("春季")).toBe("SPRING");
    expect(resolveTermFilterFromLabel(undefined)).toBe("ALL");
  });

  it("filters eligible sections by term and respects custom meeting overrides", () => {
    const act = course("ACT2111");
    let state = addCourse(EMPTY_STATE, act, { LEC: "FALL_L04" });

    // ACT2111 has 5 Fall LEC sections with usable meetings, and 2 Spring LEC sections with empty meetings.
    expect(getEligibleSectionsForType(act, state, "LEC", "FALL")).toHaveLength(5);
    expect(getEligibleSectionsForType(act, state, "LEC", "SPRING")).toHaveLength(0);
    expect(getSwitchableSectionTypes(act, state, "FALL")).toEqual(["LEC"]);
    expect(getSwitchableSectionTypes(act, state, "SPRING")).toEqual([]);

    // Adding custom meeting overrides to both Spring sections makes SPRING switchable.
    state = setMeetings(state, "ACT2111", "SPRING_L01", [
      { day: 1, start: 540, end: 620, location: "Room 101" },
    ]);
    state = setMeetings(state, "ACT2111", "SPRING_L02", [
      { day: 3, start: 540, end: 620, location: "Room 102" },
    ]);
    expect(getEligibleSectionsForType(act, state, "LEC", "SPRING")).toHaveLength(2);
    expect(getSwitchableSectionTypes(act, state, "SPRING")).toEqual(["LEC"]);
  });

  it("computes paired multi-day alternatives, clash detection, clash-free filtering, and side-by-side layout", () => {
    const act = course("ACT2111");
    // ACT2111 FALL_L04: Mon/Wed 10:30-11:50 (630-710)
    // ACT2111 FALL_L05: Mon/Wed 13:30-14:50 (810-890)
    // ACT2111 FALL_L07: Tue/Thu 08:30-09:50 (510-590)
    const state = addCourse(EMPTY_STATE, act, { LEC: "FALL_L04" });
    const baseBlocks = blocksForTerm(resolveBlocks(state, COURSES), "FALL");
    // Add a synthetic other-course block clashing with FALL_L05 on Monday 13:30-14:50.
    const clashingOther: Block = {
      key: "STA2001:FALL_L01:0",
      code: "STA2001",
      sectionId: "FALL_L01",
      term: "FALL",
      label: "LEC 01",
      day: 1,
      start: 810,
      end: 890,
      location: "Teaching A 101",
      instructor: "Prof. Test",
      bg: "#cccccc",
      fg: "#111111",
    };

    const overlay = buildSwitchOverlayData({
      course: act,
      selection: state.selections[0]!,
      state,
      type: "LEC",
      term: "FALL",
      baseBlocks: [...baseBlocks, clashingOther],
      onlyClashFree: false,
    });

    expect(overlay).not.toBeNull();
    expect(overlay!.totalCandidates).toBe(5);
    expect(overlay!.alternativeCount).toBe(4);
    expect(overlay!.clashFreeAlternativeCount).toBe(3);
    expect(overlay!.shouldAutoFilter).toBe(false);
    expect(overlay!.currentBlocks).toHaveLength(2); // Mon & Wed for FALL_L04
    expect(overlay!.dimmedBlocks).toEqual([clashingOther]);

    const l05Blocks = overlay!.alternativeBlocks.filter((b) => b.sectionId === "FALL_L05");
    expect(l05Blocks).toHaveLength(2);
    expect(l05Blocks.every((b) => b.sectionHasConflict)).toBe(true);
    expect(l05Blocks[0]!.collidingCodes).toEqual(["STA2001"]);

    // Side-by-side slot layout places clashingOther and FALL_L05 Mon meeting in adjacent columns.
    const monL05 = l05Blocks.find((b) => b.day === 1)!;
    expect(overlay!.slots.get(clashingOther.key)?.cols).toBe(2);
    expect(overlay!.slots.get(monL05.key)?.cols).toBe(2);

    // Enabling onlyClashFree hides both meetings of FALL_L05 while keeping clash-free alternatives.
    const filtered = buildSwitchOverlayData({
      course: act,
      selection: state.selections[0]!,
      state,
      type: "LEC",
      term: "FALL",
      baseBlocks: [...baseBlocks, clashingOther],
      onlyClashFree: true,
    });
    expect(filtered!.hiddenConflictCount).toBe(1);
    expect(filtered!.alternativeBlocks.some((b) => b.sectionId === "FALL_L05")).toBe(false);
    expect(filtered!.alternativeBlocks.some((b) => b.sectionId === "FALL_L07")).toBe(true);
  });

  it("auto-enables clash-free filtering when alternatives exceed 12 (e.g. ENG1001)", () => {
    const eng = course("ENG1001");
    const fallLecs = eng.sections.filter((s) => s.term === "FALL" && s.type === "LEC");
    const state = addCourse(EMPTY_STATE, eng, { LEC: fallLecs[0]!.id });
    const baseBlocks = blocksForTerm(resolveBlocks(state, COURSES), "FALL");

    const overlay = buildSwitchOverlayData({
      course: eng,
      selection: state.selections[0]!,
      state,
      type: "LEC",
      term: "FALL",
      baseBlocks,
      onlyClashFree: true,
    });

    expect(overlay).not.toBeNull();
    expect(overlay!.alternativeCount).toBeGreaterThan(AUTO_FILTER_CLASH_FREE_THRESHOLD);
    expect(overlay!.shouldAutoFilter).toBe(true);
  });
});
