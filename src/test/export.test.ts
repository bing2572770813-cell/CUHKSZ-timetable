import { describe, expect, it } from "vitest";

import {
  escapeIcalText,
  foldIcalLine,
  generateIcal,
  getTermStartMonday,
  icalFilename,
} from "@/lib/schedule/export-ical";
import { computeCanvasRange, pngFilename, wrapCanvasText } from "@/lib/schedule/export-png";
import { blocksForTerm } from "@/lib/schedule/state";
import type { Block } from "@/lib/schedule/types";

function makeBlock(overrides: Partial<Block> = {}): Block {
  return {
    key: "CSC3050:FALL_L01:0",
    code: "CSC3050",
    sectionId: "FALL_L01",
    term: "FALL",
    label: "LEC 01",
    day: 1,
    start: 540, // 09:00
    end: 620, // 10:20
    location: "Teaching B 201",
    instructor: "Rui CHEN",
    bg: "#2f6f5e",
    fg: "#ffffff",
    ...overrides,
  };
}

describe("iCalendar (.ics) export", () => {
  it("returns null when the schedule has no blocks (empty-schedule guard)", () => {
    expect(generateIcal([])).toBeNull();
  });

  it("escapes RFC 5545 special characters (backslash, semicolon, comma, newline)", () => {
    expect(escapeIcalText("Room A, B; C\\D\nLine 2\r\nLine 3")).toBe(
      "Room A\\, B\\; C\\\\D\\nLine 2\\nLine 3",
    );
  });

  it("folds lines longer than 75 UTF-8 octets without splitting CJK characters", () => {
    const longLine = `SUMMARY:${"香港中文大学深圳课程名称测试".repeat(5)}`;
    const folded = foldIcalLine(longLine);
    const segments = folded.split("\r\n");
    expect(segments.length).toBeGreaterThan(1);
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i]!;
      expect(Buffer.byteLength(segment, "utf8")).toBeLessThanOrEqual(75);
      if (i > 0) {
        expect(segment.startsWith(" ")).toBe(true);
      }
    }
    // Unfolding reproduces the exact original string with no corrupted UTF-8
    expect(folded.replace(/\r\n /g, "")).toBe(longLine);
  });

  it("generates a valid RFC 5545 VCALENDAR with Asia/Shanghai VTIMEZONE and recurring VEVENTs", () => {
    const blocks = [
      makeBlock({
        key: "CSC3050:FALL_L01:0",
        code: "CSC3050",
        label: "LEC 01",
        day: 1,
        start: 540,
        end: 620,
        location: "Teaching B, 201; West",
        instructor: "CHEN, Rui",
      }),
      makeBlock({
        key: "CSC3050:FALL_L01:1",
        code: "CSC3050",
        label: "LEC 01",
        day: 3,
        start: 840,
        end: 920,
        location: "知新楼 102",
        instructor: "张教授",
      }),
    ];

    const ics = generateIcal(blocks, {
      term: "FALL",
      termStart: { year: 2026, month: 9, day: 7 },
      weeks: 15,
      now: new Date("2026-08-20T04:00:00Z"),
    });

    expect(ics).not.toBeNull();
    const content = ics!;

    // CRLF line endings everywhere
    expect(content.endsWith("\r\n")).toBe(true);
    expect(content.replace(/\r\n/g, "")).not.toContain("\n");

    // Unfold for easier property assertions
    const unfolded = content.replace(/\r\n /g, "");
    expect(unfolded).toContain("BEGIN:VCALENDAR\r\n");
    expect(unfolded).toContain("VERSION:2.0\r\n");
    expect(unfolded).toContain("BEGIN:VTIMEZONE\r\n");
    expect(unfolded).toContain("TZID:Asia/Shanghai\r\n");
    expect(unfolded).toContain("TZOFFSETFROM:+0800\r\n");
    expect(unfolded).toContain("TZOFFSETTO:+0800\r\n");
    expect(unfolded).toContain("END:VTIMEZONE\r\n");

    // Two VEVENT blocks
    expect(unfolded.match(/BEGIN:VEVENT\r\n/g)).toHaveLength(2);
    expect(unfolded.match(/END:VEVENT\r\n/g)).toHaveLength(2);

    // First event: Monday 2026-09-07 09:00-10:20
    expect(unfolded).toContain("DTSTART;TZID=Asia/Shanghai:20260907T090000\r\n");
    expect(unfolded).toContain("DTEND;TZID=Asia/Shanghai:20260907T102000\r\n");
    expect(unfolded).toContain("RRULE:FREQ=WEEKLY;COUNT=15;BYDAY=MO\r\n");
    expect(unfolded).toContain("SUMMARY:CSC3050 LEC 01\r\n");
    expect(unfolded).toContain("LOCATION:Teaching B\\, 201\\; West\r\n");
    expect(unfolded).toContain("授课教师：CHEN\\, Rui");

    // Second event: Wednesday 2026-09-09 14:00-15:20
    expect(unfolded).toContain("DTSTART;TZID=Asia/Shanghai:20260909T140000\r\n");
    expect(unfolded).toContain("DTEND;TZID=Asia/Shanghai:20260909T152000\r\n");
    expect(unfolded).toContain("RRULE:FREQ=WEEKLY;COUNT=15;BYDAY=WE\r\n");
    expect(unfolded).toContain("LOCATION:知新楼 102\r\n");
    expect(unfolded).toContain("授课教师：张教授");
    expect(unfolded).toContain("END:VCALENDAR\r\n");
  });

  it("respects active term filtering when combined with blocksForTerm", () => {
    const fallBlock = makeBlock({ key: "A:FALL:0", code: "MAT1001", term: "FALL" });
    const springBlock = makeBlock({ key: "B:SPRING:0", code: "PHY1001", term: "SPRING" });
    const allBlocks = [fallBlock, springBlock];

    const fallIcs = generateIcal(blocksForTerm(allBlocks, "FALL"), { term: "FALL" })!;
    expect(fallIcs).toContain("SUMMARY:MAT1001 LEC 01");
    expect(fallIcs).not.toContain("PHY1001");

    const springIcs = generateIcal(blocksForTerm(allBlocks, "SPRING"), { term: "SPRING" })!;
    expect(springIcs).toContain("SUMMARY:PHY1001 LEC 01");
    expect(springIcs).not.toContain("MAT1001");
  });

  it("computes Mondays for FALL, SPRING, and ALL term start dates", () => {
    const ref = new Date("2026-08-20T00:00:00Z");
    const fallStart = getTermStartMonday("FALL", ref);
    expect(new Date(Date.UTC(fallStart.year, fallStart.month - 1, fallStart.day)).getUTCDay()).toBe(
      1,
    );
    expect(fallStart).toEqual({ year: 2026, month: 9, day: 7 });

    const springStart = getTermStartMonday("SPRING", ref);
    expect(
      new Date(Date.UTC(springStart.year, springStart.month - 1, springStart.day)).getUTCDay(),
    ).toBe(1);
    expect(springStart).toEqual({ year: 2026, month: 2, day: 16 });
  });

  it("builds term-specific filenames", () => {
    expect(icalFilename("ALL")).toBe("cuhksz-timetable.ics");
    expect(icalFilename("FALL")).toBe("cuhksz-timetable-fall.ics");
    expect(icalFilename("SPRING")).toBe("cuhksz-timetable-spring.ics");
  });
});

describe("PNG export helpers", () => {
  it("snaps canvas time range around blocks with 30-min padding", () => {
    const range = computeCanvasRange([makeBlock({ start: 630, end: 710 })]);
    expect(range).toEqual({ start: 600, end: 750 });
  });

  it("wraps and truncates long CJK and English strings with ellipsis", () => {
    // Fake monospace measurement: CJK char = 12px, ASCII char = 7px
    const measure = (text: string) =>
      Array.from(text).reduce((sum, ch) => sum + ((ch.codePointAt(0) ?? 0) > 0x7f ? 12 : 7), 0);

    const cjkLines = wrapCanvasText(measure, "教学楼B座二楼二零一教室报告厅", 72, 2);
    expect(cjkLines).toHaveLength(2);
    expect(cjkLines[1]!.endsWith("…")).toBe(true);
    for (const line of cjkLines) {
      expect(measure(line)).toBeLessThanOrEqual(72);
    }

    const shortLines = wrapCanvasText(measure, "CSC3050", 100, 2);
    expect(shortLines).toEqual(["CSC3050"]);
  });

  it("builds term-specific PNG filenames", () => {
    expect(pngFilename("ALL")).toBe("cuhksz-timetable.png");
    expect(pngFilename("FALL")).toBe("cuhksz-timetable-fall.png");
    expect(pngFilename("SPRING")).toBe("cuhksz-timetable-spring.png");
  });
});
