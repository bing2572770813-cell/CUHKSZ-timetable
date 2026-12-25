import { describe, expect, it } from "vitest";

import { buildCourseSearchIndex } from "@/lib/schedule/catalog";
import {
  ALL_FILTER,
  filterCourses,
  filterCoursesByTermAndLevel,
  formatTerm,
  isUsableMeeting as reexportedIsUsableMeeting,
  matchesCourseQuery,
  normalizeQueryTokens,
  optionalTermLabel,
  type CourseFilterCriteria,
  type LevelFilter,
} from "@/lib/schedule/filters";
import {
  clampMinutes,
  DAY_END,
  DAY_LABELS,
  DAY_START,
  dayLabel,
  DAYS,
  formatRange,
  formatTime,
  fromInputTime,
  intervalDuration,
  intervalsOverlap,
  isUsableMeeting,
  MINUTES_PER_DAY,
  parseCatalogTime,
  summarizeMeetings,
  toInputTime,
  WEEKDAYS,
} from "@/lib/schedule/time";
import type { Course, Meeting, Term, TermFilter } from "@/lib/schedule/types";

function makeCourse(overrides: Partial<Course> = {}): Course {
  return {
    code: "CSC3001",
    name: "离散数学 Discrete Mathematics",
    credits: 3,
    language: "EN",
    quota: 100,
    school: "SDS",
    level: "UG",
    terms: ["FALL"],
    prerequisites: [],
    exclusions: [],
    note: "",
    sections: [
      {
        id: "FALL_L01",
        term: "FALL",
        type: "LEC",
        label: "LEC 01",
        instructor: "Prof. Zhang Wei",
        meetings: [{ day: 1, start: 510, end: 590, location: "TD 101" }],
      },
    ],
    ...overrides,
  };
}

function makeMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    day: 1,
    start: 510,
    end: 590,
    location: "TD 101",
    ...overrides,
  };
}

describe("filters.ts", () => {
  it("preserves re-exported isUsableMeeting and term label helpers", () => {
    expect(reexportedIsUsableMeeting).toBe(isUsableMeeting);
    expect(ALL_FILTER).toBe("全部");
    expect(formatTerm("FALL")).toBe("秋季");
    expect(formatTerm("SPRING")).toBe("春季");
    expect(formatTerm("SUMMER" as unknown as Term)).toBe("");
    expect(formatTerm(null as unknown as Term)).toBe("");

    expect(optionalTermLabel("ALL")).toBeUndefined();
    expect(optionalTermLabel("FALL")).toBe("秋季");
    expect(optionalTermLabel("SPRING")).toBe("春季");
    expect(optionalTermLabel("INVALID" as unknown as TermFilter)).toBeUndefined();
  });

  describe("normalizeQueryTokens", () => {
    it("normalizes case, collapses whitespace, and deduplicates while preserving order", () => {
      expect(normalizeQueryTokens("  CSC3001   discrete  csc3001\tMATH  ")).toEqual([
        "csc3001",
        "discrete",
        "math",
      ]);
      expect(normalizeQueryTokens("SINGLE")).toEqual(["single"]);
    });

    it("preserves CJK characters and regex-special punctuation verbatim", () => {
      expect(normalizeQueryTokens("线性代数 C++ (Honors) [A-Z]*?\\")).toEqual([
        "线性代数",
        "c++",
        "(honors)",
        "[a-z]*?\\",
      ]);
    });

    it("returns an empty array for empty, whitespace-only, or non-string inputs", () => {
      expect(normalizeQueryTokens("")).toEqual([]);
      expect(normalizeQueryTokens("   \t\n  ")).toEqual([]);
      expect(normalizeQueryTokens(null as unknown as string)).toEqual([]);
      expect(normalizeQueryTokens(undefined as unknown as string)).toEqual([]);
      expect(normalizeQueryTokens(42 as unknown as string)).toEqual([]);
    });
  });

  describe("filterCoursesByTermAndLevel", () => {
    const cFallUg = makeCourse({ code: "CSC1001", level: "UG", terms: ["FALL"] });
    const cSpringPg = makeCourse({ code: "DDA5001", level: "PG", terms: ["SPRING"] });
    const cBothUg = makeCourse({ code: "MAT2040", level: "UG", terms: ["FALL", "SPRING"] });
    const pool = [cFallUg, cSpringPg, cBothUg];

    it("filters accurately and preserves deterministic input ordering", () => {
      expect(filterCoursesByTermAndLevel(pool, "ALL", "ALL").map((c) => c.code)).toEqual([
        "CSC1001",
        "DDA5001",
        "MAT2040",
      ]);
      expect(filterCoursesByTermAndLevel(pool, "FALL", "UG").map((c) => c.code)).toEqual([
        "CSC1001",
        "MAT2040",
      ]);
      expect(filterCoursesByTermAndLevel(pool, "SPRING", "PG").map((c) => c.code)).toEqual([
        "DDA5001",
      ]);
      expect(filterCoursesByTermAndLevel(pool, "FALL", "PG")).toEqual([]);
    });

    it("guards against invalid filter options, non-array inputs, and malformed courses", () => {
      expect(filterCoursesByTermAndLevel(null as unknown as Course[], "ALL", "ALL")).toEqual([]);
      expect(filterCoursesByTermAndLevel([], "ALL", "ALL")).toEqual([]);
      expect(filterCoursesByTermAndLevel(pool, "SUMMER" as unknown as TermFilter, "ALL")).toEqual(
        [],
      );
      expect(filterCoursesByTermAndLevel(pool, "ALL", "PHD" as unknown as LevelFilter)).toEqual([]);

      const malformed = [
        null as unknown as Course,
        undefined as unknown as Course,
        { code: "BROKEN", level: "UG", terms: null } as unknown as Course,
        cFallUg,
      ];
      expect(filterCoursesByTermAndLevel(malformed, "FALL", "UG").map((c) => c.code)).toEqual([
        "CSC1001",
      ]);
      expect(filterCoursesByTermAndLevel(malformed, "ALL", "ALL")).toHaveLength(2);
    });

    it("never mutates caller inputs", () => {
      const frozen = Object.freeze([
        Object.freeze({ ...cFallUg }),
        Object.freeze({ ...cSpringPg }),
      ]);
      const result = filterCoursesByTermAndLevel(frozen, "ALL", "ALL");
      expect(result).not.toBe(frozen);
      expect(result.map((c) => c.code)).toEqual(["CSC1001", "DDA5001"]);
    });
  });

  describe("matchesCourseQuery and filterCourses", () => {
    const cscCpp = makeCourse({
      code: "CSC3170",
      name: "C++ Programming (Honors) 数据库系统",
      school: "SDS",
      level: "UG",
      terms: ["FALL", "SPRING"],
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "李明 / Li Ming",
          meetings: [makeMeeting()],
        },
        {
          id: "SPRING_L01",
          term: "SPRING",
          type: "LEC",
          label: "LEC 01",
          instructor: "Dr. Alice Chen",
          meetings: [makeMeeting({ day: 3 })],
        },
      ],
    });
    const finCourse = makeCourse({
      code: "FIN3080",
      name: "Investment Analysis [A&B]",
      school: "SME",
      level: "UG",
      terms: ["SPRING"],
      sections: [
        {
          id: "SPRING_L01",
          term: "SPRING",
          type: "LEC",
          label: "LEC 01",
          instructor: "Prof. Wang",
          meetings: [makeMeeting({ day: 2 })],
        },
      ],
    });
    const pgCourse = makeCourse({
      code: "DDA6001",
      name: "机器学习基础",
      school: "SDS",
      level: "PG",
      terms: ["FALL"],
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "张伟",
          meetings: [makeMeeting({ day: 4 })],
        },
      ],
    });

    const catalog = [cscCpp, finCourse, pgCourse];
    const searchIndex = buildCourseSearchIndex(catalog);

    it("matches case-insensitive, multi-token, CJK, and punctuation queries across fields", () => {
      // Multi-token across code, name, and instructor
      expect(filterCourses(catalog, { query: "csc3170 数据库 李明" }).map((c) => c.code)).toEqual([
        "CSC3170",
      ]);

      // Special regex characters must match literally without throwing
      expect(filterCourses(catalog, { query: "c++ (honors)" }).map((c) => c.code)).toEqual([
        "CSC3170",
      ]);
      expect(filterCourses(catalog, { query: "[a&b]" }).map((c) => c.code)).toEqual(["FIN3080"]);
      expect(filterCourses(catalog, { query: ".*+?^${}()|[]\\" })).toEqual([]);

      // CJK query across name and instructor
      expect(filterCourses(catalog, { query: "机器学习 张伟" }).map((c) => c.code)).toEqual([
        "DDA6001",
      ]);
    });

    it("produces identical results with and without precomputed searchIndex, including term-scoped instructors", () => {
      const queries: CourseFilterCriteria[] = [
        { query: "alice", term: "SPRING" },
        { query: "alice", term: "FALL" },
        { query: "李明", term: "FALL" },
        { query: "李明", term: "SPRING" },
        { query: "csc 3170", term: "ALL", level: "UG", school: "SDS" },
      ];

      for (const criteria of queries) {
        const unindexed = filterCourses(catalog, criteria).map((c) => c.code);
        const indexed = filterCourses(catalog, { ...criteria, searchIndex }).map((c) => c.code);
        expect(indexed).toEqual(unindexed);
      }

      // Term-scoped instructor match: Alice teaches CSC3170 in SPRING, not FALL
      expect(filterCourses(catalog, { query: "alice", term: "SPRING" }).map((c) => c.code)).toEqual(
        ["CSC3170"],
      );
      expect(filterCourses(catalog, { query: "alice", term: "FALL" })).toEqual([]);
    });

    it("handles empty/all-match filters, invalid options, malformed courses, and immutability", () => {
      expect(filterCourses(catalog).map((c) => c.code)).toEqual(["CSC3170", "FIN3080", "DDA6001"]);
      expect(
        filterCourses(catalog, {
          query: "   ",
          term: "ALL",
          level: "ALL",
          school: ALL_FILTER,
        }).map((c) => c.code),
      ).toEqual(["CSC3170", "FIN3080", "DDA6001"]);
      expect(filterCourses(catalog, { school: "   " }).map((c) => c.code)).toEqual([
        "CSC3170",
        "FIN3080",
        "DDA6001",
      ]);

      // Invalid filter options return [] without throwing
      expect(filterCourses(catalog, { term: "WINTER" as unknown as TermFilter })).toEqual([]);
      expect(filterCourses(catalog, { level: "DOC" as unknown as LevelFilter })).toEqual([]);
      expect(filterCourses(catalog, { school: 123 as unknown as string })).toEqual([]);
      expect(filterCourses(null as unknown as Course[], { query: "csc" })).toEqual([]);

      // Malformed courses and sections never throw
      const malformedCourse = {
        code: null,
        name: undefined,
        school: "SDS",
        level: "UG",
        terms: ["FALL"],
        sections: [null, { term: "FALL", instructor: null }],
      } as unknown as Course;
      expect(matchesCourseQuery(null as unknown as Course, ["csc"])).toBe(false);
      expect(matchesCourseQuery(malformedCourse, ["csc"])).toBe(false);
      expect(matchesCourseQuery(malformedCourse, [])).toBe(true);
      expect(matchesCourseQuery(cscCpp, [null as unknown as string, "", "csc3170"])).toBe(true);

      // Immutability check with frozen inputs and frozen criteria
      const frozenCourses = Object.freeze(catalog.map((c) => Object.freeze({ ...c })));
      const frozenCriteria = Object.freeze<CourseFilterCriteria>({
        query: "  CSC3170 ",
        term: "FALL",
        level: "UG",
        school: "SDS",
      });
      const filtered = filterCourses(frozenCourses, frozenCriteria);
      expect(filtered.map((c) => c.code)).toEqual(["CSC3170"]);
      expect(frozenCriteria.query).toBe("  CSC3170 ");
    });
  });
});

describe("time.ts", () => {
  it("exports expected calendar constants", () => {
    expect(DAY_LABELS).toEqual(["周一", "周二", "周三", "周四", "周五", "周六"]);
    expect(DAYS).toEqual([1, 2, 3, 4, 5, 6]);
    expect(WEEKDAYS).toEqual([1, 2, 3, 4, 5]);
    expect(DAY_START).toBe(510);
    expect(DAY_END).toBe(1290);
    expect(MINUTES_PER_DAY).toBe(1440);
  });

  describe("dayLabel", () => {
    it("maps valid day indices 1..6 and falls back safely for invalid numbers", () => {
      expect(dayLabel(1)).toBe("周一");
      expect(dayLabel(6)).toBe("周六");
      expect(dayLabel(0)).toBe("周?");
      expect(dayLabel(-0)).toBe("周?");
      expect(dayLabel(-1)).toBe("周?");
      expect(dayLabel(7)).toBe("周?");
      expect(dayLabel(1.5)).toBe("周?");
      expect(dayLabel(Number.NaN)).toBe("周?");
      expect(dayLabel(Number.POSITIVE_INFINITY)).toBe("周?");
      expect(dayLabel(Number.NEGATIVE_INFINITY)).toBe("周?");
    });
  });

  describe("clampMinutes", () => {
    it("clamps boundaries, floors decimals, and normalizes -0, NaN, and Infinity", () => {
      expect(clampMinutes(0)).toBe(0);
      expect(Object.is(clampMinutes(-0), 0)).toBe(true);
      expect(clampMinutes(510.9)).toBe(510);
      expect(clampMinutes(1439)).toBe(1439);
      expect(clampMinutes(1440)).toBe(1440);
      expect(clampMinutes(-30)).toBe(0);
      expect(clampMinutes(2000)).toBe(1440);
      expect(clampMinutes(Number.NaN)).toBe(0);
      expect(clampMinutes(Number.NEGATIVE_INFINITY)).toBe(0);
      expect(clampMinutes(Number.POSITIVE_INFINITY)).toBe(1440);
    });

    it("handles custom, reversed, and non-finite bounds safely", () => {
      expect(clampMinutes(400, DAY_START, DAY_END)).toBe(DAY_START);
      expect(clampMinutes(1400, DAY_START, DAY_END)).toBe(DAY_END);
      expect(clampMinutes(600, DAY_END, DAY_START)).toBe(600);
      expect(clampMinutes(400, DAY_END, DAY_START)).toBe(DAY_START);
      expect(clampMinutes(Number.NaN, -0, 100)).toBe(0);
      expect(Object.is(clampMinutes(Number.NaN, -0, 100), 0)).toBe(true);
      expect(clampMinutes(500, Number.NaN, Number.POSITIVE_INFINITY)).toBe(500);
    });
  });

  describe("formatTime, toInputTime, and formatRange", () => {
    it("formats boundary times including 00:00, 23:59, and 24:00", () => {
      expect(formatTime(0)).toBe("0:00");
      expect(formatTime(-0)).toBe("0:00");
      expect(formatTime(510)).toBe("8:30");
      expect(formatTime(1439)).toBe("23:59");
      expect(formatTime(1440)).toBe("24:00");

      expect(toInputTime(0)).toBe("00:00");
      expect(toInputTime(-0)).toBe("00:00");
      expect(toInputTime(510)).toBe("08:30");
      expect(toInputTime(1439)).toBe("23:59");
      expect(toInputTime(1440)).toBe("24:00");
    });

    it("never emits NaN, Infinity, or negative components for out-of-range or malformed numbers", () => {
      expect(formatTime(Number.NaN)).toBe("0:00");
      expect(formatTime(Number.NEGATIVE_INFINITY)).toBe("0:00");
      expect(formatTime(Number.POSITIVE_INFINITY)).toBe("24:00");
      expect(formatTime(-45)).toBe("0:00");
      expect(formatTime(1500)).toBe("24:00");
      expect(formatTime(510.75)).toBe("8:30");

      expect(toInputTime(Number.NaN)).toBe("00:00");
      expect(toInputTime(Number.NEGATIVE_INFINITY)).toBe("00:00");
      expect(toInputTime(Number.POSITIVE_INFINITY)).toBe("24:00");
      expect(toInputTime(-1)).toBe("00:00");
      expect(toInputTime(9999)).toBe("24:00");

      expect(formatRange(0, 1440)).toBe("0:00–24:00");
      expect(formatRange(700, 600)).toBe("11:40–10:00");
      expect(formatRange(Number.NaN, Number.POSITIVE_INFINITY)).toBe("0:00–24:00");
    });
  });

  describe("fromInputTime and parseCatalogTime", () => {
    it("parses valid HH:MM and H:MM strings and rejects 24:00 and invalid formats", () => {
      expect(fromInputTime("00:00")).toBe(0);
      expect(fromInputTime("0:00")).toBe(0);
      expect(fromInputTime("8:30")).toBe(510);
      expect(fromInputTime("08:30")).toBe(510);
      expect(fromInputTime(" 08:30 ")).toBe(510);
      expect(fromInputTime("23:59")).toBe(1439);

      expect(fromInputTime("24:00")).toBeNull();
      expect(fromInputTime("24:01")).toBeNull();
      expect(fromInputTime("25:00")).toBeNull();
      expect(fromInputTime("12:60")).toBeNull();
      expect(fromInputTime("-1:00")).toBeNull();
      expect(fromInputTime("8:5")).toBeNull();
      expect(fromInputTime("08:30:00")).toBeNull();
      expect(fromInputTime("")).toBeNull();
      expect(fromInputTime("   ")).toBeNull();
      expect(fromInputTime("abc")).toBeNull();
      expect(fromInputTime(null as unknown as string)).toBeNull();
      expect(fromInputTime(undefined as unknown as string)).toBeNull();
    });

    it("parses semicolon-concatenated catalog times and guards against malformed inputs", () => {
      expect(parseCatalogTime("00:00")).toBe(0);
      expect(parseCatalogTime("23:59")).toBe(1439);
      expect(parseCatalogTime("8:30;19")).toBe(510);
      expect(parseCatalogTime("bad; 10:30 ;12:00")).toBe(630);
      expect(parseCatalogTime("24:00;25:00")).toBeNull();
      expect(parseCatalogTime(";;;")).toBeNull();
      expect(parseCatalogTime("")).toBeNull();
      expect(parseCatalogTime(null as unknown as string)).toBeNull();
      expect(parseCatalogTime(undefined as unknown as string)).toBeNull();
    });
  });

  describe("isUsableMeeting, intervalDuration, and intervalsOverlap", () => {
    it("validates meeting usability strictly against finite [0, 1440] non-reversed intervals", () => {
      expect(isUsableMeeting(makeMeeting({ start: 0, end: 1440 }))).toBe(true);
      expect(isUsableMeeting(makeMeeting({ start: -0, end: 60 }))).toBe(true);
      expect(isUsableMeeting(makeMeeting({ start: 510, end: 510 }))).toBe(false);
      expect(isUsableMeeting(makeMeeting({ start: 600, end: 510 }))).toBe(false);
      expect(isUsableMeeting(makeMeeting({ start: -1, end: 60 }))).toBe(false);
      expect(isUsableMeeting(makeMeeting({ start: 60, end: 1441 }))).toBe(false);
      expect(isUsableMeeting(makeMeeting({ start: Number.NaN, end: 600 }))).toBe(false);
      expect(isUsableMeeting(makeMeeting({ start: 510, end: Number.POSITIVE_INFINITY }))).toBe(
        false,
      );
      expect(
        isUsableMeeting(
          makeMeeting({ start: Number.NEGATIVE_INFINITY, end: Number.POSITIVE_INFINITY }),
        ),
      ).toBe(false);
      expect(isUsableMeeting(null as unknown as Meeting)).toBe(false);
      expect(isUsableMeeting(undefined as unknown as Meeting)).toBe(false);
    });

    it("computes boundary durations and handles reversed/non-finite intervals safely", () => {
      expect(intervalDuration(0, 1440)).toBe(1440);
      expect(intervalDuration(510, 590)).toBe(80);
      expect(intervalDuration(510, 510)).toBe(0);
      expect(intervalDuration(600, 510)).toBe(0);
      expect(Object.is(intervalDuration(-0, -0), 0)).toBe(true);
      expect(intervalDuration(Number.NaN, 600)).toBe(0);
      expect(intervalDuration(510, Number.POSITIVE_INFINITY)).toBe(0);
      expect(intervalDuration(Number.NEGATIVE_INFINITY, 600)).toBe(0);
    });

    it("detects half-open overlaps while rejecting touching, reversed, zero-length, and non-finite intervals", () => {
      expect(intervalsOverlap(510, 590, 580, 660)).toBe(true);
      expect(intervalsOverlap(510, 660, 540, 600)).toBe(true);
      expect(intervalsOverlap(510, 590, 510, 590)).toBe(true);
      // Touching endpoints do not overlap
      expect(intervalsOverlap(510, 590, 590, 670)).toBe(false);
      expect(intervalsOverlap(590, 670, 510, 590)).toBe(false);
      // Zero-length and reversed intervals never overlap
      expect(intervalsOverlap(550, 550, 510, 590)).toBe(false);
      expect(intervalsOverlap(600, 500, 510, 590)).toBe(false);
      expect(intervalsOverlap(510, 590, 600, 500)).toBe(false);
      // Non-finite inputs never overlap
      expect(intervalsOverlap(Number.NaN, 590, 510, 590)).toBe(false);
      expect(intervalsOverlap(510, Number.POSITIVE_INFINITY, 550, 600)).toBe(false);
      expect(intervalsOverlap(Number.NEGATIVE_INFINITY, 590, 550, 600)).toBe(false);
    });
  });

  describe("summarizeMeetings", () => {
    it("groups same-time meetings deterministically, skips malformed entries, and never mutates input", () => {
      expect(summarizeMeetings([])).toBe("未设置时间");
      expect(summarizeMeetings(null as unknown as Meeting[])).toBe("未设置时间");
      expect(
        summarizeMeetings([
          null as unknown as Meeting,
          makeMeeting({ start: Number.NaN, end: 590 }),
          makeMeeting({ start: 510, end: Number.POSITIVE_INFINITY }),
        ]),
      ).toBe("未设置时间");

      const meetings = Object.freeze([
        Object.freeze(makeMeeting({ day: 3, start: 510, end: 590 })),
        Object.freeze(makeMeeting({ day: 1, start: 510, end: 590 })),
        Object.freeze(makeMeeting({ day: 5, start: 840, end: 920 })),
      ]);
      expect(summarizeMeetings(meetings)).toBe("周一/周三 8:30–9:50，周五 14:00–15:20");
      expect(meetings[0]?.day).toBe(3);

      // Non-finite day falls back deterministically to "周?" after valid days
      expect(
        summarizeMeetings([
          makeMeeting({ day: Number.NaN, start: 510, end: 590 }),
          makeMeeting({ day: 2, start: 510, end: 590 }),
        ]),
      ).toBe("周二/周? 8:30–9:50");
    });
  });
});
