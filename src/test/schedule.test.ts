import { describe, expect, it } from "vitest";

import {
  buildCourseCatalog,
  buildCourseIndex,
  buildCourseSearchIndex,
  getLoadedCourseCatalog,
  loadCourseCatalog,
  resetCourseCatalogCache,
} from "@/lib/schedule/catalog";
import { findConflicts, findExclusions, layoutBlocks, overlaps } from "@/lib/schedule/conflicts";
import { COURSES } from "@/lib/schedule/courses";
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
import { PRESETS } from "@/lib/schedule/palette";
import {
  addCourse,
  blocksForTerm,
  buildExclusionIndex,
  courseHasBlocks,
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
    const editStart = performance.now();
    const geom = resolveScheduleBlocks(sig, state.overrides, catalog.byCode, "ALL");
    const conflicts = findConflicts(geom);
    const slots = layoutBlocks(geom);
    const occupied = groupMeetingsByDay(geom);
    const exclusions = findExclusions(selectedList, catalog.byCode);
    const excluded = getExcludedCodes(selectedList, catalog.exclusionIndex);
    const editMs = performance.now() - editStart;

    expect(geom.length).toBeGreaterThan(0);
    expect(slots.size).toBe(geom.length);
    expect(conflicts.length).toBeGreaterThanOrEqual(0);
    expect(exclusions.length).toBeGreaterThanOrEqual(0);
    expect(editMs).toBeLessThan(5);

    // 2. Visible window fitMap (60 rows against merged intervals & pre-indexed sections)
    const fitStart = performance.now();
    let evaluated = 0;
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
    const fitMs = performance.now() - fitStart;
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
