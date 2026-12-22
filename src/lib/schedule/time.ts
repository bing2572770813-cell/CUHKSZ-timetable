import type { Meeting } from "./types";

export const DAY_LABELS: readonly string[] = ["周一", "周二", "周三", "周四", "周五", "周六"];
export const DAYS: readonly number[] = [1, 2, 3, 4, 5, 6];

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
  const valid = meetings.filter(
    (m) => Number.isInteger(m.day) && m.day >= 1 && m.day <= 6 && m.start >= 0 && m.end > m.start,
  );
  if (valid.length === 0) return "未设置时间";
  const groups = new Map<string, number[]>();
  for (const m of valid) {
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
