import type { Meeting } from "./types";

export const DAY_LABELS: readonly string[] = ["周一", "周二", "周三", "周四", "周五", "周六"];
export const DAYS: readonly number[] = [1, 2, 3, 4, 5, 6];
export const WEEKDAYS: readonly number[] = [1, 2, 3, 4, 5];

export const MINUTES_PER_DAY = 24 * 60;

/** Visible calendar range: 8:30 to 21:30. */
export const DAY_START = 8 * 60 + 30;
export const DAY_END = 21 * 60 + 30;

const INPUT_TIME_RE = /^(\d{1,2}):(\d{2})$/;

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/**
 * Clamps a minute value to an integer within [min, max] (default [0, 1440]).
 * Maps NaN and -Infinity to the lower bound, +Infinity to the upper bound,
 * normalizes -0 to 0, and swaps reversed bounds.
 */
export function clampMinutes(minutes: number, min = 0, max = MINUTES_PER_DAY): number {
  const safeMin = Number.isFinite(min) ? Math.floor(min) : 0;
  const safeMax = Number.isFinite(max) ? Math.floor(max) : MINUTES_PER_DAY;
  const lo = safeMin <= safeMax ? safeMin : safeMax;
  const hi = safeMin <= safeMax ? safeMax : safeMin;

  if (Number.isNaN(minutes) || minutes === -Infinity) return normalizeZero(lo);
  if (minutes === Infinity) return normalizeZero(hi);

  const floored = Math.floor(minutes);
  if (floored <= lo) return normalizeZero(lo);
  if (floored >= hi) return normalizeZero(hi);
  return normalizeZero(floored);
}

/** Returns the positive duration of [start, end) in minutes, or 0 for reversed or non-finite bounds. */
export function intervalDuration(start: number, end: number): number {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return normalizeZero(end - start);
}

/** Returns true iff both half-open intervals [aStart, aEnd) and [bStart, bEnd) are finite, non-empty, and intersect. */
export function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  if (
    !Number.isFinite(aStart) ||
    !Number.isFinite(aEnd) ||
    !Number.isFinite(bStart) ||
    !Number.isFinite(bEnd)
  ) {
    return false;
  }
  if (aStart >= aEnd || bStart >= bEnd) return false;
  return aStart < bEnd && bStart < aEnd;
}

export function dayLabel(day: number): string {
  if (!Number.isInteger(day) || day < 1 || day > DAY_LABELS.length) return "周?";
  return DAY_LABELS[day - 1] ?? "周?";
}

export function formatTime(minutes: number): string {
  const total = clampMinutes(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}

export function toInputTime(minutes: number): string {
  const total = clampMinutes(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function fromInputTime(value: string): number | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = INPUT_TIME_RE.exec(trimmed);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

/**
 * Parses a time string from the course catalog, including semicolon-separated strings
 * like "8:30;19" produced when multiple meeting rows were concatenated during scraping.
 */
export function parseCatalogTime(value: string): number | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const direct = fromInputTime(trimmed);
  if (direct !== null) return direct;
  if (!trimmed.includes(";")) return null;
  for (const part of trimmed.split(";")) {
    const parsed = fromInputTime(part);
    if (parsed !== null) return parsed;
  }
  return null;
}

export function formatRange(start: number, end: number): string {
  return `${formatTime(start)}–${formatTime(end)}`;
}

/** A meeting slot is usable only when start and end are finite minutes within [0, 1440] with start < end. */
export function isUsableMeeting(meeting: Meeting): boolean {
  if (!meeting || typeof meeting !== "object") return false;
  const { start, end } = meeting;
  return (
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    start >= 0 &&
    end <= MINUTES_PER_DAY &&
    start < end
  );
}

function compareDayNumbers(a: number, b: number): number {
  const aFinite = Number.isFinite(a);
  const bFinite = Number.isFinite(b);
  if (aFinite && bFinite) return a - b;
  if (aFinite) return -1;
  if (bFinite) return 1;
  return 0;
}

export function summarizeMeetings(meetings: readonly Meeting[]): string {
  if (!Array.isArray(meetings) || meetings.length === 0) return "未设置时间";
  const groups = new Map<string, number[]>();
  for (let i = 0; i < meetings.length; i += 1) {
    const m = meetings[i];
    if (!m || typeof m !== "object" || !Number.isFinite(m.start) || !Number.isFinite(m.end)) {
      continue;
    }
    const key = formatRange(m.start, m.end);
    const days = groups.get(key);
    if (days) {
      days.push(m.day);
    } else {
      groups.set(key, [m.day]);
    }
  }
  if (groups.size === 0) return "未设置时间";

  const parts: string[] = [];
  for (const [range, days] of groups) {
    days.sort(compareDayNumbers);
    parts.push(`${days.map(dayLabel).join("/")} ${range}`);
  }
  return parts.join("，");
}
