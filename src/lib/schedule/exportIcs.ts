import { sanitizeFilenameStem, triggerBlobDownload } from "./exportHelpers";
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
const MAX_ICS_LINE_OCTETS = 75;
const MINUTES_PER_DAY = 1440;
const ICS_ESCAPE_RE = /\\|\r\n|\r|\n|;|,/g;
const UID_SAFE_RE = /[^a-zA-Z0-9._-]/g;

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

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function trimText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Strips RFC 5545 disallowed C0/DEL controls while keeping HTAB/LF/CR for text escaping. */
function stripIllegalIcsControls(value: string): string {
  let out = "";
  let sliceStart = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    const disallowed =
      code === 0x7f || (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d);
    if (disallowed) {
      if (i > sliceStart) out += value.slice(sliceStart, i);
      sliceStart = i + 1;
    }
  }
  if (sliceStart === 0) return value;
  return sliceStart < value.length ? out + value.slice(sliceStart) : out;
}

/** Escapes special characters per RFC 5545 Section 3.3.11 (TEXT) and strips illegal controls. */
export function escapeIcsText(value: string): string {
  if (typeof value !== "string" || value.length === 0) return "";
  return stripIllegalIcsControls(value).replace(ICS_ESCAPE_RE, (token) => {
    switch (token) {
      case "\\":
        return "\\\\";
      case ";":
        return "\\;";
      case ",":
        return "\\,";
      default:
        return "\\n";
    }
  });
}

function codePointUtf8Bytes(codePoint: number): number {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

/**
 * RFC 5545 Section 3.1 line folding at 75 UTF-8 octets using CRLF + single space continuation,
 * never splitting multi-byte Unicode code points (e.g. CJK characters or emoji).
 */
export function foldIcsLine(line: string): string {
  if (typeof line !== "string" || line.length === 0) return "";
  const sanitized =
    line.includes("\r") || line.includes("\n") ? line.replace(/[\r\n]+/g, "") : line;
  if (sanitized.length === 0) return "";

  let totalBytes = 0;
  let needsFold = false;
  for (let i = 0; i < sanitized.length;) {
    const cp = sanitized.codePointAt(i) ?? 0;
    totalBytes += codePointUtf8Bytes(cp);
    if (totalBytes > MAX_ICS_LINE_OCTETS) {
      needsFold = true;
      break;
    }
    i += cp > 0xffff ? 2 : 1;
  }
  if (!needsFold) return sanitized;

  const parts: string[] = [];
  let chunkStart = 0;
  let currentBytes = 0;
  let limit = MAX_ICS_LINE_OCTETS;

  for (let i = 0; i < sanitized.length;) {
    const cp = sanitized.codePointAt(i) ?? 0;
    const step = cp > 0xffff ? 2 : 1;
    const bytes = codePointUtf8Bytes(cp);
    if (currentBytes + bytes > limit && i > chunkStart) {
      parts.push(sanitized.slice(chunkStart, i));
      chunkStart = i;
      currentBytes = bytes;
      limit = MAX_ICS_LINE_OCTETS - 1; // Leading space on continuation line consumes 1 octet.
    } else {
      currentBytes += bytes;
    }
    i += step;
  }
  if (chunkStart < sanitized.length || parts.length === 0) {
    parts.push(sanitized.slice(chunkStart));
  }
  return parts.join("\r\n ");
}

/** Parses a YYYY-MM-DD string into a local calendar Date without UTC offset shifting. */
export function parseDateInputValue(value: string): Date | null {
  if (typeof value !== "string") return null;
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
  const safe = isValidDate(date) ? date : new Date();
  return `${safe.getFullYear()}-${pad2(safe.getMonth() + 1)}-${pad2(safe.getDate())}`;
}

/** Normalizes any local Date (or YYYY-MM-DD string) to the Monday of its ISO week. */
export function normalizeToMonday(input: Date | string): Date {
  const base =
    typeof input === "string"
      ? (parseDateInputValue(input) ?? new Date())
      : isValidDate(input)
        ? input
        : new Date();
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
  const safeRef = isValidDate(reference) ? reference : new Date();
  const year = safeRef.getFullYear();
  if (term === "FALL") return normalizeToMonday(new Date(year, 8, 1));
  if (term === "SPRING") return normalizeToMonday(new Date(year, 0, 12));
  return normalizeToMonday(safeRef);
}

/** Clamps the recurrence week count to the supported 12–18 semester range. */
export function clampIcsWeeks(weeks: number | undefined): number {
  if (typeof weeks !== "number" || !Number.isFinite(weeks)) return DEFAULT_ICS_WEEKS;
  return Math.max(MIN_ICS_WEEKS, Math.min(MAX_ICS_WEEKS, Math.round(weeks)));
}

function formatLocalDateTime(date: Date, minutes: number): string {
  const safeMinutes = Math.max(0, Math.floor(minutes));
  const dayOffset = Math.floor(safeMinutes / MINUTES_PER_DAY);
  const rem = safeMinutes % MINUTES_PER_DAY;
  const target =
    dayOffset > 0
      ? new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayOffset)
      : date;
  const h = Math.floor(rem / 60);
  const m = rem % 60;
  return `${target.getFullYear()}${pad2(target.getMonth() + 1)}${pad2(target.getDate())}T${pad2(h)}${pad2(m)}00`;
}

function sanitizeIcsTimezone(value: string | undefined): string {
  if (typeof value !== "string") return DEFAULT_ICS_TIMEZONE;
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) continue;
    const ch = value[i]!;
    if (ch === ";" || ch === ":" || ch === '"' || ch === "\\" || ch === ",") continue;
    out += ch;
  }
  return out.trim() || DEFAULT_ICS_TIMEZONE;
}

function formatUtcStamp(date: Date): string {
  const safe = isValidDate(date) ? date : new Date();
  return `${safe.getUTCFullYear()}${pad2(safe.getUTCMonth() + 1)}${pad2(safe.getUTCDate())}T${pad2(safe.getUTCHours())}${pad2(safe.getUTCMinutes())}${pad2(safe.getUTCSeconds())}Z`;
}

function resolveSectionType(block: Block, course: Course | undefined): SectionType | "CUSTOM" {
  const sections = Array.isArray(course?.sections) ? course.sections : [];
  const matchedSection = sections.find((section) => section?.id === block.sectionId);
  if (matchedSection) return matchedSection.type;
  const label = trimText(block.label);
  const labelMatch = SECTION_TYPE_RE.exec(label);
  if (labelMatch?.[1]) {
    return labelMatch[1].toUpperCase() as SectionType;
  }
  return "CUSTOM";
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function isValidEventBlock(block: Block | null | undefined): block is Block {
  if (!block || typeof block !== "object") return false;
  if (!Number.isInteger(block.day) || block.day < 1 || block.day > 6) return false;
  if (!Number.isFinite(block.start) || !Number.isFinite(block.end)) return false;
  if (block.start < 0 || block.start >= MINUTES_PER_DAY) return false;
  if (block.end <= block.start || block.end > MINUTES_PER_DAY) return false;
  return true;
}

/**
 * Produces a deterministic RFC 5545 UID for a recurring course meeting so re-importing
 * the same semester calendar updates existing events instead of duplicating them.
 */
export function buildDeterministicUid(block: Block, startMonday: Date): string {
  const safeMonday = isValidDate(startMonday) ? startMonday : normalizeToMonday(new Date());
  const rawCode = block?.kind === "personal" ? "personal" : trimText(block?.code) || "course";
  const rawSection = trimText(block?.personalBlockId) || trimText(block?.sectionId) || "section";
  const safeCode = rawCode.replace(UID_SAFE_RE, "_");
  const safeSection = rawSection.replace(UID_SAFE_RE, "_");
  const day = Number.isFinite(block?.day) ? Math.trunc(block.day) : 0;
  const start = Number.isFinite(block?.start) ? Math.floor(block.start) : 0;
  const end = Number.isFinite(block?.end) ? Math.floor(block.end) : 0;
  const weekTag = `${safeMonday.getFullYear()}${pad2(safeMonday.getMonth() + 1)}${pad2(safeMonday.getDate())}`;
  // Preserve exact ASCII UID format; append a hash suffix only when sanitization could collide.
  const collisionHash =
    rawCode !== safeCode || rawSection !== safeSection
      ? `-${fnv1aHex(`${rawCode}\0${rawSection}\0${trimText(block?.key)}`)}`
      : "";
  return `${safeCode}-${safeSection}-d${day}-${start}-${end}-${weekTag}${collisionHash}@cuhksz-timetable`;
}

function buildCourseLookupMap(
  courses: CourseLookup | null | undefined,
): ReadonlyMap<string, Course> {
  if (!courses) return new Map();
  if (isCourseMap(courses)) return courses;
  const map = new Map<string, Course>();
  if (Array.isArray(courses)) {
    for (const course of courses) {
      if (course && typeof course.code === "string" && course.code.length > 0) {
        map.set(course.code, course);
      }
    }
  }
  return map;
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
  const safeOptions = options ?? {};
  const timezone = sanitizeIcsTimezone(safeOptions.timezone);
  const weeks = clampIcsWeeks(safeOptions.weeks);
  const stampDate = isValidDate(safeOptions.dtStamp) ? safeOptions.dtStamp : new Date();
  const baseMonday = safeOptions.semesterStart
    ? normalizeToMonday(safeOptions.semesterStart)
    : getDefaultSemesterMonday(safeOptions.term, stampDate);
  const calName = trimText(safeOptions.calendarName) || "CUHKSZ 选课试排课表";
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

  const safeBlocks = Array.isArray(blocks) ? blocks : [];
  let courseByCode: ReadonlyMap<string, Course> | null = null;
  const seenUids = new Map<string, number>();

  for (const block of safeBlocks) {
    if (!isValidEventBlock(block)) continue;
    const byDay = ICS_BYDAY[block.day - 1];
    if (!byDay) continue;

    const isPersonal = block.kind === "personal";
    const blockCode = trimText(block.code);
    const blockLabel = trimText(block.label);
    const location = trimText(block.location);
    const instructor = trimText(block.instructor);

    if (!isPersonal && !blockCode && !blockLabel) continue;

    if (!isPersonal && courseByCode === null) {
      courseByCode = buildCourseLookupMap(courses);
    }
    const course = isPersonal ? undefined : courseByCode?.get(blockCode);
    const courseName = trimText(course?.name);
    const courseNote = trimText(course?.note);
    const courseSchool = trimText(course?.school);

    const summary = isPersonal
      ? blockCode || "个人时间段"
      : [blockCode, courseName, blockLabel ? `(${blockLabel})` : ""].filter(Boolean).join(" ");

    const creditsLine =
      course && Number.isFinite(course.credits)
        ? courseSchool
          ? `Credits: ${course.credits} (${courseSchool})`
          : `Credits: ${course.credits}`
        : "";

    const descriptionLines = isPersonal
      ? ["个人时间段", location ? `Location: ${location}` : ""].filter(Boolean)
      : [
          courseName
            ? `Course: ${course?.code ?? blockCode} ${courseName}`
            : `Course: ${blockCode}`,
          `Type: ${resolveSectionType(block, course)}`,
          blockLabel ? `Section: ${blockLabel}` : "",
          instructor ? `Instructor: ${instructor}` : "",
          location ? `Location: ${location}` : "",
          creditsLine,
          block.term ? `Term: ${block.term}` : "",
          courseNote ? `Note: ${courseNote}` : "",
        ].filter(Boolean);

    const eventDate = new Date(
      baseMonday.getFullYear(),
      baseMonday.getMonth(),
      baseMonday.getDate() + (block.day - 1),
    );

    const baseUid = buildDeterministicUid(block, baseMonday);
    const occurrence = (seenUids.get(baseUid) ?? 0) + 1;
    seenUids.set(baseUid, occurrence);
    const uid =
      occurrence === 1
        ? baseUid
        : baseUid.replace("@cuhksz-timetable", `-${occurrence}@cuhksz-timetable`);

    lines.push(
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=${timezone}:${formatLocalDateTime(eventDate, block.start)}`,
      `DTEND;TZID=${timezone}:${formatLocalDateTime(eventDate, block.end)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${byDay};COUNT=${weeks}`,
      `SUMMARY:${escapeIcsText(summary)}`,
    );
    if (location !== "") {
      lines.push(`LOCATION:${escapeIcsText(location)}`);
    }
    if (descriptionLines.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcsText(descriptionLines.join("\n"))}`);
    }
    lines.push(`TRANSP:${block.blocksConflict === false ? "TRANSPARENT" : "OPAQUE"}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

function safeFilename(name: string, ext: string): string {
  const stem = sanitizeFilenameStem(name, "cuhksz-timetable", 64);
  return `${stem}.${ext}`;
}

export function downloadScheduleIcs(
  blocks: readonly Block[],
  courses: CourseLookup,
  options: ScheduleIcsOptions = {},
): string {
  const content = generateScheduleIcs(blocks, courses, options);
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const filename = safeFilename(options.calendarName ?? "cuhksz-timetable", "ics");
  triggerBlobDownload(blob, filename);
  return filename;
}
