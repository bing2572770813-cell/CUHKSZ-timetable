import { describe, expect, it } from "vitest";

import {
  computeCreditTotal,
  computeFreeWeekdays,
  computeScheduleInsights,
  DEFAULT_MAX_GAP_MINUTES,
  DEFAULT_WARNING_STREAK_COUNT,
  DEFAULT_WARNING_STREAK_MINUTES,
} from "@/lib/schedule/analytics";
import {
  findConflicts,
  findExclusions,
  indexConflictsByBlockKey,
  indexConflictsFromList,
  layoutBlocks,
  overlaps,
  type Conflict,
} from "@/lib/schedule/conflicts";
import type { Block, Course, Selection } from "@/lib/schedule/types";

function makeBlock(
  key: string,
  day: number,
  start: number,
  end: number,
  overrides: Partial<Block> = {},
): Block {
  return {
    key,
    code: overrides.code ?? key,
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
    ...overrides,
  };
}

function makeCourse(code: string, credits: number, exclusions: string[] = []): Course {
  return {
    code,
    name: `${code} Course`,
    credits,
    language: "EN",
    quota: 60,
    school: "SDS",
    level: "UG",
    terms: ["FALL"],
    prerequisites: [],
    exclusions,
    note: "",
    sections: [],
  };
}

function makeSelection(code: string, hidden = false): Selection {
  return {
    code,
    picks: { LEC: "FALL_L01" },
    bg: "#2f6f5e",
    fg: "#ffffff",
    ...(hidden ? { hidden: true } : {}),
  };
}

function assertNoBadNumbers(value: unknown, path = "root"): void {
  if (typeof value === "number") {
    expect(Number.isFinite(value), `${path} should be finite`).toBe(true);
    expect(Object.is(value, -0), `${path} should not be -0`).toBe(false);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoBadNumbers(item, `${path}[${index}]`));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      assertNoBadNumbers(nested, `${path}.${key}`);
    }
  }
}

describe("conflicts.ts — overlap boundaries, indexing, layout, and exclusions", () => {
  it("distinguishes adjacent non-overlapping spans from 1-minute overlaps", () => {
    // Exact boundary: end === start does not overlap
    expect(overlaps({ day: 1, start: 510, end: 590 }, { day: 1, start: 590, end: 670 })).toBe(
      false,
    );
    expect(overlaps({ day: 1, start: 590, end: 670 }, { day: 1, start: 510, end: 590 })).toBe(
      false,
    );

    // 1-minute overlap
    expect(overlaps({ day: 1, start: 510, end: 591 }, { day: 1, start: 590, end: 670 })).toBe(true);

    // Contained interval
    expect(overlaps({ day: 2, start: 600, end: 800 }, { day: 2, start: 650, end: 700 })).toBe(true);

    // Different days never overlap
    expect(overlaps({ day: 1, start: 510, end: 590 }, { day: 2, start: 510, end: 590 })).toBe(
      false,
    );
  });

  it("handles multi-block cascades and computes exact overlap windows", () => {
    const a = makeBlock("A", 1, 540, 720); // 09:00–12:00
    const b = makeBlock("B", 1, 560, 620); // 09:20–10:20
    const c = makeBlock("C", 1, 619, 680); // 10:19–11:20 (1-min overlap with B)
    const d = makeBlock("D", 1, 720, 800); // 12:00–13:20 (adjacent to A, no conflict)

    const conflicts = findConflicts([a, b, c, d]);
    expect(conflicts).toHaveLength(3);
    expect(
      conflicts.map((item) => ({
        pair: [item.a.key, item.b.key],
        day: item.day,
        start: item.start,
        end: item.end,
      })),
    ).toEqual([
      { pair: ["A", "B"], day: 1, start: 560, end: 620 },
      { pair: ["A", "C"], day: 1, start: 619, end: 680 },
      { pair: ["B", "C"], day: 1, start: 619, end: 620 },
    ]);

    const indexed = indexConflictsByBlockKey([a, b, c, d]);
    expect(indexed.get("A")).toHaveLength(2);
    expect(indexed.get("B")).toHaveLength(2);
    expect(indexed.get("C")).toHaveLength(2);
    expect(indexed.get("D")).toBeUndefined();
    expect(indexConflictsFromList(conflicts)).toEqual(indexed);
  });

  it("respects personal-block conflict participation flags", () => {
    const courseBlock = makeBlock("CSC1001", 3, 600, 680, { kind: "course" });
    const blockingPersonal = makeBlock("PB-BLOCK", 3, 630, 710, {
      kind: "personal",
      personalBlockId: "pb-1",
      blocksConflict: true,
    });
    const passivePersonal = makeBlock("PB-PASSIVE", 3, 610, 690, {
      kind: "personal",
      personalBlockId: "pb-2",
      blocksConflict: false,
    });

    const conflicts = findConflicts([courseBlock, blockingPersonal, passivePersonal]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      day: 3,
      start: 630,
      end: 680,
    });
    expect([conflicts[0]!.a.key, conflicts[0]!.b.key]).toEqual(["CSC1001", "PB-BLOCK"]);

    // Side-by-side layout still places passive personal blocks without overlapping visually
    const slots = layoutBlocks([courseBlock, blockingPersonal, passivePersonal]);
    expect(slots.get("CSC1001")).toEqual({ col: 0, cols: 3 });
    expect(slots.get("PB-PASSIVE")).toEqual({ col: 1, cols: 3 });
    expect(slots.get("PB-BLOCK")).toEqual({ col: 2, cols: 3 });
  });

  it("produces identical deterministic conflict and layout results regardless of input order", () => {
    const blocks: Block[] = [
      makeBlock("B2", 2, 600, 700),
      makeBlock("A1", 1, 510, 600),
      makeBlock("A2", 1, 510, 600),
      makeBlock("B1", 2, 580, 640),
      makeBlock("A3", 1, 550, 620),
    ];

    const forward = findConflicts(blocks);
    const reversed = findConflicts([...blocks].reverse());
    const rotated = findConflicts([...blocks.slice(2), ...blocks.slice(0, 2)]);

    const summarize = (list: Conflict[]) =>
      list.map((c) => `${c.day}:${c.start}-${c.end}:${c.a.key}/${c.b.key}`);

    expect(summarize(reversed)).toEqual(summarize(forward));
    expect(summarize(rotated)).toEqual(summarize(forward));

    const layoutForward = layoutBlocks(blocks);
    const layoutReversed = layoutBlocks([...blocks].reverse());
    expect(Array.from(layoutReversed.entries()).sort()).toEqual(
      Array.from(layoutForward.entries()).sort(),
    );
  });

  it("guards against null, undefined, malformed, out-of-range, reversed, and duplicate inputs", () => {
    expect(overlaps(null as unknown as Block, makeBlock("A", 1, 510, 590))).toBe(false);
    expect(overlaps({ day: 0, start: 510, end: 590 }, { day: 0, start: 510, end: 590 })).toBe(
      false,
    );
    expect(overlaps({ day: 7, start: 510, end: 590 }, { day: 7, start: 510, end: 590 })).toBe(
      false,
    );
    expect(overlaps({ day: 1.5, start: 510, end: 590 }, { day: 1.5, start: 510, end: 590 })).toBe(
      false,
    );
    expect(overlaps({ day: 1, start: 600, end: 500 }, { day: 1, start: 520, end: 580 })).toBe(
      false,
    );
    expect(
      overlaps({ day: 1, start: Number.NaN, end: 590 }, { day: 1, start: 510, end: 590 }),
    ).toBe(false);
    expect(overlaps({ day: 1, start: -10, end: 590 }, { day: 1, start: 510, end: 590 })).toBe(
      false,
    );
    expect(overlaps({ day: 1, start: 510, end: 1500 }, { day: 1, start: 510, end: 590 })).toBe(
      false,
    );

    const valid = makeBlock("VALID", 1, 540, 620);
    const duplicate = makeBlock("VALID", 1, 540, 620);
    const malformed = [
      null,
      undefined,
      {},
      makeBlock("", 1, 540, 620),
      makeBlock("BAD_DAY_FLOAT", 2.5, 540, 620),
      makeBlock("BAD_DAY_HIGH", 7, 540, 620),
      makeBlock("BAD_REVERSED", 1, 620, 540),
      makeBlock("BAD_ZERO", 1, 540, 540),
      makeBlock("BAD_NAN", 1, Number.NaN, 620),
      makeBlock("BAD_INF", 1, 540, Number.POSITIVE_INFINITY),
      makeBlock("BAD_NEG", 1, -5, 620),
      makeBlock("BAD_OVER", 1, 540, 1441),
      valid,
      duplicate,
    ] as unknown as Block[];

    expect(findConflicts(null as unknown as Block[])).toEqual([]);
    expect(findConflicts(undefined as unknown as Block[])).toEqual([]);
    expect(findConflicts(malformed)).toEqual([]);

    const slots = layoutBlocks(malformed);
    expect(slots.size).toBe(1);
    expect(slots.get("VALID")).toEqual({ col: 0, cols: 1 });

    expect(indexConflictsFromList(null as unknown as Conflict[]).size).toBe(0);
    expect(
      indexConflictsFromList([
        null as unknown as Conflict,
        { a: valid, b: null as unknown as Block, day: 1, start: 540, end: 620 },
      ]).size,
    ).toBe(0);
  });

  it("handles exclusions safely with deduplication, maps, indexes, and malformed inputs", () => {
    const courses = [
      makeCourse("STA2001", 3, ["ECO2121"]),
      makeCourse("ECO2121", 3, []),
      makeCourse("CSC1001", 3, []),
    ];
    const courseMap = new Map(courses.map((c) => [c.code, c]));
    const index = new Map<string, ReadonlySet<string>>([
      ["STA2001", new Set(["ECO2121"])],
      ["ECO2121", new Set(["STA2001"])],
    ]);

    // Duplicate codes do not produce duplicate exclusion pairs
    expect(findExclusions(["STA2001", "STA2001", "ECO2121", "ECO2121"], courses)).toEqual([
      { a: "STA2001", b: "ECO2121" },
    ]);
    expect(findExclusions(["STA2001", "ECO2121"], courseMap)).toEqual([
      { a: "STA2001", b: "ECO2121" },
    ]);
    expect(findExclusions(["STA2001", "ECO2121"], [], index)).toEqual([
      { a: "STA2001", b: "ECO2121" },
    ]);

    expect(findExclusions(null as unknown as string[], courses)).toEqual([]);
    expect(findExclusions(["STA2001", "ECO2121"], null as unknown as Course[])).toEqual([]);
  });

  it("never mutates frozen caller inputs", () => {
    const blocks = Object.freeze([
      Object.freeze(makeBlock("B", 2, 700, 780)),
      Object.freeze(makeBlock("A", 1, 600, 680)),
      Object.freeze(makeBlock("C", 1, 640, 720)),
    ]);
    const codes = Object.freeze(["STA2001", "ECO2121"]);
    const courses = Object.freeze([
      Object.freeze(makeCourse("STA2001", 3, ["ECO2121"])),
      Object.freeze(makeCourse("ECO2121", 3, [])),
    ]);

    const conflicts = findConflicts(blocks);
    expect(conflicts).toHaveLength(1);
    expect(blocks.map((b) => b.key)).toEqual(["B", "A", "C"]);

    const slots = layoutBlocks(blocks);
    expect(slots.size).toBe(3);

    const exclusions = findExclusions(codes, courses);
    expect(exclusions).toHaveLength(1);
    expect(codes).toEqual(["STA2001", "ECO2121"]);
  });
});

describe("analytics.ts — workload insights, credits, edge cases, and immutability", () => {
  it("returns clean zeroed insights for empty schedules with no NaN, Infinity, or -0", () => {
    const insights = computeScheduleInsights([]);
    expect(insights.totalMinutes).toBe(0);
    expect(insights.totalHours).toBe(0);
    expect(insights.activeDays).toEqual([]);
    expect(insights.freeDays).toEqual([1, 2, 3, 4, 5]);
    expect(insights.busiestDay).toBeNull();
    expect(insights.lightestDay).toBeNull();
    expect(insights.earliestStart).toBeNull();
    expect(insights.latestEnd).toBeNull();
    expect(insights.totalGapMinutes).toBe(0);
    expect(insights.totalGapCount).toBe(0);
    expect(insights.backToBackStreaks).toEqual([]);
    expect(insights.streakWarnings).toEqual([]);
    expect(insights.longestStreak).toBeNull();
    expect(insights.timeOfDay).toEqual({
      morningMinutes: 0,
      afternoonMinutes: 0,
      eveningMinutes: 0,
      morningRatio: 0,
      afternoonRatio: 0,
      eveningRatio: 0,
    });
    expect(insights.totalCredits).toBe(0);
    expect(insights.personalBlockCount).toBe(0);
    expect(insights.courseBlockCount).toBe(0);
    expect(insights.dailyLoads).toHaveLength(6);
    assertNoBadNumbers(insights);
  });

  it("computes busiest/lightest days, gaps, streaks, longestStreak, and morning/afternoon/evening balance", () => {
    const blocks: Block[] = [
      // Monday: 3 back-to-back morning/afternoon classes (8:30-9:50, 10:00-11:20, 11:30-12:50)
      makeBlock("m1", 1, 510, 590, { code: "CSC1001" }),
      makeBlock("m2", 1, 600, 680, { code: "MAT1001" }),
      makeBlock("m3", 1, 690, 770, { code: "STA2001" }),
      // Wednesday: 1 afternoon + 1 evening class with a 180-min gap (13:30-15:00, 18:00-19:30)
      makeBlock("w1", 3, 810, 900, { code: "CSC1001" }),
      makeBlock("w2", 3, 1080, 1170, { code: "GEA2000" }),
      // Saturday: 1 short personal study block (10:00-11:00) — should not reduce weekday freeDays
      makeBlock("s1", 6, 600, 660, { code: "自习", kind: "personal", personalBlockId: "pb-1" }),
    ];

    const insights = computeScheduleInsights(blocks);

    expect(insights.totalMinutes).toBe(240 + 180 + 60);
    expect(insights.totalHours).toBe(8);
    expect(insights.activeDays).toEqual([1, 3, 6]);
    expect(insights.freeDays).toEqual([2, 4, 5]);
    expect(insights.busiestDay).toEqual({
      day: 1,
      dayLabel: "周一",
      minutes: 240,
      hours: 4,
      blockCount: 3,
    });
    expect(insights.lightestDay).toEqual({
      day: 6,
      dayLabel: "周六",
      minutes: 60,
      hours: 1,
      blockCount: 1,
    });

    // Gaps: Monday has two 10-min passing gaps (20m, 2 gaps); Wednesday has one 180-min gap; Saturday has 0
    expect(insights.dailyLoads[0]).toMatchObject({ gapMinutes: 20, gapCount: 2 });
    expect(insights.dailyLoads[2]).toMatchObject({ gapMinutes: 180, gapCount: 1 });
    expect(insights.totalGapMinutes).toBe(200);
    expect(insights.totalGapCount).toBe(3);

    // Longest streak & warning
    expect(insights.longestStreak).toMatchObject({
      day: 1,
      count: 3,
      start: 510,
      end: 770,
      durationMinutes: 260,
      courses: ["CSC1001", "MAT1001", "STA2001"],
    });
    expect(insights.streakWarnings).toHaveLength(1);

    // Time of day balance:
    // Morning (<720): Mon 80+80+30 (690..720) + Sat 60 = 250
    // Afternoon (720..1080): Mon 50 (720..770) + Wed 90 (810..900) = 140
    // Evening (>=1080): Wed 90 (1080..1170) = 90
    expect(insights.timeOfDay.morningMinutes).toBe(250);
    expect(insights.timeOfDay.afternoonMinutes).toBe(140);
    expect(insights.timeOfDay.eveningMinutes).toBe(90);
    expect(
      insights.timeOfDay.morningMinutes +
        insights.timeOfDay.afternoonMinutes +
        insights.timeOfDay.eveningMinutes,
    ).toBe(insights.totalMinutes);

    expect(insights.courseBlockCount).toBe(5);
    expect(insights.personalBlockCount).toBe(1);
    assertNoBadNumbers(insights);
  });

  it("computes credit totals safely with hidden courses, duplicates, and non-finite/negative credits", () => {
    const courses: Course[] = [
      makeCourse("CSC1001", 3),
      makeCourse("MAT1001", 3.5),
      makeCourse("HIDDEN1", 4),
      makeCourse("NAN1000", Number.NaN),
      makeCourse("INF1000", Number.POSITIVE_INFINITY),
      makeCourse("NEG1000", -3),
      makeCourse("ZERO1000", -0),
    ];

    const selections: Selection[] = [
      makeSelection("CSC1001"),
      makeSelection("CSC1001"), // duplicate should not double-count
      makeSelection("MAT1001"),
      makeSelection("HIDDEN1", true),
      makeSelection("NAN1000"),
      makeSelection("INF1000"),
      makeSelection("NEG1000"),
      makeSelection("ZERO1000"),
      makeSelection("MISSING999"),
    ];

    expect(computeCreditTotal(selections, courses)).toBe(6.5);
    expect(computeCreditTotal(selections, courses, { includeHidden: true })).toBe(10.5);
    expect(computeCreditTotal(null, courses)).toBe(0);
    expect(computeCreditTotal(selections, null)).toBe(0);

    // When selections are passed to computeScheduleInsights, hidden course blocks and credits are excluded
    const blocks: Block[] = [
      makeBlock("b1", 1, 510, 590, { code: "CSC1001" }),
      makeBlock("b2", 2, 510, 590, { code: "HIDDEN1" }),
      makeBlock("p1", 3, 600, 680, { code: "HIDDEN1", kind: "personal", personalBlockId: "pb-1" }),
    ];

    const withHiddenExcluded = computeScheduleInsights(blocks, { courses, selections });
    expect(withHiddenExcluded.totalCredits).toBe(6.5);
    expect(withHiddenExcluded.activeDays).toEqual([1, 3]); // HIDDEN1 course excluded, personal block kept
    expect(withHiddenExcluded.courseBlockCount).toBe(1);
    expect(withHiddenExcluded.personalBlockCount).toBe(1);

    // When only courses are provided (no selections), credits are inferred from unique non-personal blocks
    const inferredCredits = computeScheduleInsights(blocks, { courses });
    expect(inferredCredits.totalCredits).toBe(7); // CSC1001 (3) + HIDDEN1 (4), personal ignored
    assertNoBadNumbers(withHiddenExcluded);
    assertNoBadNumbers(inferredCredits);
  });

  it("guards against malformed blocks, invalid options, and duplicate keys without throwing or producing bad numbers", () => {
    const valid = makeBlock("OK", 2, -0, 60, { code: "CSC1001" });
    const duplicate = makeBlock("OK", 2, 0, 60, { code: "CSC1001" });
    const malformed = [
      null,
      undefined,
      { day: 1, start: Number.NaN, end: 600 },
      { day: 1, start: 600, end: Number.POSITIVE_INFINITY },
      { day: 1, start: 600, end: 500 },
      { day: 1, start: 600, end: 600 },
      { day: 0, start: 510, end: 590 },
      { day: 7, start: 510, end: 590 },
      { day: 2.5, start: 510, end: 590 },
      { day: 1, start: -10, end: 590 },
      { day: 1, start: 510, end: 1500 },
      valid,
      duplicate,
    ] as unknown as Block[];

    expect(computeFreeWeekdays(null as unknown as Block[])).toEqual([1, 2, 3, 4, 5]);
    expect(computeFreeWeekdays(malformed)).toEqual([1, 3, 4, 5]);

    const insights = computeScheduleInsights(malformed, {
      maxGapMinutes: Number.NaN,
      warningStreakCount: -5,
      warningStreakMinutes: Number.POSITIVE_INFINITY,
    });
    expect(insights.totalMinutes).toBe(60);
    expect(insights.courseBlockCount).toBe(1);
    expect(insights.activeDays).toEqual([2]);
    expect(insights.freeDays).toEqual([1, 3, 4, 5]);
    expect(insights.earliestStart).toBe(0);
    expect(Object.is(insights.earliestStart, -0)).toBe(false);
    assertNoBadNumbers(insights);

    // Exported default constants remain intact
    expect(DEFAULT_MAX_GAP_MINUTES).toBe(15);
    expect(DEFAULT_WARNING_STREAK_COUNT).toBe(3);
    expect(DEFAULT_WARNING_STREAK_MINUTES).toBe(180);
  });

  it("is deterministic across shuffled block order and does not mutate frozen inputs", () => {
    const blocks = Object.freeze([
      Object.freeze(makeBlock("c", 2, 690, 770, { code: "STA2001" })),
      Object.freeze(makeBlock("a", 2, 510, 590, { code: "CSC1001" })),
      Object.freeze(makeBlock("b", 2, 600, 680, { code: "MAT1001" })),
      Object.freeze(makeBlock("d", 4, 900, 980, { code: "GEA2000" })),
    ]);

    const forward = computeScheduleInsights(blocks);
    const reversed = computeScheduleInsights([...blocks].reverse());

    expect(reversed).toEqual(forward);
    expect(blocks.map((b) => b.key)).toEqual(["c", "a", "b", "d"]);
  });
});
