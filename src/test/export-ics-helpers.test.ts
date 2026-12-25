import { afterEach, describe, expect, it, vi } from "vitest";

import {
  downloadCanvasPng,
  drawRoundedRect,
  sanitizeFilenameStem,
  triggerBlobDownload,
  truncateText,
} from "@/lib/schedule/exportHelpers";
import {
  DEFAULT_ICS_TIMEZONE,
  buildDeterministicUid,
  clampIcsWeeks,
  escapeIcsText,
  foldIcsLine,
  formatDateInputValue,
  generateScheduleIcs,
  getDefaultSemesterMonday,
  normalizeToMonday,
  parseDateInputValue,
} from "@/lib/schedule/exportIcs";
import type { Block, Course } from "@/lib/schedule/types";

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

function utf8ByteLength(value: string): number {
  return UTF8_ENCODER.encode(value).length;
}

function assertValidFoldedIcs(ics: string): void {
  expect(ics.endsWith("\r\n")).toBe(true);
  // Zero bare CR or bare LF outside CRLF line terminators.
  const withoutCrlf = ics.replace(/\r\n/g, "");
  expect(withoutCrlf).not.toContain("\r");
  expect(withoutCrlf).not.toContain("\n");

  const physicalLines = ics.split("\r\n").filter((line) => line.length > 0);
  for (const line of physicalLines) {
    const bytes = UTF8_ENCODER.encode(line);
    expect(bytes.length, `Line exceeds 75 UTF-8 octets: ${line}`).toBeLessThanOrEqual(75);
    expect(() => UTF8_DECODER.decode(bytes)).not.toThrow();
    expect(line).not.toContain("\uFFFD");
  }
}

function makeBlock(overrides: Partial<Block> = {}): Block {
  return {
    key: "CSC3001:FALL_L01:0",
    code: "CSC3001",
    sectionId: "FALL_L01",
    term: "FALL",
    label: "LEC 01",
    day: 1,
    start: 9 * 60,
    end: 10 * 60 + 20,
    location: "道远楼 101",
    instructor: "Prof. Zhang",
    bg: "#2f6f5e",
    fg: "#ffffff",
    ...overrides,
  };
}

function makeCourse(overrides: Partial<Course> = {}): Course {
  return {
    code: "CSC3001",
    name: "离散数学",
    credits: 3,
    language: "EN",
    quota: 100,
    school: "SDS",
    level: "UG",
    terms: ["FALL"],
    prerequisites: [],
    exclusions: [],
    note: "Bring student ID to midterm exams",
    sections: [
      {
        id: "FALL_L01",
        term: "FALL",
        type: "LEC",
        label: "LEC 01",
        instructor: "Prof. Zhang",
        meetings: [{ day: 1, start: 9 * 60, end: 10 * 60 + 20, location: "道远楼 101" }],
      },
    ],
    ...overrides,
  };
}

describe("RFC 5545 UTF-8 75-octet folding (exportIcs.ts)", () => {
  it("never splits multi-byte Chinese characters or 4-byte emoji across fold boundaries", () => {
    const cjkLine = `SUMMARY:${"人工智能与机器学习导论课程实验专题研讨会".repeat(4)}`;
    const foldedCjk = foldIcsLine(cjkLine);
    const segments = foldedCjk.split("\r\n");
    expect(segments.length).toBeGreaterThan(2);
    for (const seg of segments) {
      expect(utf8ByteLength(seg)).toBeLessThanOrEqual(75);
      expect(seg).not.toContain("\uFFFD");
    }
    expect(foldedCjk.replace(/\r\n /g, "")).toBe(cjkLine);

    // 4-byte supplementary emoji (surrogate pairs in UTF-16)
    const emojiLine = `SUMMARY:${"📅🎓".repeat(25)}`;
    const foldedEmoji = foldIcsLine(emojiLine);
    for (const seg of foldedEmoji.split("\r\n")) {
      expect(utf8ByteLength(seg)).toBeLessThanOrEqual(75);
      expect(() => UTF8_DECODER.decode(UTF8_ENCODER.encode(seg))).not.toThrow();
    }
    expect(foldedEmoji.replace(/\r\n /g, "")).toBe(emojiLine);
  });

  it("handles exact 75-byte boundary without unnecessary folding and folds at 76 bytes", () => {
    const exact75 = "A".repeat(75);
    expect(foldIcsLine(exact75)).toBe(exact75);

    const exact25Cjk = "中".repeat(25); // 25 * 3 = 75 bytes
    expect(foldIcsLine(exact25Cjk)).toBe(exact25Cjk);

    const over75 = "A".repeat(76);
    expect(foldIcsLine(over75)).toBe(`${"A".repeat(75)}\r\n A`);

    const over25Cjk = "中".repeat(26); // 78 bytes -> 25 chars (75B) + space (1B) + 1 char (3B)
    expect(foldIcsLine(over25Cjk)).toBe(`${"中".repeat(25)}\r\n 中`);
  });

  it("folds full generated ICS with long Chinese titles, locations, and notes to <= 75 UTF-8 bytes", () => {
    const longCourse = makeCourse({
      code: "HSS3102",
      name: "当代中国社会变迁、田野调查方法与跨学科专题研讨课程（高阶双语班）",
      note: "第8周与第14周需前往教学楼多媒体研讨室进行小组汇报，请提前准备演示文稿与参考资料。",
    });
    const longBlock = makeBlock({
      code: "HSS3102",
      sectionId: "FALL_L01",
      location: "香港中文大学（深圳）教学楼A栋305多媒体阶梯教室（北翼东侧入口）",
      instructor: "陈教授 / Prof. Wei-Ming Chen, Dr. Li",
    });

    const ics = generateScheduleIcs([longBlock], [longCourse], {
      calendarName: "2026年秋季学期香港中文大学（深圳）正式选课试排主方案表",
      semesterStart: "2026-09-07",
      dtStamp: new Date(Date.UTC(2026, 8, 1, 8, 0, 0)),
    });

    assertValidFoldedIcs(ics);

    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain(
      "SUMMARY:HSS3102 当代中国社会变迁、田野调查方法与跨学科专题研讨课程（高阶双语班） (LEC 01)\r\n",
    );
    expect(unfolded).toContain(
      "LOCATION:香港中文大学（深圳）教学楼A栋305多媒体阶梯教室（北翼东侧入口）\r\n",
    );
    expect(unfolded).toContain("Note: 第8周与第14周需前往教学楼多媒体研讨室进行小组汇报");
  });
});

describe("RFC 5545 escaping & property injection prevention (exportIcs.ts)", () => {
  it("escapes backslashes, semicolons, commas, CRLF, bare CR, and LF while stripping illegal controls", () => {
    const raw = "A\\B;C,D\r\nE\rF\nG\u0000\u0007\u000b\u001f\u007fH\tI";
    expect(escapeIcsText(raw)).toBe("A\\\\B\\;C\\,D\\nE\\nF\\nGH\tI");
    expect(escapeIcsText("")).toBe("");
    expect(escapeIcsText(null as unknown as string)).toBe("");
  });

  it("strips raw CR/LF passed directly to foldIcsLine to prevent property injection", () => {
    const folded = foldIcsLine("SUMMARY:Legit\r\nATTACH:https://evil.example\nX-BAD:1");
    expect(folded).not.toContain("\r\nATTACH:");
    expect(folded).not.toContain("\nX-BAD:");
  });

  it("prevents ICS property injection via calendarName, location, instructor, note, and timezone", () => {
    const injectedCourse = makeCourse({
      name: "Algorithms\r\nBEGIN:VALARM\rACTION:DISPLAY",
      note: "Note line 1\r\nTRIGGER:-PT1M\rEND:VALARM",
    });
    const injectedBlock = makeBlock({
      location: "TB 101\r\nURL:https://evil.example\nX-INJECT:true",
      instructor: "Prof. Evil\rATTENDEE:mailto:victim@example.com",
    });

    const ics = generateScheduleIcs([injectedBlock], [injectedCourse], {
      calendarName: "Plan\r\nMETHOD:CANCEL\rX-HACK:1",
      timezone: "Asia/Shanghai\u0000\r\nX-TZ-INJECT:1;PARAM=2,3",
      semesterStart: "2026-09-07",
      dtStamp: new Date(Date.UTC(2026, 8, 1, 0, 0, 0)),
    });

    assertValidFoldedIcs(ics);

    const unfoldedLines = ics
      .replace(/\r\n /g, "")
      .split("\r\n")
      .filter((line) => line.length > 0);
    const propertyNames = unfoldedLines.map((line) => line.split(/[;:]/, 1)[0]);

    expect(propertyNames).not.toContain("VALARM");
    expect(propertyNames).not.toContain("ACTION");
    expect(propertyNames).not.toContain("TRIGGER");
    expect(propertyNames).not.toContain("URL");
    expect(propertyNames).not.toContain("X-INJECT");
    expect(propertyNames).not.toContain("ATTENDEE");
    expect(propertyNames).not.toContain("X-HACK");
    expect(propertyNames).not.toContain("X-TZ-INJECT");
    expect(unfoldedLines.filter((l) => l.startsWith("METHOD:"))).toEqual(["METHOD:PUBLISH"]);
  });
});

describe("ICS edge cases, malformed inputs, enrichment, and deterministic UIDs", () => {
  it("handles empty schedules, out-of-range days/periods, and malformed inputs without throwing", () => {
    const invalidBlocks = [
      null,
      undefined,
      makeBlock({ day: 0 }),
      makeBlock({ day: 7 }),
      makeBlock({ day: 2.5 }),
      makeBlock({ day: Number.NaN }),
      makeBlock({ start: -10, end: 60 }),
      makeBlock({ start: 600, end: 600 }),
      makeBlock({ start: 700, end: 600 }),
      makeBlock({ start: 1440, end: 1500 }),
      makeBlock({ start: 1380, end: 1441 }),
      makeBlock({ start: Number.NaN, end: 700 }),
      makeBlock({ code: "   ", label: "   " }),
    ] as unknown as Block[];

    const ics = generateScheduleIcs(invalidBlocks, [null as unknown as Course], {
      semesterStart: new Date("invalid"),
      dtStamp: new Date("invalid"),
      weeks: Number.NaN,
      timezone: "   ",
    });

    assertValidFoldedIcs(ics);
    expect(ics).toContain(`X-WR-TIMEZONE:${DEFAULT_ICS_TIMEZONE}\r\n`);
    expect(ics).toContain("BEGIN:VTIMEZONE\r\n");
    expect(ics.match(/BEGIN:VEVENT/g)).toBeNull();

    // Null/undefined collections at runtime do not throw.
    expect(() =>
      generateScheduleIcs(
        null as unknown as Block[],
        undefined as unknown as Course[],
        undefined as unknown as Record<string, never>,
      ),
    ).not.toThrow();
  });

  it("handles missing optional fields cleanly and enriches descriptions & TRANSP", () => {
    const sparseCourse = makeCourse({
      code: "MAT2040",
      name: "Linear Algebra",
      school: "",
      note: "Weekly quizzes on Friday",
      sections: [],
    });
    const sparseBlock: Block = {
      key: "MAT2040:CUSTOM_1:0",
      code: "MAT2040",
      sectionId: "CUSTOM_1",
      label: "",
      instructor: "",
      location: "",
      day: 3,
      start: 10 * 60,
      end: 11 * 60 + 20,
      bg: "#2f6f5e",
      fg: "#ffffff",
    };
    const freePersonalBlock = makeBlock({
      key: "personal:pb-1:4",
      kind: "personal",
      personalBlockId: "pb-1",
      code: "",
      label: "个人时间",
      day: 4,
      start: 18 * 60,
      end: 19 * 60,
      location: "学生活动中心",
      blocksConflict: false,
    });

    const ics = generateScheduleIcs(
      [sparseBlock, freePersonalBlock],
      new Map([["MAT2040", sparseCourse]]),
      {
        semesterStart: "2026-09-07",
        dtStamp: new Date(Date.UTC(2026, 8, 1, 0, 0, 0)),
      },
    );

    assertValidFoldedIcs(ics);
    const unfolded = ics.replace(/\r\n /g, "");

    // Course with blank label/school omits empty parentheses and includes note.
    expect(unfolded).toContain("SUMMARY:MAT2040 Linear Algebra\r\n");
    expect(unfolded).not.toContain("SUMMARY:MAT2040 Linear Algebra ()");
    expect(unfolded).toContain("Credits: 3\\n");
    expect(unfolded).not.toContain("Credits: 3 ()");
    expect(unfolded).toContain("Note: Weekly quizzes on Friday");
    expect(unfolded).toContain("TRANSP:OPAQUE\r\n");

    // Personal block with empty title falls back to 个人时间段 and marks non-blocking as TRANSPARENT.
    expect(unfolded).toContain("SUMMARY:个人时间段\r\n");
    expect(unfolded).toContain("LOCATION:学生活动中心\r\n");
    expect(unfolded).toContain("DESCRIPTION:个人时间段\\nLocation: 学生活动中心\r\n");
    expect(unfolded).toContain("TRANSP:TRANSPARENT\r\n");
  });

  it("produces deterministic, collision-safe UIDs for CJK codes and duplicate blocks", () => {
    const monday = normalizeToMonday("2026-09-07");
    const cjkA = makeBlock({ key: "k1", code: "数学", sectionId: "一班" });
    const cjkB = makeBlock({ key: "k2", code: "物理", sectionId: "二班" });

    const uidA1 = buildDeterministicUid(cjkA, monday);
    const uidA2 = buildDeterministicUid(cjkA, monday);
    const uidB = buildDeterministicUid(cjkB, monday);

    expect(uidA1).toBe(uidA2);
    expect(uidA1).not.toBe(uidB);

    // Duplicate identical blocks in the same calendar get deduplicated UIDs.
    const dupBlock = makeBlock();
    const ics = generateScheduleIcs([dupBlock, dupBlock], [makeCourse()], {
      semesterStart: "2026-09-07",
      dtStamp: new Date(Date.UTC(2026, 8, 1, 0, 0, 0)),
    });
    const uids = ics
      .replace(/\r\n /g, "")
      .split("\r\n")
      .filter((line) => line.startsWith("UID:"));
    expect(uids).toHaveLength(2);
    expect(new Set(uids).size).toBe(2);
  });

  it("validates date/week helper edge cases cleanly", () => {
    expect(parseDateInputValue("2026-02-30")).toBeNull();
    expect(parseDateInputValue("not-a-date")).toBeNull();
    expect(parseDateInputValue(null as unknown as string)).toBeNull();

    expect(formatDateInputValue(new Date("invalid"))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(getDefaultSemesterMonday("FALL", new Date(2026, 4, 10)).getDay()).toBe(1);
    expect(getDefaultSemesterMonday("SPRING", new Date(2026, 4, 10)).getDay()).toBe(1);
    expect(getDefaultSemesterMonday("ALL", new Date("invalid")).getDay()).toBe(1);

    expect(clampIcsWeeks(Number.POSITIVE_INFINITY)).toBe(16);
    expect(clampIcsWeeks(12.6)).toBe(13);
  });
});

describe("Cross-OS filename sanitization and hardened helpers (exportHelpers.ts)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("strips control characters, BiDi overrides, path separators, traversal dots, and Windows reserved names", () => {
    expect(sanitizeFilenameStem("Plan\u0000A\u0007\u007f\u202eB", "fallback", 48)).toBe("PlanAB");
    expect(sanitizeFilenameStem("  foo\t\r\nbar  ", "fallback", 48)).toBe("foo-bar");
    expect(sanitizeFilenameStem("../etc/passwd", "fallback", 48)).toBe("-etc-passwd");
    expect(sanitizeFilenameStem("...", "fallback", 48)).toBe("fallback");
    expect(sanitizeFilenameStem("///:::???", "fallback", 48)).toBe("fallback");
    expect(sanitizeFilenameStem("CON", "fallback", 48)).toBe("fallback");
    expect(sanitizeFilenameStem("nul.ics", "fallback", 48)).toBe("fallback");
    expect(sanitizeFilenameStem("COM9", "fallback", 48)).toBe("fallback");
    expect(sanitizeFilenameStem("lpt1", "fallback", 48)).toBe("fallback");
    expect(sanitizeFilenameStem("schedule...", "fallback", 48)).toBe("schedule");
  });

  it("avoids splitting UTF-16 surrogate pairs when truncating filenames and guards invalid inputs", () => {
    // "abc" (3 code units) + "📅" (2 code units) = 5; slicing at 4 must drop the lone high surrogate.
    expect(sanitizeFilenameStem("abc📅def", "fallback", 4)).toBe("abc");
    expect(sanitizeFilenameStem(null as unknown as string, "safe-plan", 32)).toBe("safe-plan");
    expect(sanitizeFilenameStem("   ", "CON", 32)).toBe("export");
    expect(sanitizeFilenameStem("valid-name", "fallback", -5)).toBe("valid-name");
  });

  it("guards drawRoundedRect and truncateText against malformed inputs and surrogate pairs", () => {
    const beginPath = vi.fn();
    const mockCtx = {
      beginPath,
      moveTo: vi.fn(),
      arcTo: vi.fn(),
      closePath: vi.fn(),
      measureText: (text: string) => ({ width: text.length * 10 }),
    } as unknown as CanvasRenderingContext2D;

    // Non-positive or non-finite dimensions are ignored safely.
    drawRoundedRect(mockCtx, 0, 0, 0, 40, 8);
    drawRoundedRect(mockCtx, Number.NaN, 0, 100, 40, 8);
    drawRoundedRect(null as unknown as CanvasRenderingContext2D, 0, 0, 100, 40, 8);
    expect(beginPath).not.toHaveBeenCalled();

    // NaN radius falls back to 0 without throwing.
    drawRoundedRect(mockCtx, 0, 0, 100, 40, Number.NaN);
    expect(beginPath).toHaveBeenCalledTimes(1);

    // Surrogate-pair-safe truncation: "ab📅cd" (length 6), width 40 -> prefix max 3 code units -> "ab…" (not lone surrogate)
    const truncated = truncateText(mockCtx, "ab📅cd", 40);
    expect(truncated).toBe("ab…");
    expect(truncateText(mockCtx, "", 40)).toBe("");
    expect(truncateText(mockCtx, "hello", Number.NaN)).toBe("");
    expect(truncateText(null as unknown as CanvasRenderingContext2D, "hello", 40)).toBe("");
  });

  it("sanitizes download filenames and revokes object URLs even if anchor click throws", async () => {
    vi.useFakeTimers();
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:safe-url");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {
      throw new Error("blocked");
    });

    const blob = new Blob(["test"], { type: "text/calendar" });
    expect(() => triggerBlobDownload(blob, "../evil\r\nname.ics")).toThrow("blocked");
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(document.querySelector("a")).toBeNull();

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:safe-url");

    expect(await downloadCanvasPng(null as unknown as HTMLCanvasElement, "out.png")).toBe(false);
  });
});
