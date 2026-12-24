import { dayLabel, DAYS, WEEKDAYS } from "./time";
import type { Block } from "./types";

/** Standard CUHK-Shenzhen passing interval between consecutive periods is 10 minutes. */
export const DEFAULT_MAX_GAP_MINUTES = 15;
/** Warn when a student has 3+ consecutive classes or >= 180 min without a break. */
export const DEFAULT_WARNING_STREAK_COUNT = 3;
export const DEFAULT_WARNING_STREAK_MINUTES = 180;

/** Returns weekdays (Mon–Fri) that have zero valid scheduled class blocks. */
export function computeFreeWeekdays(blocks: readonly Block[]): number[] {
  const activeWeekdays = new Set<number>();
  for (const block of blocks) {
    if (block.day >= 1 && block.day <= 5 && block.end > block.start) {
      activeWeekdays.add(block.day);
    }
  }
  return WEEKDAYS.filter((day) => !activeWeekdays.has(day));
}

export interface DayLoad {
  day: number;
  dayLabel: string;
  /** Unique class minutes on this day (overlapping blocks are merged so time is not double-counted). */
  minutes: number;
  hours: number;
  blockCount: number;
  earliestStart: number | null;
  latestEnd: number | null;
}

export interface BackToBackStreak {
  day: number;
  dayLabel: string;
  /** Number of consecutive class blocks in this streak. */
  count: number;
  start: number;
  end: number;
  durationMinutes: number;
  courses: string[];
}

export interface ScheduleInsights {
  totalMinutes: number;
  totalHours: number;
  activeDays: number[];
  /** Weekdays (Mon–Fri) with zero scheduled classes. */
  freeDays: number[];
  busiestDay: {
    day: number;
    dayLabel: string;
    minutes: number;
    hours: number;
    blockCount: number;
  } | null;
  earliestStart: number | null;
  latestEnd: number | null;
  /** All sequences of 2+ consecutive classes separated by <= maxGapMinutes. */
  backToBackStreaks: BackToBackStreak[];
  /** High-intensity streaks (3+ consecutive classes or >= 3h straight). */
  streakWarnings: BackToBackStreak[];
  dailyLoads: DayLoad[];
}

export interface ScheduleInsightsOptions {
  maxGapMinutes?: number;
  warningStreakCount?: number;
  warningStreakMinutes?: number;
}

function roundHours(minutes: number): number {
  return Math.round((minutes / 60) * 10) / 10;
}

function mergeIntervalsMinutes(blocks: readonly Block[]): number {
  if (blocks.length === 0) return 0;
  const sorted = [...blocks].sort((a, b) => a.start - b.start || a.end - b.end);
  let total = 0;
  let curStart = sorted[0]!.start;
  let curEnd = sorted[0]!.end;
  for (let i = 1; i < sorted.length; i += 1) {
    const next = sorted[i]!;
    if (next.start <= curEnd) {
      if (next.end > curEnd) curEnd = next.end;
    } else {
      total += curEnd - curStart;
      curStart = next.start;
      curEnd = next.end;
    }
  }
  total += curEnd - curStart;
  return total;
}

function detectDayStreaks(
  day: number,
  sortedDayBlocks: readonly Block[],
  maxGapMinutes: number,
): BackToBackStreak[] {
  if (sortedDayBlocks.length < 2) return [];
  const streaks: BackToBackStreak[] = [];

  let run: Block[] = [sortedDayBlocks[0]!];
  let runEnd = sortedDayBlocks[0]!.end;

  const flush = () => {
    if (run.length < 2) return;
    const start = run[0]!.start;
    const end = runEnd;
    const courses = Array.from(new Set(run.map((b) => b.code)));
    streaks.push({
      day,
      dayLabel: dayLabel(day),
      count: run.length,
      start,
      end,
      durationMinutes: end - start,
      courses,
    });
  };

  for (let i = 1; i < sortedDayBlocks.length; i += 1) {
    const next = sortedDayBlocks[i]!;
    const gap = next.start - runEnd;
    if (gap <= maxGapMinutes) {
      run.push(next);
      if (next.end > runEnd) runEnd = next.end;
    } else {
      flush();
      run = [next];
      runEnd = next.end;
    }
  }
  flush();

  return streaks;
}

/**
 * Computes weekly schedule load insights from resolved calendar blocks.
 * Pure function with zero DOM or external dependencies.
 */
export function computeScheduleInsights(
  blocks: readonly Block[],
  options: ScheduleInsightsOptions = {},
): ScheduleInsights {
  const maxGapMinutes = options.maxGapMinutes ?? DEFAULT_MAX_GAP_MINUTES;
  const warningStreakCount = options.warningStreakCount ?? DEFAULT_WARNING_STREAK_COUNT;
  const warningStreakMinutes = options.warningStreakMinutes ?? DEFAULT_WARNING_STREAK_MINUTES;

  const byDay = new Map<number, Block[]>();
  for (const day of DAYS) byDay.set(day, []);

  for (const block of blocks) {
    if (block.day < 1 || block.day > 6 || block.end <= block.start) continue;
    byDay.get(block.day)!.push(block);
  }

  const dailyLoads: DayLoad[] = [];
  const activeDays: number[] = [];
  const backToBackStreaks: BackToBackStreak[] = [];
  let totalMinutes = 0;
  let earliestStart: number | null = null;
  let latestEnd: number | null = null;
  let busiestDay: ScheduleInsights["busiestDay"] = null;

  for (const day of DAYS) {
    const dayBlocks = byDay.get(day)!;
    dayBlocks.sort((a, b) => a.start - b.start || a.end - b.end);

    if (dayBlocks.length === 0) {
      dailyLoads.push({
        day,
        dayLabel: dayLabel(day),
        minutes: 0,
        hours: 0,
        blockCount: 0,
        earliestStart: null,
        latestEnd: null,
      });
      continue;
    }

    activeDays.push(day);
    const minutes = mergeIntervalsMinutes(dayBlocks);
    const hours = roundHours(minutes);
    const dayEarliest = dayBlocks[0]!.start;
    const dayLatest = dayBlocks.reduce((max, b) => Math.max(max, b.end), dayBlocks[0]!.end);

    totalMinutes += minutes;
    if (earliestStart === null || dayEarliest < earliestStart) earliestStart = dayEarliest;
    if (latestEnd === null || dayLatest > latestEnd) latestEnd = dayLatest;

    const load: DayLoad = {
      day,
      dayLabel: dayLabel(day),
      minutes,
      hours,
      blockCount: dayBlocks.length,
      earliestStart: dayEarliest,
      latestEnd: dayLatest,
    };
    dailyLoads.push(load);

    if (
      !busiestDay ||
      minutes > busiestDay.minutes ||
      (minutes === busiestDay.minutes && dayBlocks.length > busiestDay.blockCount)
    ) {
      busiestDay = {
        day,
        dayLabel: load.dayLabel,
        minutes,
        hours,
        blockCount: dayBlocks.length,
      };
    }

    backToBackStreaks.push(...detectDayStreaks(day, dayBlocks, maxGapMinutes));
  }

  backToBackStreaks.sort(
    (a, b) =>
      b.count - a.count ||
      b.durationMinutes - a.durationMinutes ||
      a.day - b.day ||
      a.start - b.start,
  );

  const streakWarnings = backToBackStreaks.filter(
    (streak) =>
      streak.count >= warningStreakCount || streak.durationMinutes >= warningStreakMinutes,
  );

  const freeDays = computeFreeWeekdays(blocks);

  return {
    totalMinutes,
    totalHours: roundHours(totalMinutes),
    activeDays,
    freeDays,
    busiestDay,
    earliestStart,
    latestEnd,
    backToBackStreaks,
    streakWarnings,
    dailyLoads,
  };
}
