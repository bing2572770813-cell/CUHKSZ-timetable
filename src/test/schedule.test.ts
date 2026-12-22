import { describe, expect, it } from "vitest";

import { findConflicts, findExclusions, layoutBlocks, overlaps } from "@/lib/schedule/conflicts";
import { COURSES } from "@/lib/schedule/courses";
import { PRESETS } from "@/lib/schedule/palette";
import { clearDraft, DRAFT_STORAGE_KEY, loadDraft, saveDraft } from "@/lib/schedule/draft-storage";
import {
  addCourse,
  blocksForTerm,
  defaultPicks,
  EMPTY_STATE,
  fittingPicks,
  hasUsableTime,
  resolveBlocks,
  sectionsForTerm,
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
import {
  decodeState,
  encodeState,
  hasPlanSearch,
  normalizePlanSearch,
  planSearchEquals,
} from "@/lib/schedule/url-state";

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

describe("URL search normalization and draft storage", () => {
  it("normalizes and compares PlanSearch values", () => {
    expect(normalizePlanSearch({ s: "", o: "" })).toEqual({});
    expect(hasPlanSearch({})).toBe(false);
    expect(hasPlanSearch({ s: "" })).toBe(false);
    expect(hasPlanSearch({ s: "ALPHA1000-FALL_L01-000000-ffffff" })).toBe(true);
    expect(planSearchEquals({ s: "A", o: "" }, { s: "A" })).toBe(true);
    expect(planSearchEquals({ s: "A" }, { s: "B" })).toBe(false);
  });

  it("persists and restores a draft with picks, colors, and overrides", () => {
    const store = new Map<string, string>();
    const storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
      removeItem: (key) => void store.delete(key),
    };

    let state: PlanState = addCourse(addCourse(EMPTY_STATE, ALPHA), BETA);
    state = setPick(state, "ALPHA1000", "LEC", "FALL_L03");
    state = setColors(state, "BETA2000", { bg: "#123abc", fg: "#fefefe" });
    state = setMeetings(state, "ALPHA1000", "FALL_L01", [
      { day: 5, start: 600, end: 680, location: "新教室 A" },
    ]);

    saveDraft(state, storage);
    expect(store.has(DRAFT_STORAGE_KEY)).toBe(true);
    expect(loadDraft(FIXTURES, storage)).toEqual(state);

    saveDraft(EMPTY_STATE, storage);
    expect(store.has(DRAFT_STORAGE_KEY)).toBe(false);
    expect(loadDraft(FIXTURES, storage)).toBeNull();
  });

  it("validates restored drafts through decodeState and degrades safely on storage errors", () => {
    const store = new Map<string, string>();
    const storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
      removeItem: (key) => void store.delete(key),
    };

    store.set(
      DRAFT_STORAGE_KEY,
      JSON.stringify({ s: "REMOVED9999-FALL_L01-000000-ffffff~ALPHA1000-NOPE-zzz-ffffff" }),
    );
    const restored = loadDraft(FIXTURES, storage);
    expect(restored?.selections.map((s) => s.code)).toEqual(["ALPHA1000"]);
    expect(restored?.selections[0]?.picks).toEqual({ LEC: "FALL_L01", TUT: "FALL_T01" });

    store.set(DRAFT_STORAGE_KEY, "{not valid json");
    expect(loadDraft(FIXTURES, storage)).toBeNull();

    const throwingStorage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(() => saveDraft(addCourse(EMPTY_STATE, ALPHA), throwingStorage)).not.toThrow();
    expect(loadDraft(FIXTURES, throwingStorage)).toBeNull();
    expect(() => clearDraft(throwingStorage)).not.toThrow();
  });
});

describe("term-scoped section selection", () => {
  const mixedCourse: Course = {
    ...ALPHA,
    code: "MIXED1000",
    terms: ["FALL", "SPRING"],
    sections: [
      {
        id: "FALL_L01",
        term: "FALL",
        type: "LEC",
        label: "LEC 01",
        instructor: "TBA",
        meetings: [{ day: 1, start: 540, end: 620, location: "A" }],
      },
      {
        id: "SPRING_L01",
        term: "SPRING",
        type: "LEC",
        label: "LEC 01",
        instructor: "TBA",
        meetings: [{ day: 3, start: 630, end: 710, location: "B" }],
      },
    ],
  };

  it("restricts fittingPicks to the active term instead of falling back to another term", () => {
    const occupied = [{ day: 1, start: 540, end: 620, location: "A" }];
    expect(fittingPicks(EMPTY_STATE, mixedCourse, occupied, "ALL")).toEqual({ LEC: "SPRING_L01" });
    expect(fittingPicks(EMPTY_STATE, mixedCourse, occupied, "FALL")).toBeNull();
    expect(fittingPicks(EMPTY_STATE, mixedCourse, occupied, "SPRING")).toEqual({
      LEC: "SPRING_L01",
    });
  });

  it("scopes hasUsableTime, sectionsForTerm, and defaultPicks to the active term", () => {
    const fallNoTime: Course = {
      ...mixedCourse,
      sections: [{ ...mixedCourse.sections[0]!, meetings: [] }, mixedCourse.sections[1]!],
    };
    expect(sectionsForTerm(mixedCourse.sections, "FALL").map((s) => s.id)).toEqual(["FALL_L01"]);
    expect(hasUsableTime(fallNoTime, "ALL")).toBe(true);
    expect(hasUsableTime(fallNoTime, "FALL")).toBe(false);
    expect(hasUsableTime(fallNoTime, "SPRING")).toBe(true);
    expect(defaultPicks(mixedCourse, "SPRING")).toEqual({ LEC: "SPRING_L01" });
  });
});
