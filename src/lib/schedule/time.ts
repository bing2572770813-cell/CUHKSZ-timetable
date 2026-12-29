import type { Meeting, TimeInterval } from "./types";

export type ScheduleDay = 1 | 2 | 3 | 4 | 5 | 6;

export const DAY_LABELS: readonly string[] = ["周一", "周二", "周三", "周四", "周五", "周六"];
export const DAYS: readonly ScheduleDay[] = [1, 2, 3, 4, 5, 6];
export const WEEKDAYS: readonly ScheduleDay[] = [1, 2, 3, 4, 5];

/** Half-open minute interval `[start, end)` anchored to a day of week. */
export interface DayInterval extends TimeInterval {
  readonly day: number;
}

/** Items grouped into day buckets 1 (Mon) through 6 (Sat). */
export type DayBuckets<T> = Record<ScheduleDay, T[]>;

export interface BucketByDayOptions<T extends DayInterval> {
  /** Optional predicate; items returning false are excluded. */
  filter?: (item: T) => boolean;
  /** When true, drops intervals whose end is not strictly after start. */
  validOnly?: boolean;
  /** When true, sorts each day bucket by ascending start, then ascending end. */
  sort?: boolean;
}

/** Returns true when `day` is an integer schedule day from 1 (Mon) to 6 (Sat). */
export function isScheduleDay(day: number): day is ScheduleDay {
  return Number.isInteger(day) && day >= 1 && day <= 6;
}

/** Orders half-open intervals by ascending start time, then ascending end time. */
export function compareIntervals(a: TimeInterval, b: TimeInterval): number {
  return a.start - b.start || a.end - b.end;
}

/**
 * Merges overlapping or touching half-open intervals `[start, end)` into sorted, disjoint spans.
 * Drops empty or inverted intervals (`end <= start`) without mutating the input.
 */
export function mergeIntervals(intervals: readonly TimeInterval[]): TimeInterval[] {
  const valid: { start: number; end: number }[] = [];
  for (const iv of intervals) {
    if (iv.end > iv.start) {
      valid.push({ start: iv.start, end: iv.end });
    }
  }
  if (valid.length <= 1) return valid;
  valid.sort(compareIntervals);

  const merged: { start: number; end: number }[] = [valid[0]!];
  for (let i = 1; i < valid.length; i += 1) {
    const next = valid[i]!;
    const last = merged[merged.length - 1]!;
    if (next.start <= last.end) {
      if (next.end > last.end) last.end = next.end;
    } else {
      merged.push(next);
    }
  }
  return merged;
}

/** Sums the positive durations (in minutes) of half-open intervals `[start, end)` without merging. */
export function sumIntervalMinutes(intervals: readonly TimeInterval[]): number {
  let total = 0;
  for (const iv of intervals) {
    if (iv.end > iv.start) {
      total += iv.end - iv.start;
    }
  }
  return total;
}

/** Returns total unique minutes covered by half-open intervals `[start, end)` after merging overlaps. */
export function mergedIntervalMinutes(intervals: readonly TimeInterval[]): number {
  return sumIntervalMinutes(mergeIntervals(intervals));
}

/**
 * Groups day-anchored intervals into buckets for days 1 (Mon) through 6 (Sat).
 * Silently skips items with out-of-range or non-integer days.
 */
export function bucketByDay<T extends DayInterval>(
  items: readonly T[],
  options: BucketByDayOptions<T> = {},
): DayBuckets<T> {
  const { filter, validOnly = false, sort = false } = options;
  const buckets: DayBuckets<T> = {
    1: [],
    2: [],
    3: [],
    4: [],
    5: [],
    6: [],
  };
  for (const item of items) {
    if (!isScheduleDay(item.day)) continue;
    if (validOnly && item.end <= item.start) continue;
    if (filter && !filter(item)) continue;
    buckets[item.day].push(item);
  }
  if (sort) {
    for (const day of DAYS) {
      const list = buckets[day];
      if (list.length > 1) {
        list.sort(compareIntervals);
      }
    }
  }
  return buckets;
}

/** Visible calendar range: 8:30 to 21:30. */
export const DAY_START = 8 * 60 + 30;
export const DAY_END = 21 * 60 + 30;

export function dayLabel(day: number): string {
  return DAY_LABELS[day - 1] ?? "周?";
}

export function formatTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}

export function toInputTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function fromInputTime(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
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
  const trimmed = value.trim();
  const direct = fromInputTime(trimmed);
  if (direct !== null) return direct;
  if (!trimmed.includes(";")) return null;
  for (const part of trimmed.split(";")) {
    const parsed = fromInputTime(part.trim());
    if (parsed !== null) return parsed;
  }
  return null;
}

export function formatRange(start: number, end: number): string {
  return `${formatTime(start)}–${formatTime(end)}`;
}

/** A meeting slot is usable only when its end time is strictly after its start time. */
export function isUsableMeeting(meeting: Meeting): boolean {
  return meeting.start < meeting.end;
}

export function summarizeMeetings(meetings: Meeting[]): string {
  if (meetings.length === 0) return "未设置时间";
  const groups = new Map<string, number[]>();
  for (const m of meetings) {
    const key = formatRange(m.start, m.end);
    const days = groups.get(key) ?? [];
    days.push(m.day);
    groups.set(key, days);
  }
  return Array.from(groups.entries())
    .map(
      ([range, days]) =>
        `${days
          .sort((a, b) => a - b)
          .map(dayLabel)
          .join("/")} ${range}`,
    )
    .join("，");
}
