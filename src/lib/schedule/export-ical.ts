import type { Block, Term, TermFilter } from "./types";

const BYDAY_MAP: Record<number, string> = {
  1: "MO",
  2: "TU",
  3: "WE",
  4: "TH",
  5: "FR",
  6: "SA",
  7: "SU",
};

const DEFAULT_TERM_WEEKS = 15;
const TIMEZONE = "Asia/Shanghai";

export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

export interface IcalExportOptions {
  /** Active term filter used for calendar name and default term start date. */
  term?: TermFilter;
  /** Override the Monday of week 1 (useful for deterministic tests). */
  termStart?: CalendarDate;
  /** Number of weekly recurrences (defaults to 15 weeks). */
  weeks?: number;
  /** Reference timestamp for DTSTAMP and default academic year. */
  now?: Date;
}

/**
 * Escapes special characters in RFC 5545 TEXT values:
 * backslash, semicolon, comma, and line breaks.
 */
export function escapeIcalText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function utf8ByteLength(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  if (code <= 0x7f) return 1;
  if (code <= 0x7ff) return 2;
  if (code <= 0xffff) return 3;
  return 4;
}

/**
 * Folds an RFC 5545 content line at 75 octets using CRLF + single space,
 * without splitting multi-byte UTF-8 characters (e.g. CJK).
 */
export function foldIcalLine(line: string, maxOctets = 75): string {
  const chunks: string[] = [];
  let current = "";
  let bytes = 0;
  let limit = maxOctets;

  for (const char of line) {
    const charBytes = utf8ByteLength(char);
    if (bytes + charBytes > limit && current.length > 0) {
      chunks.push(current);
      current = char;
      bytes = charBytes;
      // Continuation lines start with a single leading space (1 octet).
      limit = maxOctets - 1;
    } else {
      current += char;
      bytes += charBytes;
    }
  }

  if (current.length > 0 || chunks.length === 0) {
    chunks.push(current);
  }

  return chunks.join("\r\n ");
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatLocalDateTime(date: CalendarDate, minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${date.year}${pad2(date.month)}${pad2(date.day)}T${pad2(h)}${pad2(m)}00`;
}

function formatUtcTimestamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

function addDays(date: CalendarDate, offsetDays: number): CalendarDate {
  const utc = new Date(Date.UTC(date.year, date.month - 1, date.day + offsetDays));
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  };
}

function firstMondayOnOrAfter(year: number, month: number, day: number): CalendarDate {
  const utc = new Date(Date.UTC(year, month - 1, day));
  const dow = utc.getUTCDay(); // 0 = Sun, 1 = Mon, ...
  const delta = dow === 1 ? 0 : (8 - dow) % 7;
  return addDays({ year, month, day }, delta);
}

function mondayOfWeek(date: Date): CalendarDate {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dow = utc.getUTCDay();
  const delta = dow === 0 ? -6 : 1 - dow;
  return addDays(
    {
      year: utc.getUTCFullYear(),
      month: utc.getUTCMonth() + 1,
      day: utc.getUTCDate(),
    },
    delta,
  );
}

/**
 * Returns the Monday of week 1 for a standard CUHKSZ term.
 * - FALL: first Monday on or after September 1
 * - SPRING: first Monday on or after February 15
 * - ALL: Monday of the reference week
 */
export function getTermStartMonday(term: TermFilter, referenceDate = new Date()): CalendarDate {
  const year = referenceDate.getUTCFullYear();
  if (term === "FALL") {
    return firstMondayOnOrAfter(year, 9, 1);
  }
  if (term === "SPRING") {
    const springYear = referenceDate.getUTCMonth() >= 8 ? year + 1 : year;
    return firstMondayOnOrAfter(springYear, 2, 15);
  }
  return mondayOfWeek(referenceDate);
}

function termDisplayName(term: Term | TermFilter | undefined): string {
  if (term === "FALL") return "秋季学期";
  if (term === "SPRING") return "春季学期";
  return "";
}

function sanitizeUidPart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, "-");
}

export function icalFilename(term: TermFilter): string {
  if (term === "FALL") return "cuhksz-timetable-fall.ics";
  if (term === "SPRING") return "cuhksz-timetable-spring.ics";
  return "cuhksz-timetable.ics";
}

/**
 * Generates an RFC 5545 iCalendar (.ics) string for the given schedule blocks.
 * Returns null when `blocks` is empty.
 */
export function generateIcal(
  blocks: readonly Block[],
  options: IcalExportOptions = {},
): string | null {
  if (blocks.length === 0) return null;

  const term = options.term ?? "ALL";
  const weeks = Math.max(1, options.weeks ?? DEFAULT_TERM_WEEKS);
  const now = options.now ?? new Date();
  const dtstamp = formatUtcTimestamp(now);
  const termStart = options.termStart ?? getTermStartMonday(term, now);
  const termName = termDisplayName(term);
  const calName = termName ? `CUHKSZ 课表 (${termName})` : "CUHKSZ 课表";

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CUHKSZ Timetable//Course Schedule//CN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcalText(calName)}`,
    `X-WR-TIMEZONE:${TIMEZONE}`,
    "BEGIN:VTIMEZONE",
    `TZID:${TIMEZONE}`,
    `X-LIC-LOCATION:${TIMEZONE}`,
    "BEGIN:STANDARD",
    "TZOFFSETFROM:+0800",
    "TZOFFSETTO:+0800",
    "TZNAME:CST",
    "DTSTART:19700101T000000",
    "END:STANDARD",
    "END:VTIMEZONE",
  ];

  for (const block of blocks) {
    const byday = BYDAY_MAP[block.day];
    if (!byday || block.end <= block.start) continue;

    const eventDate = addDays(termStart, block.day - 1);
    const summary = block.label ? `${block.code} ${block.label}` : block.code;
    const descParts = [
      `课程：${block.code}`,
      block.label ? `班别：${block.label}` : "",
      block.term ? `学期：${termDisplayName(block.term)}` : "",
      block.instructor ? `授课教师：${block.instructor}` : "",
    ].filter(Boolean);

    const uid = `${sanitizeUidPart(block.key)}-${eventDate.year}${pad2(eventDate.month)}${pad2(eventDate.day)}@cuhksz-timetable`;

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`DTSTART;TZID=${TIMEZONE}:${formatLocalDateTime(eventDate, block.start)}`);
    lines.push(`DTEND;TZID=${TIMEZONE}:${formatLocalDateTime(eventDate, block.end)}`);
    lines.push(`RRULE:FREQ=WEEKLY;COUNT=${weeks};BYDAY=${byday}`);
    lines.push(`SUMMARY:${escapeIcalText(summary)}`);
    if (block.location.trim() !== "") {
      lines.push(`LOCATION:${escapeIcalText(block.location.trim())}`);
    }
    if (descParts.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcalText(descParts.join("\n"))}`);
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");

  return `${lines.map((line) => foldIcalLine(line)).join("\r\n")}\r\n`;
}
