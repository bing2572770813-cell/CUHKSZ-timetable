import { describe, expect, it, vi } from "vitest";

import {
  buildCourseCatalog,
  buildCourseIndex,
  buildCourseSearchIndex,
  COURSE_CATALOG_URL,
  getLoadedCourseCatalog,
  getMatchedInstructors,
  loadCourseCatalog,
  matchesCourseInstructor,
  parseInstructorNames,
  resetCourseCatalogCache,
} from "@/lib/schedule/catalog";
import { decodeCourseCatalog, encodeCourseCatalog } from "@/lib/schedule/catalogCodec";
import { applyCuratedRelations, CURATED_EXCLUSIONS } from "@/lib/schedule/relations";
import {
  findConflicts,
  findExclusions,
  indexConflictsByBlockKey,
  indexConflictsFromList,
  layoutBlocks,
  overlaps,
} from "@/lib/schedule/conflicts";
import { COURSES, EXAMPLE_CODES } from "@/lib/schedule/courses";
import { filterCoursesByTermAndLevel, formatTerm, optionalTermLabel } from "@/lib/schedule/filters";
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
  resolvePreviewBlocks,
  resolveScheduleBlocks,
  scheduleSignature,
  setAllCoursesHidden,
  setColors,
  setMeetings,
  setPick,
  toggleCourseHidden,
} from "@/lib/schedule/state";
import { decodeSharePlan, encodeSharePlan } from "@/lib/schedule/shareLink";
import { parseScheduleStore, sanitizePlanState } from "@/lib/schedule/storage";
import {
  bucketByDay,
  compareIntervals,
  isScheduleDay,
  mergedIntervalMinutes,
  mergeIntervals,
  parseCatalogTime,
  sumIntervalMinutes,
} from "@/lib/schedule/time";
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

describe("legacy v1 schedule storage migration helpers", () => {
  it("returns null for empty, corrupt, or invalid v1 payloads", () => {
    expect(parseScheduleStore(null, FIXTURES, 1000)).toBeNull();
    expect(parseScheduleStore("", FIXTURES, 1000)).toBeNull();
    expect(parseScheduleStore("{not valid json", FIXTURES, 1000)).toBeNull();
    expect(
      parseScheduleStore(JSON.stringify({ version: 1, schedules: [] }), FIXTURES, 1000),
    ).toBeNull();
  });

  it("sanitizes unknown courses and invalid state inputs via sanitizePlanState", () => {
    expect(sanitizePlanState(null, FIXTURES)).toEqual(EMPTY_STATE);
    expect(sanitizePlanState({ selections: "not-an-array" }, FIXTURES)).toEqual(EMPTY_STATE);

    const cleaned = sanitizePlanState(
      {
        selections: [
          { code: "MISSING9999", picks: {}, bg: "#000000", fg: "#ffffff" },
          { code: "ALPHA1000", picks: { LEC: "FALL_L03" }, bg: "#112233", fg: "#ffffff" },
        ],
        overrides: {},
      },
      FIXTURES,
    );
    expect(cleaned.selections.map((s) => s.code)).toEqual(["ALPHA1000"]);
    expect(cleaned.selections[0]?.picks.LEC).toBe("FALL_L03");
  });

  it("deduplicates schedule IDs, falls back on missing activeId, and strips unknown courses", () => {
    let validState = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);
    validState = setPick(validState, "ALPHA1000", "LEC", "FALL_L03");
    validState = setColors(validState, "BETA2000", { bg: "#123abc", fg: "#fefefe" });
    validState = setMeetings(validState, "ALPHA1000", CUSTOM_SECTION_ID, [
      { day: 5, start: 600, end: 680, location: "Lab 1" },
    ]);

    const raw = JSON.stringify({
      version: 1,
      activeId: "non-existent-id",
      schedules: [
        {
          id: "dup",
          name: "Plan A",
          updatedAt: 100,
          state: validState,
        },
        {
          id: "dup",
          name: "   ",
          updatedAt: "invalid",
          state: {
            selections: [
              { code: "MISSING9999", picks: {}, bg: "#000000", fg: "#ffffff" },
              { code: "BETA2000", picks: {}, bg: "#223344", fg: "#ffffff" },
            ],
            overrides: {},
          },
        },
      ],
    });

    const parsed = parseScheduleStore(raw, FIXTURES, 5000);
    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBe(1);
    expect(parsed?.schedules).toHaveLength(2);
    expect(parsed?.activeId).toBe("dup");
    expect(parsed?.schedules[0]?.state).toEqual(validState);
    expect(parsed?.schedules[1]?.id).not.toBe("dup");
    expect(parsed?.schedules[1]?.name).toBe("方案 1");
    expect(parsed?.schedules[1]?.updatedAt).toBe(5000);
    expect(parsed?.schedules[1]?.state.selections.map((s) => s.code)).toEqual(["BETA2000"]);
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

  it("matches Cmd/Ctrl+K outside modal dialogs and IME composition, and ignores unmodified /", () => {
    const bodyTarget = { tagName: "BODY", isContentEditable: false } as unknown as EventTarget;
    const inputTarget = { tagName: "INPUT" } as unknown as EventTarget;

    expect(isSearchShortcut({ key: "/", target: bodyTarget })).toBe(false);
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

  it("ignores Cmd/Ctrl+K while a modal dialog is open", () => {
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
  it("indexes sections by term and section type in buildCourseCatalog", () => {
    const catalog = buildCourseCatalog(FIXTURES);

    const alphaEntry = catalog.indexByCode.get("ALPHA1000");
    expect(alphaEntry?.sectionsByTypeByTerm.FALL.LEC).toHaveLength(2);
    expect(alphaEntry?.sectionsByTypeByTerm.SPRING.LEC).toHaveLength(0);
    expect(alphaEntry?.sectionsByTypeByTerm.FALL.TUT).toHaveLength(1);
    expect(alphaEntry?.sectionsByTypeByTerm.SPRING.TUT).toHaveLength(0);
  });
});

describe("compact tuple course catalog & preload", () => {
  it("preserves exact course, section, meeting, and curated exclusion parity across encode/decode", () => {
    expect(COURSES).toHaveLength(1243);
    let sectionCount = 0;
    let meetingCount = 0;
    for (const course of COURSES) {
      sectionCount += course.sections.length;
      for (const section of course.sections) {
        meetingCount += section.meetings.length;
      }
    }
    expect(sectionCount).toBe(1698);
    expect(meetingCount).toBe(1331);

    // Curated exclusions are applied symmetrically
    const byCode = buildCourseIndex(COURSES);
    for (const [left, right] of CURATED_EXCLUSIONS) {
      expect(byCode.get(left)?.exclusions).toContain(right);
      expect(byCode.get(right)?.exclusions).toContain(left);
    }

    // Round-trip encode -> decode preserves every field including optional metadata
    const withMetadata: Course[] = [
      ...COURSES,
      {
        ...ALPHA,
        code: "META9999",
        note: "Special note",
        prerequisites: ["MAT1001"],
        exclusions: ["BETA2000"],
      },
    ];
    const encoded = encodeCourseCatalog(withMetadata);
    expect(encoded.v).toBe(1);
    const decoded = decodeCourseCatalog(encoded);
    expect(decoded).toEqual(withMetadata);
  });

  it("caches the in-flight catalog fetch promise and resets on network error for retry", async () => {
    resetCourseCatalogCache();
    const compactPayload = encodeCourseCatalog([
      { ...ALPHA, exclusions: [] },
      { ...BETA, exclusions: [] },
    ]);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify(compactPayload), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );

    try {
      await expect(loadCourseCatalog()).rejects.toThrow("Network down");
      expect(getLoadedCourseCatalog()).toBeNull();

      // Concurrent retry calls share a single in-flight fetch
      const [first, second] = await Promise.all([loadCourseCatalog(), loadCourseCatalog()]);
      expect(first).toBe(second);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy).toHaveBeenLastCalledWith(COURSE_CATALOG_URL);
      expect(first.courses).toHaveLength(2);
      expect(first.byCode.get("ALPHA1000")?.name).toBe(ALPHA.name);
    } finally {
      fetchSpy.mockRestore();
      resetCourseCatalogCache();
    }
  });

  it("applies curated exclusions when decoding fetched catalog payload and exposes preload URL", async () => {
    expect(COURSE_CATALOG_URL).toMatch(/\.json($|\?)/);

    resetCourseCatalogCache();
    const rawCourses = COURSES.slice(0, 5).map((c) => ({ ...c, exclusions: [] as string[] }));
    const curatedTargets = COURSES.filter((c) => c.code === "CSC1001" || c.code === "CSC1003").map(
      (c) => ({ ...c, exclusions: [] as string[] }),
    );
    const sample = [...rawCourses, ...curatedTargets];
    const expected = sample.map((c) => ({ ...c, exclusions: [...c.exclusions] }));
    applyCuratedRelations(expected);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(encodeCourseCatalog(sample)), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    try {
      const loaded = await loadCourseCatalog();
      expect(loaded.courses).toEqual(expected);
      expect(loaded.byCode.get("CSC1001")?.exclusions).toContain("CSC1003");
      expect(loaded.byCode.get("CSC1003")?.exclusions).toContain("CSC1001");
    } finally {
      fetchSpy.mockRestore();
      resetCourseCatalogCache();
    }
  });

  it("indexes section instructors with semicolon splitting, 待定 exclusion, deduplication, and term separation", () => {
    expect(parseInstructorNames("Paige CHEN; Waipong TSANG ; 待定 ; ; ")).toEqual([
      "Paige CHEN",
      "Waipong TSANG",
    ]);
    expect(parseInstructorNames("待定")).toEqual([]);
    expect(parseInstructorNames("")).toEqual([]);

    const twoTermCourse: Course = {
      ...ALPHA,
      code: "INST3001",
      name: "双学期教师测试课",
      terms: ["FALL", "SPRING"],
      sections: [
        {
          ...section("FALL_L01", "LEC", 1),
          term: "FALL",
          instructor: "待定",
        },
        {
          ...section("FALL_L02", "LEC", 2),
          term: "FALL",
          instructor: "Xinyi HUANG",
        },
        {
          ...section("FALL_L03", "LEC", 3),
          term: "FALL",
          instructor: "xinyi huang; Paige CHEN;Waipong TSANG",
        },
        {
          ...section("SPRING_L01", "LEC", 4),
          term: "SPRING",
          instructor: "Jie HUANG; 待定",
        },
      ],
    };

    const index = buildCourseSearchIndex([twoTermCourse]);
    const entry = index.get("INST3001");
    expect(entry).toBeDefined();

    expect(entry?.instructors).toEqual(["Xinyi HUANG", "Paige CHEN", "Waipong TSANG", "Jie HUANG"]);
    expect(entry?.instructorsLower).toEqual([
      "xinyi huang",
      "paige chen",
      "waipong tsang",
      "jie huang",
    ]);
    expect(entry?.instructorsByTerm.FALL).toEqual(["Xinyi HUANG", "Paige CHEN", "Waipong TSANG"]);
    expect(entry?.instructorsLowerByTerm.FALL).toEqual([
      "xinyi huang",
      "paige chen",
      "waipong tsang",
    ]);
    expect(entry?.instructorsByTerm.SPRING).toEqual(["Jie HUANG"]);
    expect(entry?.instructorsLowerByTerm.SPRING).toEqual(["jie huang"]);

    // Direct substring, reversed token order, cross-instructor non-match, and placeholder exclusion
    expect(matchesCourseInstructor(twoTermCourse, "huang", "ALL", entry)).toBe(true);
    expect(matchesCourseInstructor(twoTermCourse, "huang xinyi", "FALL", entry)).toBe(true);
    expect(matchesCourseInstructor(twoTermCourse, "huang xinyi", "SPRING", entry)).toBe(false);
    expect(matchesCourseInstructor(twoTermCourse, "jie huang", "SPRING", entry)).toBe(true);
    expect(matchesCourseInstructor(twoTermCourse, "jie huang", "FALL", entry)).toBe(false);
    expect(matchesCourseInstructor(twoTermCourse, "xinyi tsang", "ALL", entry)).toBe(false);
    expect(matchesCourseInstructor(twoTermCourse, "待定", "ALL", entry)).toBe(false);

    // Fallback when entry is undefined matches indexed behavior
    expect(matchesCourseInstructor(twoTermCourse, "tsang waipong", "FALL")).toBe(true);
    expect(matchesCourseInstructor(twoTermCourse, "tsang waipong", "SPRING")).toBe(false);
    expect(getMatchedInstructors(twoTermCourse, "huang", "ALL", entry)).toEqual([
      "Xinyi HUANG",
      "Jie HUANG",
    ]);
    expect(getMatchedInstructors(twoTermCourse, "huang", "FALL", entry)).toEqual(["Xinyi HUANG"]);
    expect(getMatchedInstructors(twoTermCourse, "huang", "SPRING")).toEqual(["Jie HUANG"]);
  });
});

describe("per-course hide toggle, persistence, and ghost previews", () => {
  it("hides and restores a course without losing picks, colors, or meeting overrides", () => {
    let state: PlanState = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);
    state = setPick(state, "ALPHA1000", "LEC", "FALL_L03");
    state = setColors(state, "ALPHA1000", { bg: "#123456", fg: "#ffffff" });
    state = setMeetings(state, "ALPHA1000", "FALL_L03", [
      { day: 4, start: 600, end: 680, location: "Room 404" },
    ]);

    const hiddenState = toggleCourseHidden(state, "ALPHA1000");
    expect(hiddenState.selections[0]?.hidden).toBe(true);
    expect(hiddenState.selections[0]?.picks).toEqual(state.selections[0]?.picks);
    expect(hiddenState.selections[0]?.bg).toBe("#123456");
    expect(hiddenState.selections[0]?.fg).toBe("#ffffff");
    expect(hiddenState.overrides["ALPHA1000"]).toEqual(state.overrides["ALPHA1000"]);
    expect(arePlanStatesEqual(state, hiddenState)).toBe(false);

    // Hidden course is excluded from scheduleSignature and resolveBlocks
    expect(scheduleSignature(hiddenState.selections)).not.toContain("ALPHA1000");
    expect(scheduleSignature(hiddenState.selections)).toContain("BETA2000");
    expect(resolveBlocks(hiddenState, FIXTURES).map((b) => b.code)).toEqual(["BETA2000"]);

    // Ghost preview resolves blocks only for hidden selections, honoring overrides and colors
    const preview = resolvePreviewBlocks(hiddenState, "ALPHA1000", FIXTURES);
    expect(preview.length).toBeGreaterThan(0);
    expect(preview.every((b) => b.code === "ALPHA1000" && b.bg === "#123456")).toBe(true);
    expect(preview.some((b) => b.location === "Room 404")).toBe(true);
    expect(resolvePreviewBlocks(hiddenState, "BETA2000", FIXTURES)).toEqual([]);

    // Restoring removes the hidden flag and brings back exact picks, colors, and overrides
    const restoredState = toggleCourseHidden(hiddenState, "ALPHA1000");
    expect(restoredState.selections[0]?.hidden).toBeUndefined();
    expect(arePlanStatesEqual(state, restoredState)).toBe(true);
    expect(resolveBlocks(restoredState, FIXTURES)).toEqual(resolveBlocks(state, FIXTURES));
  });

  it("supports bulk hiding and showing all courses in one step", () => {
    const state = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);
    const allHidden = setAllCoursesHidden(state, true);
    expect(allHidden.selections.every((s) => s.hidden === true)).toBe(true);
    expect(scheduleSignature(allHidden.selections)).toBe("");
    expect(resolveBlocks(allHidden, FIXTURES)).toEqual([]);

    const allVisible = setAllCoursesHidden(allHidden, false);
    expect(allVisible.selections.every((s) => s.hidden === undefined)).toBe(true);
    expect(arePlanStatesEqual(allVisible, state)).toBe(true);
  });

  it("round-trips hidden flags through URL state, storage sanitization, and share links while staying backward-compatible", () => {
    let state: PlanState = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);
    state = toggleCourseHidden(state, "ALPHA1000");

    // URL state round-trip
    const encoded = encodeState(state);
    expect(encoded.s).toContain("-h~");
    expect(encoded.s).not.toMatch(/-h$/);
    const decoded = decodeState(encoded, FIXTURES);
    expect(decoded).toEqual(state);
    expect(decoded.selections[0]?.hidden).toBe(true);
    expect(decoded.selections[1]?.hidden).toBeUndefined();

    // Backward compatibility: older links without trailing flag decode as visible
    const legacyDecoded = decodeState(
      { s: "ALPHA1000-FALL_L01.FALL_T01-dff0e7-174a35~BETA2000-FALL_L02-fcecd0-6e4710" },
      FIXTURES,
    );
    expect(legacyDecoded.selections[0]?.hidden).toBeUndefined();
    expect(legacyDecoded.selections[1]?.hidden).toBeUndefined();

    // Storage sanitization round-trip
    const sanitized = sanitizePlanState(state, FIXTURES);
    expect(sanitized).toEqual(state);

    // Share link round-trip
    const token = encodeSharePlan(state, "Plan A");
    const shared = decodeSharePlan(token, FIXTURES);
    expect(shared?.state).toEqual(state);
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

describe("shared schedule time helpers (time.ts)", () => {
  it("merges overlapping, touching, and nested half-open intervals without mutating input", () => {
    const input = [
      { start: 600, end: 720 }, // outer
      { start: 620, end: 680 }, // nested inside [600, 720)
      { start: 720, end: 780 }, // touching at 720
      { start: 510, end: 560 }, // disjoint earlier
      { start: 560, end: 590 }, // touching at 560
      { start: 900, end: 900 }, // empty (dropped)
      { start: 960, end: 900 }, // inverted (dropped)
    ];
    const snapshot = input.map((iv) => ({ ...iv }));

    const merged = mergeIntervals(input);
    expect(merged).toEqual([
      { start: 510, end: 590 },
      { start: 600, end: 780 },
    ]);
    expect(input).toEqual(snapshot);
    expect(sumIntervalMinutes(merged)).toBe(260);
    expect(mergedIntervalMinutes(input)).toBe(260);
  });

  it("handles empty and all-invalid interval lists", () => {
    expect(mergeIntervals([])).toEqual([]);
    expect(sumIntervalMinutes([])).toBe(0);
    expect(mergedIntervalMinutes([])).toBe(0);
    expect(
      mergeIntervals([
        { start: 600, end: 600 },
        { start: 700, end: 650 },
        { start: Number.NaN, end: 700 },
      ]),
    ).toEqual([]);
    expect(compareIntervals({ start: 540, end: 600 }, { start: 540, end: 620 })).toBeLessThan(0);
  });

  it("buckets day 1-6 items while skipping out-of-range days and applying validOnly/filter/sort", () => {
    expect(isScheduleDay(1)).toBe(true);
    expect(isScheduleDay(6)).toBe(true);
    expect(isScheduleDay(0)).toBe(false);
    expect(isScheduleDay(7)).toBe(false);
    expect(isScheduleDay(-1)).toBe(false);
    expect(isScheduleDay(2.5)).toBe(false);
    expect(isScheduleDay(Number.NaN)).toBe(false);

    const emptyBuckets = bucketByDay([]);
    expect(emptyBuckets).toEqual({ 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] });

    const items = [
      block("mon-late", 1, 700, 780),
      block("mon-early", 1, 540, 620),
      block("mon-empty", 1, 650, 650),
      block("sat", 6, 600, 680),
      block("sun-0", 0, 540, 620),
      block("sun-7", 7, 540, 620),
      block("frac", 1.5, 540, 620),
      block("neg", -2, 540, 620),
    ];

    const buckets = bucketByDay(items, {
      validOnly: true,
      sort: true,
      filter: (b) => b.key !== "sat",
    });

    expect(buckets[1].map((b) => b.key)).toEqual(["mon-early", "mon-late"]);
    expect(buckets[2]).toEqual([]);
    expect(buckets[6]).toEqual([]);
  });

  it("ignores out-of-range days in findConflicts and layoutBlocks", () => {
    const blocks = [
      block("sun-a", 0, 540, 620),
      block("sun-b", 0, 560, 640),
      block("day7-a", 7, 540, 620),
      block("day7-b", 7, 560, 640),
      block("frac-a", 1.5, 540, 620),
      block("mon-a", 1, 540, 620),
    ];
    expect(findConflicts(blocks)).toEqual([]);
    const slots = layoutBlocks(blocks);
    expect(slots.size).toBe(1);
    expect(slots.get("mon-a")).toEqual({ col: 0, cols: 1 });
  });
});
