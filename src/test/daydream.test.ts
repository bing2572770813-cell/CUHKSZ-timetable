import { describe, expect, it } from "vitest";

import { buildCourseIndex } from "@/lib/schedule/catalog";
import { COURSES } from "@/lib/schedule/courses";
import {
  analyzeSemesterPersona,
  buildRpgWeek,
  computeFreeIntervals,
  findFriendSerendipity,
  findSerendipityWindows,
  generateTimeTravelPostcard,
  intersectIntervals,
  mergeIntervals,
  parseFriendScheduleInput,
} from "@/lib/schedule/daydream";
import { addCourse, EMPTY_STATE } from "@/lib/schedule/state";
import type { Block, Course } from "@/lib/schedule/types";
import { encodeState } from "@/lib/schedule/url-state";

const courseByCode = buildCourseIndex(COURSES);

function makeBlock(
  overrides: Partial<Block> & Pick<Block, "code" | "day" | "start" | "end">,
): Block {
  return {
    key: `${overrides.code}:${overrides.day}:${overrides.start}`,
    sectionId: "FALL_L01",
    term: "FALL",
    label: "LEC 01",
    location: "Teaching B 201",
    instructor: "Prof. Lin",
    bg: "#2f6f5e",
    fg: "#ffffff",
    ...overrides,
  };
}

function makeCourse(code: string, school: string, credits = 3): Course {
  return {
    code,
    name: `${code} 测试课程`,
    credits,
    language: "English",
    quota: 60,
    school,
    level: "UG",
    terms: ["FALL"],
    prerequisites: [],
    exclusions: [],
    note: "",
    sections: [],
  };
}

describe("interval helpers", () => {
  it("merges overlapping and adjacent intervals into sorted disjoint intervals", () => {
    const merged = mergeIntervals([
      { start: 600, end: 700 },
      { start: 540, end: 610 },
      { start: 700, end: 760 },
      { start: 900, end: 960 },
    ]);
    expect(merged).toEqual([
      { start: 540, end: 760 },
      { start: 900, end: 960 },
    ]);
  });

  it("computes free intervals and intersects two schedules cleanly", () => {
    const myFree = computeFreeIntervals([{ start: 600, end: 720 }], 540, 900);
    const friendFree = computeFreeIntervals([{ start: 660, end: 780 }], 540, 900);
    expect(myFree).toEqual([
      { start: 540, end: 600 },
      { start: 720, end: 900 },
    ]);
    expect(intersectIntervals(myFree, friendFree)).toEqual([
      { start: 540, end: 600 },
      { start: 780, end: 900 },
    ]);
  });
});

describe("analyzeSemesterPersona", () => {
  it("returns the blank-universe persona when no blocks exist", () => {
    const persona = analyzeSemesterPersona([], courseByCode, 0, 0);
    expect(persona.id).toBe("blank-universe");
    expect(persona.stats.courseCount).toBe(0);
    expect(persona.stats.freeDays).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("detects quantum-scholar archetype when conflicts exist", () => {
    const blocks = [
      makeBlock({ code: "CSC1001", day: 1, start: 540, end: 630 }),
      makeBlock({ code: "MAT1001", day: 1, start: 570, end: 660 }),
    ];
    const persona = analyzeSemesterPersona(blocks, courseByCode, 6, 1);
    expect(persona.id).toBe("quantum-scholar");
    expect(persona.badge).toBe("时空裂隙");
  });

  it("detects dawn-knight archetype when there are 3+ early morning days", () => {
    const blocks = [
      makeBlock({ code: "CSC1001", day: 1, start: 510, end: 600 }),
      makeBlock({ code: "CSC1001", day: 2, start: 510, end: 600 }),
      makeBlock({ code: "CSC1001", day: 3, start: 510, end: 600 }),
    ];
    const persona = analyzeSemesterPersona(blocks, courseByCode, 9, 0);
    expect(persona.id).toBe("dawn-knight");
    expect(persona.stats.earlyMorningCount).toBe(3);
  });

  it("detects cross-school alchemist when spanning 3+ schools", () => {
    const customMap = new Map<string, Course>([
      ["A1", makeCourse("A1", "SDS")],
      ["B1", makeCourse("B1", "SME")],
      ["C1", makeCourse("C1", "HSS")],
    ]);
    const blocks = [
      makeBlock({ code: "A1", day: 1, start: 600, end: 690 }),
      makeBlock({ code: "B1", day: 2, start: 600, end: 690 }),
      makeBlock({ code: "C1", day: 3, start: 600, end: 690 }),
    ];
    const persona = analyzeSemesterPersona(blocks, customMap, 9, 0);
    expect(persona.id).toBe("alchemist");
    expect(persona.stats.schools).toEqual(["SDS", "SME", "HSS"]);
  });
});

describe("buildRpgWeek", () => {
  it("calculates stamina drain for early mornings and marathons, and creates quests per course", () => {
    const blocks = [
      makeBlock({ code: "STA2001", day: 1, start: 510, end: 630, label: "LEC 01" }),
      makeBlock({ code: "MAT2040", day: 1, start: 640, end: 760, label: "TUT 02" }),
    ];
    const rpg = buildRpgWeek(blocks, courseByCode, 0);
    const monday = rpg.daily.find((d) => d.day === 1)!;
    const tuesday = rpg.daily.find((d) => d.day === 2)!;

    expect(monday.stamina).toBeLessThan(tuesday.stamina);
    expect(monday.modifiers.some((m) => m.includes("早八"))).toBe(true);
    expect(monday.modifiers.some((m) => m.includes("连堂"))).toBe(true);
    expect(tuesday.stamina).toBe(100);
    expect(rpg.quests).toHaveLength(2);
    expect(rpg.quests[0]!.questType).toBe("主线副本");
    expect(rpg.quests[1]!.questType).toBe("小队试炼");
    expect(rpg.totalXp).toBeGreaterThan(0);
  });
});

describe("serendipity windows & friend matcher", () => {
  it("finds gaps between classes and full free days without producing negative gaps on overlaps", () => {
    const blocks = [
      makeBlock({ code: "STA2001", day: 1, start: 540, end: 630 }),
      makeBlock({ code: "MAT2040", day: 1, start: 600, end: 690 }), // overlaps STA2001
      makeBlock({ code: "DDA3020", day: 1, start: 780, end: 870 }), // 90 min gap after 690
    ];
    const windows = findSerendipityWindows(blocks);
    const mondayGap = windows.find((w) => w.day === 1 && !w.isFullDay && w.start === 690);
    expect(mondayGap).toBeDefined();
    expect(mondayGap!.end).toBe(780);
    expect(mondayGap!.durationMinutes).toBe(90);
    // Tuesday should be a full free day
    expect(windows.some((w) => w.day === 2 && w.isFullDay)).toBe(true);
  });

  it("computes overlapping free windows between two schedules", () => {
    const myBlocks = [makeBlock({ code: "STA2001", day: 1, start: 540, end: 720 })];
    const friendBlocks = [makeBlock({ code: "MAT2040", day: 1, start: 660, end: 840 })];
    const shared = findFriendSerendipity(myBlocks, friendBlocks);
    const mondayShared = shared.filter((w) => w.day === 1);
    expect(mondayShared).toHaveLength(1);
    expect(mondayShared[0]!.start).toBe(840);
    expect(mondayShared[0]!.end).toBe(1260);
  });

  it("parses valid share links and returns null for invalid input", () => {
    const sta = courseByCode.get("STA2001")!;
    const encoded = encodeState(addCourse(EMPTY_STATE, sta));
    const url = `https://cuhksz-timetable.vercel.app/?s=${encodeURIComponent(encoded.s ?? "")}`;
    const parsed = parseFriendScheduleInput(url, courseByCode);
    expect(parsed).not.toBeNull();
    expect(parsed!.selections[0]!.code).toBe("STA2001");

    expect(parseFriendScheduleInput("not-a-valid-link", courseByCode)).toBeNull();
    expect(parseFriendScheduleInput("", courseByCode)).toBeNull();
  });
});

describe("generateTimeTravelPostcard", () => {
  it("generates a postcard weaving in schedule name, archetype, and stats", () => {
    const blocks = [makeBlock({ code: "STA2001", day: 1, start: 600, end: 690 })];
    const persona = analyzeSemesterPersona(blocks, courseByCode, 3, 0);
    const rpg = buildRpgWeek(blocks, courseByCode, 0);
    const windows = findSerendipityWindows(blocks);
    const postcard = generateTimeTravelPostcard(persona, rpg, windows, "秋季冲刺版", "秋季");
    expect(postcard).toContain("秋季冲刺版");
    expect(postcard).toContain("秋季学期");
    expect(postcard).toContain(persona.title);
    expect(postcard).toContain("3 学分");
  });
});
