import { describe, expect, it } from "vitest";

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
  EMPTY_STATE,
  resolveBlocks,
  setColors,
  setMeetings,
  setPick,
} from "@/lib/schedule/state";
import {
  CUSTOM_SECTION_ID,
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
