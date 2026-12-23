import {
  isCourseMap,
  type Block,
  type Course,
  type CourseLookup,
  type SectionType,
  type TermFilter,
} from "./types";

export const DEFAULT_ICS_TIMEZONE = "Asia/Shanghai";
export const DEFAULT_ICS_WEEKS = 16;
export const MIN_ICS_WEEKS = 12;
export const MAX_ICS_WEEKS = 18;

const ICS_BYDAY: readonly string[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const SECTION_TYPE_RE = /\b(LEC|TUT|LAB|SEM|THE)\b/i;

export interface ScheduleIcsOptions {
  calendarName?: string;
  term?: TermFilter;
  /**
   * Reference date for Week 1; accepts a Date or YYYY-MM-DD string.
   * Automatically normalized to the Monday of that week.
   */
  semesterStart?: Date | string;
  /** Number of weekly recurrences (default 16, clamped to 12–18). */
  weeks?: number;
  timezone?: string;
  /** Optional DTSTAMP override for deterministic output in tests. */
  dtStamp?: Date;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Escapes special characters per RFC 5545 Section 3.3.11 (TEXT). */
export function escapeIcsText(value: string): string {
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
 * RFC 5545 Section 3.1 line folding at 75 UTF-8 octets using CRLF + single space continuation,
 * never splitting multi-byte Unicode code points (e.g. CJK characters).
 */
export function foldIcsLine(line: string): string {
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

/** Parses a YYYY-MM-DD string into a local calendar Date without UTC offset shifting. */
export function parseDateInputValue(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

/** Formats a local Date into YYYY-MM-DD for HTML date inputs. */
export function formatDateInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Normalizes any local Date (or YYYY-MM-DD string) to the Monday of its ISO week. */
export function normalizeToMonday(input: Date | string): Date {
  const base = typeof input === "string" ? (parseDateInputValue(input) ?? new Date()) : input;
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const jsDay = d.getDay(); // 0 = Sun, 1 = Mon, ...
  const diff = jsDay === 0 ? -6 : 1 - jsDay;
  d.setDate(d.getDate() + diff);
  return d;
}

/** Returns a sensible CUHK-Shenzhen semester Week 1 Monday for the given term. */
export function getDefaultSemesterMonday(
  term: TermFilter | undefined,
  reference: Date = new Date(),
): Date {
  const year = reference.getFullYear();
  if (term === "FALL") return normalizeToMonday(new Date(year, 8, 1));
  if (term === "SPRING") return normalizeToMonday(new Date(year, 0, 12));
  return normalizeToMonday(reference);
}

/** Clamps the recurrence week count to the supported 12–18 semester range. */
export function clampIcsWeeks(weeks: number | undefined): number {
  if (typeof weeks !== "number" || !Number.isFinite(weeks)) return DEFAULT_ICS_WEEKS;
  return Math.max(MIN_ICS_WEEKS, Math.min(MAX_ICS_WEEKS, Math.round(weeks)));
}

function formatLocalDateTime(date: Date, minutes: number): string {
  const safeMinutes = Math.max(0, Math.floor(minutes));
  const dayOffset = Math.floor(safeMinutes / 1440);
  const rem = safeMinutes % 1440;
  const target =
    dayOffset > 0
      ? new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayOffset)
      : date;
  const h = Math.floor(rem / 60);
  const m = rem % 60;
  return `${target.getFullYear()}${pad2(target.getMonth() + 1)}${pad2(target.getDate())}T${pad2(h)}${pad2(m)}00`;
}

function sanitizeIcsTimezone(value: string | undefined): string {
  const cleaned = (value ?? "").replace(/[\r\n;:"\\]/g, "").trim();
  return cleaned || DEFAULT_ICS_TIMEZONE;
}

function formatUtcStamp(date: Date): string {
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`;
}

function resolveSectionType(block: Block, course: Course | undefined): SectionType | "CUSTOM" {
  const matchedSection = course?.sections.find((section) => section.id === block.sectionId);
  if (matchedSection) return matchedSection.type;
  const labelMatch = SECTION_TYPE_RE.exec(block.label);
  if (labelMatch?.[1]) {
    return labelMatch[1].toUpperCase() as SectionType;
  }
  return "CUSTOM";
}

/**
 * Produces a deterministic RFC 5545 UID for a recurring course meeting so re-importing
 * the same semester calendar updates existing events instead of duplicating them.
 */
export function buildDeterministicUid(block: Block, startMonday: Date): string {
  const safeCode =
    block.kind === "personal" ? "personal" : block.code.replace(/[^a-zA-Z0-9._-]/g, "_");
  const safeSection = (block.personalBlockId ?? block.sectionId).replace(/[^a-zA-Z0-9._-]/g, "_");
  const weekTag = `${startMonday.getFullYear()}${pad2(startMonday.getMonth() + 1)}${pad2(startMonday.getDate())}`;
  return `${safeCode}-${safeSection}-d${block.day}-${block.start}-${block.end}-${weekTag}@cuhksz-timetable`;
}

/**
 * Generates an RFC 5545 compliant iCalendar (.ics) string with Asia/Shanghai VTIMEZONE,
 * CRLF line endings, <=75-octet UTF-8-safe folding, and weekly recurring VEVENTs.
 */
export function generateScheduleIcs(
  blocks: readonly Block[],
  courses: CourseLookup,
  options: ScheduleIcsOptions = {},
): string {
  const timezone = sanitizeIcsTimezone(options.timezone);
  const weeks = clampIcsWeeks(options.weeks);
  const stampDate = options.dtStamp ?? new Date();
  const baseMonday = options.semesterStart
    ? normalizeToMonday(options.semesterStart)
    : getDefaultSemesterMonday(options.term, stampDate);
  const calName = options.calendarName?.trim() || "CUHKSZ 选课试排课表";
  const courseByCode: ReadonlyMap<string, Course> = isCourseMap(courses)
    ? courses
    : new Map(courses.map((course) => [course.code, course]));
  const dtStamp = formatUtcStamp(stampDate);

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CUHKSZ Timetable//Export Studio//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
    `X-WR-TIMEZONE:${escapeIcsText(timezone)}`,
  ];

  if (timezone === DEFAULT_ICS_TIMEZONE) {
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
    const isPersonal = block.kind === "personal";
    const course = isPersonal ? undefined : courseByCode.get(block.code);
    const summary = isPersonal
      ? block.code
      : [block.code, course?.name ?? "", `(${block.label})`].filter(Boolean).join(" ");
    const descriptionLines = isPersonal
      ? ["个人时间段"]
      : [
          course?.name ? `Course: ${course.code} ${course.name}` : `Course: ${block.code}`,
          `Type: ${resolveSectionType(block, course)}`,
          `Section: ${block.label}`,
          block.instructor ? `Instructor: ${block.instructor}` : "",
          course ? `Credits: ${course.credits} (${course.school})` : "",
          block.term ? `Term: ${block.term}` : "",
        ].filter(Boolean);

    lines.push(
      "BEGIN:VEVENT",
      `UID:${buildDeterministicUid(block, baseMonday)}`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=${timezone}:${formatLocalDateTime(eventDate, block.start)}`,
      `DTEND;TZID=${timezone}:${formatLocalDateTime(eventDate, block.end)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${byDay};COUNT=${weeks}`,
      `SUMMARY:${escapeIcsText(summary)}`,
    );
    if (block.location.trim() !== "") {
      lines.push(`LOCATION:${escapeIcsText(block.location.trim())}`);
    }
    if (descriptionLines.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcsText(descriptionLines.join("\n"))}`);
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
    .slice(0, 64);
  return `${cleaned || "cuhksz-timetable"}.${ext}`;
}

export function downloadScheduleIcs(
  blocks: readonly Block[],
  courses: CourseLookup,
  options: ScheduleIcsOptions = {},
): string {
  const content = generateScheduleIcs(blocks, courses, options);
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const filename = safeFilename(options.calendarName ?? "cuhksz-timetable", "ics");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
