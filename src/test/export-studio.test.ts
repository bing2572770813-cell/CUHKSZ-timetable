import { afterEach, describe, expect, it, vi } from "vitest";

import type { Slot } from "@/lib/schedule/conflicts";
import {
  downloadCanvasPng,
  drawRoundedRect,
  sanitizeFilenameStem,
  triggerBlobDownload,
  truncateText,
} from "@/lib/schedule/exportHelpers";
import {
  buildDeterministicUid,
  clampIcsWeeks,
  escapeIcsText,
  foldIcsLine,
  formatDateInputValue,
  generateScheduleIcs,
  normalizeToMonday,
} from "@/lib/schedule/exportIcs";
import {
  WALLPAPER_PRESETS,
  drawWallpaperCanvas,
  type WallpaperPresetId,
  type WallpaperTheme,
} from "@/lib/schedule/exportWallpaper";
import type { Block, Course } from "@/lib/schedule/types";

const SAMPLE_COURSES: readonly Course[] = [
  {
    code: "CSC3050",
    name: "Computer Architecture",
    credits: 3,
    language: "English",
    quota: 80,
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
        instructor: "Prof. Chen, Rui",
        meetings: [{ day: 1, start: 9 * 60, end: 10 * 60 + 20, location: "TB 201, Main; Wing A" }],
      },
      {
        id: "FALL_T01",
        term: "FALL",
        type: "TUT",
        label: "TUT 01",
        instructor: "TA Wang",
        meetings: [{ day: 3, start: 14 * 60, end: 14 * 60 + 50, location: "TC 105" }],
      },
      {
        id: "FALL_LAB1",
        term: "FALL",
        type: "LAB",
        label: "LAB 01",
        instructor: "TA Liu",
        meetings: [{ day: 5, start: 16 * 60, end: 17 * 60 + 20, location: "DY 302" }],
      },
    ],
  },
  {
    code: "HUM2010",
    name: "跨文化交流专题研讨与田野调查方法论课程",
    credits: 3,
    language: "Chinese/English",
    quota: 40,
    school: "HSS",
    level: "UG",
    terms: ["FALL"],
    prerequisites: [],
    exclusions: [],
    note: "",
    sections: [
      {
        id: "FALL_S01",
        term: "FALL",
        type: "SEM",
        label: "SEM 01",
        instructor: "Dr. Lin",
        meetings: [{ day: 2, start: 10 * 60 + 30, end: 11 * 60 + 50, location: "HSS 401" }],
      },
      {
        id: "FALL_TH1",
        term: "FALL",
        type: "THE",
        label: "THE 01",
        instructor: "Dr. Lin",
        meetings: [{ day: 6, start: 13 * 60 + 30, end: 15 * 60, location: "Library Studio" }],
      },
    ],
  },
];

const SAMPLE_BLOCKS: readonly Block[] = [
  {
    key: "CSC3050:FALL_L01:0",
    code: "CSC3050",
    sectionId: "FALL_L01",
    term: "FALL",
    label: "LEC 01",
    day: 1,
    start: 9 * 60,
    end: 10 * 60 + 20,
    location: "TB 201, Main; Wing A\\North",
    instructor: "Prof. Chen, Rui",
    bg: "#2f6f5e",
    fg: "#ffffff",
  },
  {
    key: "HUM2010:FALL_S01:0",
    code: "HUM2010",
    sectionId: "FALL_S01",
    term: "FALL",
    label: "SEM 01",
    day: 2,
    start: 10 * 60 + 30,
    end: 11 * 60 + 50,
    location: "HSS 401",
    instructor: "Dr. Lin",
    bg: "#3b5b92",
    fg: "#ffffff",
  },
  {
    key: "CSC3050:FALL_T01:0",
    code: "CSC3050",
    sectionId: "FALL_T01",
    term: "FALL",
    label: "TUT 01",
    day: 3,
    start: 14 * 60,
    end: 14 * 60 + 50,
    location: "TC 105",
    instructor: "TA Wang",
    bg: "#2f6f5e",
    fg: "#ffffff",
  },
  {
    key: "CSC3050:FALL_LAB1:0",
    code: "CSC3050",
    sectionId: "FALL_LAB1",
    term: "FALL",
    label: "LAB 01",
    day: 5,
    start: 16 * 60,
    end: 17 * 60 + 20,
    location: "DY 302",
    instructor: "TA Liu",
    bg: "#2f6f5e",
    fg: "#ffffff",
  },
  {
    key: "HUM2010:FALL_TH1:0",
    code: "HUM2010",
    sectionId: "FALL_TH1",
    term: "FALL",
    label: "THE 01",
    day: 6,
    start: 13 * 60 + 30,
    end: 15 * 60,
    location: "Library Studio",
    instructor: "Dr. Lin",
    bg: "#3b5b92",
    fg: "#ffffff",
  },
];

function createMockCanvasContext() {
  const texts: string[] = [];
  const fillStyles: string[] = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textBaseline: "alphabetic",
    textAlign: "left",
    globalAlpha: 1,
    fillRect: () => {
      fillStyles.push(String(ctx.fillStyle));
    },
    strokeRect: () => undefined,
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    arcTo: () => undefined,
    closePath: () => undefined,
    fill: () => {
      fillStyles.push(String(ctx.fillStyle));
    },
    stroke: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    clip: () => undefined,
    setLineDash: () => undefined,
    setTransform: () => undefined,
    measureText: (text: string) => ({ width: text.length * 6.5 }),
    fillText: (text: string) => {
      texts.push(text);
    },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, texts, fillStyles };
}

describe("RFC 5545 .ics calendar generator (exportIcs.ts)", () => {
  it("generates a valid RFC 5545 VCALENDAR with Asia/Shanghai VTIMEZONE, CRLF, and 16-week default RRULE", () => {
    const ics = generateScheduleIcs(SAMPLE_BLOCKS, SAMPLE_COURSES, {
      calendarName: "2026 Fall Main",
      semesterStart: "2026-09-02", // Wednesday -> normalizes to Monday 2026-08-31
      dtStamp: new Date(Date.UTC(2026, 8, 1, 0, 0, 0)),
    });

    // Strict CRLF endings and zero bare LF
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toContain("\n");

    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("VERSION:2.0\r\n");
    expect(ics).toContain("PRODID:-//CUHKSZ Timetable//Export Studio//EN\r\n");
    expect(ics).toContain("BEGIN:VTIMEZONE\r\n");
    expect(ics).toContain("TZID:Asia/Shanghai\r\n");
    expect(ics).toContain("END:VTIMEZONE\r\n");
    expect(ics).toContain("END:VCALENDAR\r\n");

    // 5 valid blocks across Mon, Tue, Wed, Fri, Sat
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(5);

    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("DTSTART;TZID=Asia/Shanghai:20260831T090000\r\n");
    expect(unfolded).toContain("DTEND;TZID=Asia/Shanghai:20260831T102000\r\n");
    expect(unfolded).toContain("RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=16\r\n");
    expect(unfolded).toContain("RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=16\r\n");
    expect(unfolded).toContain("RRULE:FREQ=WEEKLY;BYDAY=WE;COUNT=16\r\n");
    expect(unfolded).toContain("RRULE:FREQ=WEEKLY;BYDAY=FR;COUNT=16\r\n");
    expect(unfolded).toContain("RRULE:FREQ=WEEKLY;BYDAY=SA;COUNT=16\r\n");

    // Escaped LOCATION & SUMMARY & DESCRIPTION with section types
    expect(unfolded).toContain("LOCATION:TB 201\\, Main\\; Wing A\\\\North\r\n");
    expect(unfolded).toContain("SUMMARY:CSC3050 Computer Architecture (LEC 01)\r\n");
    expect(unfolded).toContain("Type: LEC");
    expect(unfolded).toContain("Type: TUT");
    expect(unfolded).toContain("Type: LAB");
    expect(unfolded).toContain("Type: SEM");
    expect(unfolded).toContain("Type: THE");
    expect(unfolded).toContain("Instructor: Prof. Chen\\, Rui");
    expect(unfolded).toContain("Credits: 3 (SDS)");
  });

  it("folds lines at <= 75 UTF-8 octets without corrupting multi-byte CJK text", () => {
    const ics = generateScheduleIcs(SAMPLE_BLOCKS, SAMPLE_COURSES, {
      calendarName: "2026 秋季主力课表方案（含跨文化交流专题研讨与田野调查）",
      semesterStart: new Date(2026, 8, 1),
      weeks: 18,
      dtStamp: new Date(Date.UTC(2026, 8, 1, 0, 0, 0)),
    });

    const encoder = new TextEncoder();
    const rawLines = ics.split("\r\n").filter((line) => line.length > 0);
    for (const line of rawLines) {
      expect(encoder.encode(line).length, `Line exceeds 75 octets: ${line}`).toBeLessThanOrEqual(
        75,
      );
      expect(line).not.toContain("\uFFFD");
    }

    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("SUMMARY:HUM2010 跨文化交流专题研讨与田野调查方法论课程 (SEM 01)");
    expect(unfolded).toContain("COUNT=18");
  });

  it("produces deterministic UIDs and clamps weeks to 12–18", () => {
    const monday = normalizeToMonday("2026-09-03");
    expect(formatDateInputValue(monday)).toBe("2026-08-31");

    const uidA = buildDeterministicUid(SAMPLE_BLOCKS[0]!, monday);
    const uidB = buildDeterministicUid(SAMPLE_BLOCKS[0]!, monday);
    expect(uidA).toBe(uidB);
    expect(uidA).toContain("CSC3050");
    expect(uidA).toContain("20260831");

    expect(clampIcsWeeks(undefined)).toBe(16);
    expect(clampIcsWeeks(8)).toBe(12);
    expect(clampIcsWeeks(25)).toBe(18);
    expect(clampIcsWeeks(15)).toBe(15);

    expect(escapeIcsText("A, B; C\\D\nE")).toBe("A\\, B\\; C\\\\D\\nE");
    expect(foldIcsLine("SHORT")).toBe("SHORT");
  });

  it("handles empty schedules cleanly with zero VEVENT blocks", () => {
    const ics = generateScheduleIcs([], SAMPLE_COURSES, {
      calendarName: "Empty Plan",
      semesterStart: "2026-08-31",
      dtStamp: new Date(Date.UTC(2026, 8, 1, 0, 0, 0)),
    });

    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("END:VCALENDAR\r\n");
    expect(ics.match(/BEGIN:VEVENT/g)).toBeNull();
  });

  it("rolls over 24:00 end times to next-day 00:00:00 and sanitizes TZID values", () => {
    const midnightBlock: Block = {
      key: "CSC3050:X:0",
      code: "CSC3050",
      sectionId: "X",
      term: "FALL",
      label: "自定义",
      day: 1,
      start: 23 * 60 + 30,
      end: 24 * 60,
      location: "Library",
      instructor: "",
      bg: "#2f6f5e",
      fg: "#ffffff",
    };

    const ics = generateScheduleIcs([midnightBlock], SAMPLE_COURSES, {
      calendarName: "Midnight Test",
      semesterStart: "2026-08-31",
      timezone: "Asia/Shanghai\r\nX-INJECT:1;foo",
      dtStamp: new Date(Date.UTC(2026, 8, 1, 0, 0, 0)),
    });

    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("DTSTART;TZID=Asia/ShanghaiX-INJECT1foo:20260831T233000\r\n");
    expect(unfolded).toContain("DTEND;TZID=Asia/ShanghaiX-INJECT1foo:20260901T000000\r\n");
    expect(unfolded).not.toContain("T240000");
    expect(unfolded).not.toContain("\r\nX-INJECT:");
  });
});

describe("High-DPI Canvas 2D wallpaper renderer (exportWallpaper.ts)", () => {
  it("renders Desktop (2560x1440) and Phone (1170x2532) presets in Light and Dark themes", () => {
    const combos: readonly [WallpaperPresetId, WallpaperTheme][] = [
      ["desktop", "light"],
      ["desktop", "dark"],
      ["phone", "light"],
      ["phone", "dark"],
    ];
    const weekdayBlocks = SAMPLE_BLOCKS.filter((b) => b.day <= 5);
    const slots = new Map<string, Slot>(weekdayBlocks.map((b) => [b.key, { col: 0, cols: 1 }]));

    const bgByTheme = new Map<WallpaperTheme, string>();

    for (const [preset, theme] of combos) {
      const { ctx, texts, fillStyles } = createMockCanvasContext();
      const result = drawWallpaperCanvas(
        ctx,
        weekdayBlocks,
        slots,
        new Set([weekdayBlocks[0]!.key]),
        {
          preset,
          theme,
          title: "2026 秋季课表",
          semesterLabel: "秋季学期",
          courseCount: 2,
          credits: 6,
          courses: SAMPLE_COURSES,
        },
      );

      expect(result.width).toBe(WALLPAPER_PRESETS[preset].width);
      expect(result.height).toBe(WALLPAPER_PRESETS[preset].height);
      expect(result.days).toEqual([1, 2, 3, 4, 5]);
      if (preset === "phone") {
        // Lock-screen top safe-area clearance for clock/widgets
        expect(result.gridTop).toBeGreaterThanOrEqual(250);
      }
      expect(texts.some((t) => t.includes("2026 秋季课表"))).toBe(true);
      expect(texts.some((t) => t.includes("CSC3050"))).toBe(true);
      if (preset === "desktop") {
        expect(texts).toContain("冲突");
      }
      bgByTheme.set(theme, fillStyles[0] ?? "");
    }

    expect(bgByTheme.get("light")).not.toBe(bgByTheme.get("dark"));
  });

  it("expands to Mon–Sat when a Saturday class is present and handles empty schedules gracefully", () => {
    const slots = new Map<string, Slot>(SAMPLE_BLOCKS.map((b) => [b.key, { col: 0, cols: 1 }]));
    const { ctx: satCtx } = createMockCanvasContext();
    const satResult = drawWallpaperCanvas(satCtx, SAMPLE_BLOCKS, slots, new Set(), {
      preset: "phone",
      theme: "dark",
    });
    expect(satResult.days).toEqual([1, 2, 3, 4, 5, 6]);

    const { ctx: emptyCtx, texts: emptyTexts } = createMockCanvasContext();
    const emptyResult = drawWallpaperCanvas(emptyCtx, [], new Map(), new Set(), {
      preset: "desktop",
      theme: "light",
      title: "空白方案",
    });
    expect(emptyResult.width).toBe(2560);
    expect(emptyResult.height).toBe(1440);
    expect(emptyTexts).toContain("暂未排入课程");
  });
});

describe("Shared export helpers (exportHelpers.ts)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("clamps negative and oversized radii in drawRoundedRect to prevent arcTo errors", () => {
    const radii: number[] = [];
    const mockCtx = {
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      arcTo: vi.fn((_x1: number, _y1: number, _x2: number, _y2: number, r: number) => {
        radii.push(r);
      }),
      closePath: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    drawRoundedRect(mockCtx, 10, 20, 100, 40, -12);
    expect(radii).toEqual([0, 0, 0, 0]);

    radii.length = 0;
    drawRoundedRect(mockCtx, 10, 20, 100, 40, 50);
    expect(radii).toEqual([20, 20, 20, 20]);
  });

  it("truncates overflowing text with an ellipsis and handles non-positive maxWidth", () => {
    const mockCtx = {
      measureText: (text: string) => ({ width: text.length * 10 }),
    } as unknown as CanvasRenderingContext2D;

    expect(truncateText(mockCtx, "CSC3050", 0)).toBe("");
    expect(truncateText(mockCtx, "CSC3050", -5)).toBe("");
    expect(truncateText(mockCtx, "CSC3050", 100)).toBe("CSC3050");
    expect(truncateText(mockCtx, "Computer Architecture", 60)).toBe("Compu…");
    expect(truncateText(mockCtx, "Hello", 10)).toBe("");
  });

  it("sanitizes filename stems with forbidden-character replacement, maxLength slicing, and fallback", () => {
    expect(sanitizeFilenameStem("  2026/Fall: Plan*A?  ", "cuhksz-timetable", 48)).toBe(
      "2026-Fall--Plan-A-",
    );
    expect(sanitizeFilenameStem("   ", "cuhksz-daydream", 48)).toBe("cuhksz-daydream");
    expect(sanitizeFilenameStem("a".repeat(80), "cuhksz-timetable", 48)).toHaveLength(48);
    expect(sanitizeFilenameStem("a".repeat(80), "cuhksz-timetable", 64)).toHaveLength(64);
  });

  it("triggers hidden anchor download, cleans up DOM, and revokes object URL after 1000 ms", () => {
    vi.useFakeTimers();
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-url");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    const blob = new Blob(["hello"], { type: "text/plain" });
    triggerBlobDownload(blob, "schedule.ics");

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[download="schedule.ics"]')).toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test-url");
  });

  it("downloads canvas PNG via Blob when available and falls back to toDataURL when toBlob returns null", async () => {
    vi.useFakeTimers();
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:png-url");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const clickedDownloads: { href: string; download: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clickedDownloads.push({ href: this.href, download: this.download });
    });

    const blobCanvas = {
      toBlob: (cb: BlobCallback) => cb(new Blob(["png"], { type: "image/png" })),
      toDataURL: vi.fn(),
    } as unknown as HTMLCanvasElement;

    expect(await downloadCanvasPng(blobCanvas, "wallpaper.png")).toBe(true);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickedDownloads[0]).toEqual({ href: "blob:png-url", download: "wallpaper.png" });
    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:png-url");

    const fallbackCanvas = {
      toBlob: (cb: BlobCallback) => cb(null),
      toDataURL: vi.fn(() => "data:image/png;base64,AAAA"),
    } as unknown as HTMLCanvasElement;

    expect(await downloadCanvasPng(fallbackCanvas, "postcard.png")).toBe(true);
    expect(fallbackCanvas.toDataURL).toHaveBeenCalledWith("image/png");
    expect(clickedDownloads[1]).toEqual({
      href: "data:image/png;base64,AAAA",
      download: "postcard.png",
    });
    expect(document.querySelector('a[download="postcard.png"]')).toBeNull();
  });
});
