import type { Slot } from "./conflicts";
import { DAYS, DAY_END, DAY_START, dayLabel, formatRange, formatTime } from "./time";
import type { Block, Course, TermFilter } from "./types";

const ICS_BYDAY: readonly string[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const DEFAULT_TIMEZONE = "Asia/Shanghai";
const DEFAULT_WEEKS = 14;

export interface IcsOptions {
  calendarName?: string;
  term?: TermFilter;
  /** Reference date for week 1; normalized to the Monday of that week. */
  semesterStart?: Date;
  /** Number of weekly recurrences (default 14). */
  weeks?: number;
  timezone?: string;
  /** Optional DTSTAMP override for deterministic output in tests. */
  dtStamp?: Date;
}

export interface PngExportOptions {
  title?: string;
  subtitle?: string;
  scale?: number;
  courses?: readonly Course[];
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function codePointUtf8Bytes(codePoint: number): number {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

/**
 * RFC 5545 Section 3.1 line folding at 75 UTF-8 octets with CRLF + single space continuation,
 * respecting Unicode code-point boundaries so multi-byte CJK characters are never split.
 */
function foldIcsLine(line: string): string {
  const maxOctets = 75;
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  let limit = maxOctets;

  for (const ch of line) {
    const cp = ch.codePointAt(0) ?? 0;
    const bytes = codePointUtf8Bytes(cp);
    if (currentBytes + bytes > limit && current.length > 0) {
      parts.push(current);
      current = ch;
      currentBytes = bytes;
      limit = maxOctets - 1; // Leading space on continuation line consumes 1 octet.
    } else {
      current += ch;
      currentBytes += bytes;
    }
  }
  if (current.length > 0 || parts.length === 0) {
    parts.push(current);
  }
  return parts.join("\r\n ");
}

/** Normalizes any date to the Monday of its ISO week (local calendar date). */
function mondayOfWeek(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const jsDay = d.getDay(); // 0 = Sun, 1 = Mon, ...
  const diff = jsDay === 0 ? -6 : 1 - jsDay;
  d.setDate(d.getDate() + diff);
  return d;
}

function defaultSemesterMonday(term: TermFilter | undefined, reference: Date): Date {
  const year = reference.getFullYear();
  if (term === "FALL") return mondayOfWeek(new Date(year, 8, 1));
  if (term === "SPRING") return mondayOfWeek(new Date(year, 0, 12));
  return mondayOfWeek(reference);
}

function formatLocalDateTime(date: Date, minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}T${pad2(h)}${pad2(m)}00`;
}

function formatUtcStamp(date: Date): string {
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`;
}

/**
 * Generates an RFC 5545 iCalendar (.ics) string with recurring weekly VEVENT entries
 * for the given timetable blocks.
 */
export function generateIcs(
  blocks: readonly Block[],
  courses: readonly Course[],
  options: IcsOptions = {},
): string {
  const timezone = options.timezone ?? DEFAULT_TIMEZONE;
  const weeks = Math.max(1, Math.min(30, Math.floor(options.weeks ?? DEFAULT_WEEKS)));
  const stampDate = options.dtStamp ?? new Date();
  const baseMonday = options.semesterStart
    ? mondayOfWeek(options.semesterStart)
    : defaultSemesterMonday(options.term, stampDate);
  const calName = options.calendarName?.trim() || "CUHKSZ 选课试排课表";
  const courseByCode = new Map(courses.map((course) => [course.code, course]));
  const dtStamp = formatUtcStamp(stampDate);

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CUHKSZ Timetable//Schedule Planner//ZH",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
    `X-WR-TIMEZONE:${escapeIcsText(timezone)}`,
  ];

  if (timezone === DEFAULT_TIMEZONE) {
    lines.push(
      "BEGIN:VTIMEZONE",
      "TZID:Asia/Shanghai",
      "X-LIC-LOCATION:Asia/Shanghai",
      "BEGIN:STANDARD",
      "TZOFFSETFROM:+0800",
      "TZOFFSETTO:+0800",
      "TZNAME:CST",
      "DTSTART:19700101T000000",
      "END:STANDARD",
      "END:VTIMEZONE",
    );
  }

  for (const block of blocks) {
    if (block.end <= block.start || block.day < 1 || block.day > 6) continue;
    const byDay = ICS_BYDAY[block.day - 1];
    if (!byDay) continue;

    const eventDate = new Date(
      baseMonday.getFullYear(),
      baseMonday.getMonth(),
      baseMonday.getDate() + (block.day - 1),
    );
    const course = courseByCode.get(block.code);
    const summaryParts = [block.code, course?.name ?? "", `(${block.label})`].filter(Boolean);
    const descParts = [
      course?.name ? `课程：${course.code} ${course.name}` : `课程：${block.code}`,
      `班别：${block.label}`,
      block.term ? `学期：${block.term === "FALL" ? "秋季" : "春季"}` : "",
      block.instructor ? `教师：${block.instructor}` : "",
      course ? `学分：${course.credits} · 学院：${course.school}` : "",
    ].filter(Boolean);

    const safeUidKey = block.key.replace(/[^a-zA-Z0-9._-]/g, "_");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${safeUidKey}-${block.day}-${block.start}@cuhksz-timetable`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=${timezone}:${formatLocalDateTime(eventDate, block.start)}`,
      `DTEND;TZID=${timezone}:${formatLocalDateTime(eventDate, block.end)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${byDay};COUNT=${weeks}`,
      `SUMMARY:${escapeIcsText(summaryParts.join(" "))}`,
    );
    if (block.location.trim() !== "") {
      lines.push(`LOCATION:${escapeIcsText(block.location.trim())}`);
    }
    if (descParts.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcsText(descParts.join("\n"))}`);
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

function safeFilename(name: string, ext: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .slice(0, 60);
  return `${cleaned || "cuhksz-timetable"}.${ext}`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadIcs(
  blocks: readonly Block[],
  courses: readonly Course[],
  options: IcsOptions = {},
): void {
  const content = generateIcs(blocks, courses, options);
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  triggerBlobDownload(blob, safeFilename(options.calendarName ?? "cuhksz-timetable", "ics"));
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = "…";
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(text.slice(0, mid) + ellipsis).width <= maxWidth) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low > 0 ? text.slice(0, low) + ellipsis : "";
}

/**
 * Renders the weekly timetable directly to a 2D canvas so PNG export is sharp at 2x DPI
 * and immune to CSS oklch() / hidden-tab DOM capture limitations.
 */
export function drawTimetableCanvas(
  ctx: CanvasRenderingContext2D,
  blocks: readonly Block[],
  slots: ReadonlyMap<string, Slot>,
  conflictKeys: ReadonlySet<string>,
  options: PngExportOptions = {},
): { width: number; height: number } {
  const width = 1280;
  const paddingX = 32;
  const headerHeight = 76;
  const dayHeaderHeight = 36;
  const timeColWidth = 64;
  const footerHeight = 32;

  const drawable = blocks.filter((b) => b.end > b.start && b.day >= 1 && b.day <= 6);
  const snap = 30;
  const rangeStart =
    drawable.length > 0
      ? Math.max(
          DAY_START,
          Math.floor((Math.min(...drawable.map((b) => b.start)) - snap) / snap) * snap,
        )
      : DAY_START;
  const rangeEnd =
    drawable.length > 0
      ? Math.min(DAY_END, Math.ceil((Math.max(...drawable.map((b) => b.end)) + snap) / snap) * snap)
      : DAY_END;
  const effectiveEnd = Math.max(rangeEnd, rangeStart + 120);
  const span = effectiveEnd - rangeStart;
  const pxPerMin = 1.05;
  const gridHeight = Math.max(520, Math.round(span * pxPerMin));
  const height = headerHeight + dayHeaderHeight + gridHeight + footerHeight;

  const fontSans =
    '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif';

  // Background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  // Title header
  ctx.fillStyle = "#111827";
  ctx.font = `600 22px ${fontSans}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(options.title?.trim() || "选课试排课表", paddingX, 32);

  const subtitle =
    options.subtitle?.trim() || `${formatTime(rangeStart)}–${formatTime(effectiveEnd)}`;
  ctx.fillStyle = "#6b7280";
  ctx.font = `400 13px ${fontSans}`;
  ctx.fillText(subtitle, paddingX, 56);

  const gridLeft = paddingX + timeColWidth;
  const gridWidth = width - paddingX * 2 - timeColWidth;
  const colWidth = gridWidth / DAYS.length;
  const gridTop = headerHeight + dayHeaderHeight;

  // Day header row
  ctx.fillStyle = "#f9fafb";
  ctx.fillRect(paddingX, headerHeight, width - paddingX * 2, dayHeaderHeight);
  ctx.strokeStyle = "#e5e7eb";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(paddingX, headerHeight);
  ctx.lineTo(width - paddingX, headerHeight);
  ctx.moveTo(paddingX, gridTop);
  ctx.lineTo(width - paddingX, gridTop);
  ctx.stroke();

  ctx.fillStyle = "#1f2937";
  ctx.font = `600 14px ${fontSans}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  DAYS.forEach((day, idx) => {
    const cx = gridLeft + idx * colWidth + colWidth / 2;
    ctx.fillText(dayLabel(day), cx, headerHeight + dayHeaderHeight / 2);
  });

  // Vertical day borders
  ctx.strokeStyle = "#e5e7eb";
  ctx.lineWidth = 1;
  for (let i = 0; i <= DAYS.length; i += 1) {
    const x = Math.round(gridLeft + i * colWidth) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, headerHeight);
    ctx.lineTo(x, gridTop + gridHeight);
    ctx.stroke();
  }

  // Horizontal hour and half-hour lines
  const yForMinute = (minute: number) => gridTop + ((minute - rangeStart) / span) * gridHeight;
  ctx.font = `400 11px ${fontSans}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let minute = Math.ceil(rangeStart / 30) * 30; minute <= effectiveEnd; minute += 30) {
    const y = Math.round(yForMinute(minute)) + 0.5;
    const isHour = minute % 60 === 0;
    ctx.save();
    ctx.strokeStyle = isHour ? "#e5e7eb" : "#f3f4f6";
    if (!isHour) ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(gridLeft, y);
    ctx.lineTo(gridLeft + gridWidth, y);
    ctx.stroke();
    ctx.restore();

    if (isHour) {
      ctx.fillStyle = "#6b7280";
      ctx.fillText(formatTime(minute), gridLeft - 10, y);
    }
  }

  const courseNameByCode = new Map(
    (options.courses ?? []).map((course) => [course.code, course.name]),
  );

  // Course blocks
  for (const block of drawable) {
    const start = Math.max(block.start, rangeStart);
    const end = Math.min(block.end, effectiveEnd);
    if (end <= start) continue;

    const slot = slots.get(block.key) ?? { col: 0, cols: 1 };
    const dayIndex = block.day - 1;
    const subColWidth = colWidth / slot.cols;
    const x = gridLeft + dayIndex * colWidth + slot.col * subColWidth + 3;
    const y = yForMinute(start) + 2;
    const w = Math.max(8, subColWidth - 6);
    const h = Math.max(18, yForMinute(end) - yForMinute(start) - 4);
    const conflict = conflictKeys.has(block.key);
    const courseName = courseNameByCode.get(block.code);

    drawRoundedRect(ctx, x, y, w, h, 7);
    ctx.fillStyle = block.bg;
    ctx.fill();

    ctx.lineWidth = conflict ? 2.5 : 1;
    ctx.strokeStyle = conflict ? "#dc2626" : "rgba(17, 24, 39, 0.14)";
    ctx.stroke();

    // Text inside block
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 7);
    ctx.clip();

    const textX = x + 8;
    const badgeWidth = conflict && w >= 92 ? 34 : 0;
    const headerMaxW = w - 16 - (badgeWidth > 0 ? badgeWidth + 4 : 0);
    const maxTextW = w - 16;
    ctx.fillStyle = block.fg;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    let cursorY = y + 6;
    ctx.font = `600 12px ${fontSans}`;
    ctx.fillText(truncateText(ctx, `${block.code} ${block.label}`, headerMaxW), textX, cursorY);

    if (badgeWidth > 0) {
      drawRoundedRect(ctx, x + w - badgeWidth - 6, y + 5, badgeWidth, 15, 4);
      ctx.fillStyle = "#dc2626";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = `600 10px ${fontSans}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("冲突", x + w - badgeWidth / 2 - 6, y + 12.5);
      ctx.fillStyle = block.fg;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
    }
    cursorY += 16;

    if (h >= 38) {
      ctx.font = `400 11px ${fontSans}`;
      ctx.fillText(
        truncateText(ctx, formatRange(block.start, block.end), maxTextW),
        textX,
        cursorY,
      );
      cursorY += 15;
    }
    if (courseName && h >= 54 && cursorY + 13 <= y + h - 4) {
      ctx.globalAlpha = 0.94;
      ctx.font = `500 11px ${fontSans}`;
      ctx.fillText(truncateText(ctx, courseName, maxTextW), textX, cursorY);
      cursorY += 15;
    }
    if (block.location && cursorY + 13 <= y + h - 4) {
      ctx.globalAlpha = 0.9;
      ctx.font = `400 11px ${fontSans}`;
      ctx.fillText(truncateText(ctx, block.location, maxTextW), textX, cursorY);
      cursorY += 15;
    }
    if (block.instructor && cursorY + 13 <= y + h - 4) {
      ctx.globalAlpha = 0.8;
      ctx.font = `400 10.5px ${fontSans}`;
      ctx.fillText(truncateText(ctx, block.instructor, maxTextW), textX, cursorY);
    }
    ctx.restore();
  }

  // Crisp outer grid frame (left, bottom, right)
  ctx.strokeStyle = "#e5e7eb";
  ctx.lineWidth = 1;
  ctx.strokeRect(
    paddingX + 0.5,
    headerHeight + 0.5,
    width - paddingX * 2 - 1,
    dayHeaderHeight + gridHeight - 1,
  );

  // Footer
  ctx.fillStyle = "#9ca3af";
  ctx.font = `400 11px ${fontSans}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(
    "CUHKSZ 选课试排器 · 实际开课与时间以教务系统为准",
    width - paddingX,
    height - footerHeight / 2,
  );

  return { width, height };
}

export async function downloadTimetablePng(
  blocks: readonly Block[],
  slots: ReadonlyMap<string, Slot>,
  conflictKeys: ReadonlySet<string>,
  options: PngExportOptions = {},
): Promise<boolean> {
  if (typeof document === "undefined") return false;
  const scale = options.scale ?? 2;

  // Measure height on a tiny scratch canvas first, then allocate exact target canvas.
  const measureCanvas = document.createElement("canvas");
  measureCanvas.width = 1;
  measureCanvas.height = 1;
  const measureCtx = measureCanvas.getContext("2d");
  if (!measureCtx) return false;
  const { width, height } = drawTimetableCanvas(measureCtx, blocks, slots, conflictKeys, options);

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.scale(scale, scale);
  drawTimetableCanvas(ctx, blocks, slots, conflictKeys, options);

  const filename = safeFilename(options.title ?? "cuhksz-timetable", "png");
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (blob) {
    triggerBlobDownload(blob, filename);
    return true;
  }
  const dataUrl = canvas.toDataURL("image/png");
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  return true;
}
