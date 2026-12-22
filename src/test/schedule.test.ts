import { describe, expect, it } from "vitest";

import { findConflicts, findExclusions, layoutBlocks, overlaps } from "@/lib/schedule/conflicts";
import { COURSES, EXAMPLE_CODES } from "@/lib/schedule/courses";
import { drawTimetableCanvas, generateIcs } from "@/lib/schedule/export";
import { PRESETS } from "@/lib/schedule/palette";
import {
  addCourse,
  blocksForTerm,
  defaultPicks,
  EMPTY_STATE,
  fittingPicks,
  resolveBlocks,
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
