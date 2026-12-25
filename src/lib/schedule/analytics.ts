import { dayLabel, DAYS, WEEKDAYS } from "./time";
import { isCourseMap, type Block, type Course, type CourseLookup, type Selection } from "./types";

const MIN_DAY = 1;
const MAX_DAY = 6;
const MINUTES_PER_DAY = 24 * 60;
const MORNING_END = 12 * 60;
const EVENING_START = 18 * 60;

/** Standard CUHK-Shenzhen passing interval between consecutive periods is 10 minutes. */
export const DEFAULT_MAX_GAP_MINUTES = 15;
/** Warn when a student has 3+ consecutive classes or >= 180 min without a break. */
export const DEFAULT_WARNING_STREAK_COUNT = 3;
export const DEFAULT_WARNING_STREAK_MINUTES = 180;

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function isValidDay(day: unknown): day is number {
  return typeof day === "number" && Number.isInteger(day) && day >= MIN_DAY && day <= MAX_DAY;
}

function isValidBlock(block: unknown): block is Block {
  if (!block || typeof block !== "object") return false;
  const candidate = block as Partial<Block>;
  return (
    isValidDay(candidate.day) &&
    typeof candidate.start === "number" &&
    typeof candidate.end === "number" &&
    Number.isFinite(candidate.start) &&
    Number.isFinite(candidate.end) &&
    candidate.start >= 0 &&
    candidate.end <= MINUTES_PER_DAY &&
    candidate.start < candidate.end
  );
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareBlocks(a: Block, b: Block): number {
  const keyA = typeof a.key === "string" ? a.key : "";
  const keyB = typeof b.key === "string" ? b.key : "";
  return a.start - b.start || a.end - b.end || compareStrings(keyA, keyB);
}

function roundHours(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return normalizeZero(Math.round((minutes / 60) * 10) / 10);
}

function roundRatio(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0 || part <= 0) return 0;
  return normalizeZero(Math.round((part / total) * 1000) / 1000);
}

function overlapMinutes(start: number, end: number, boundStart: number, boundEnd: number): number {
  const lo = Math.max(start, boundStart);
  const hi = Math.min(end, boundEnd);
  return hi > lo ? hi - lo : 0;
}

function toCourseMap(courses: CourseLookup | null | undefined): ReadonlyMap<string, Course> | null {
  if (!courses) return null;
  if (isCourseMap(courses)) return courses;
  if (!Array.isArray(courses)) return null;
  const map = new Map<string, Course>();
  for (let i = 0; i < courses.length; i += 1) {
    const course = courses[i];
    if (course && typeof course === "object" && typeof course.code === "string") {
      map.set(course.code, course);
    }
  }
  return map;
}

function safeCourseCredits(course: Course | undefined): number {
  if (!course || typeof course.credits !== "number") return 0;
  if (!Number.isFinite(course.credits) || course.credits <= 0) return 0;
  return course.credits;
}

/** Returns weekdays (Mon–Fri) that have zero valid scheduled class blocks. */
export function computeFreeWeekdays(blocks: readonly Block[]): number[] {
  if (!Array.isArray(blocks) || blocks.length === 0) return [...WEEKDAYS];

  const activeWeekdays = new Set<number>();
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (isValidBlock(block) && block.day >= 1 && block.day <= 5) {
      activeWeekdays.add(block.day);
    }
  }
  return WEEKDAYS.filter((day) => !activeWeekdays.has(day));
}

/**
 * Sums finite non-negative credits for unique selected courses.
 * Hidden selections are excluded by default unless `includeHidden` is true.
 */
export function computeCreditTotal(
  selections: readonly Selection[] | null | undefined,
  courses: CourseLookup | null | undefined,
  options: { includeHidden?: boolean } = {},
): number {
  if (!Array.isArray(selections) || selections.length === 0) return 0;
  const courseMap = toCourseMap(courses);
  if (!courseMap || courseMap.size === 0) return 0;

  const includeHidden = options?.includeHidden === true;
  const seenCodes = new Set<string>();
  let total = 0;

  for (let i = 0; i < selections.length; i += 1) {
    const sel = selections[i];
    if (!sel || typeof sel !== "object" || typeof sel.code !== "string" || sel.code.length === 0) {
      continue;
    }
    if (!includeHidden && sel.hidden === true) continue;
    if (seenCodes.has(sel.code)) continue;
    seenCodes.add(sel.code);
    total += safeCourseCredits(courseMap.get(sel.code));
  }

  return normalizeZero(Math.round(total * 100) / 100);
}

export interface DaySummary {
  day: number;
  dayLabel: string;
  minutes: number;
  hours: number;
  blockCount: number;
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
  /** Idle minutes between merged non-overlapping intervals on this day. */
  gapMinutes: number;
  /** Number of idle gaps between merged non-overlapping intervals on this day. */
  gapCount: number;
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

export interface TimeOfDayBalance {
  /** Unique scheduled minutes before 12:00. */
  morningMinutes: number;
  /** Unique scheduled minutes between 12:00 and 18:00. */
  afternoonMinutes: number;
  /** Unique scheduled minutes at or after 18:00. */
  eveningMinutes: number;
  morningRatio: number;
  afternoonRatio: number;
  eveningRatio: number;
}

export interface ScheduleInsights {
  totalMinutes: number;
  totalHours: number;
  activeDays: number[];
  /** Weekdays (Mon–Fri) with zero scheduled classes. */
  freeDays: number[];
  busiestDay: DaySummary | null;
  /** Active day with the fewest unique scheduled minutes (tie-broken by fewer blocks, earlier day). */
  lightestDay: DaySummary | null;
  earliestStart: number | null;
  latestEnd: number | null;
  /** Total idle minutes between merged non-overlapping intervals across all active days. */
  totalGapMinutes: number;
  /** Total count of idle gaps between merged intervals across all active days. */
  totalGapCount: number;
  /** All sequences of 2+ consecutive classes separated by <= maxGapMinutes. */
  backToBackStreaks: BackToBackStreak[];
  /** High-intensity streaks (3+ consecutive classes or >= 3h straight). */
  streakWarnings: BackToBackStreak[];
  /** Longest continuous back-to-back streak by durationMinutes (tie-broken by count, day, start). */
  longestStreak: BackToBackStreak | null;
  timeOfDay: TimeOfDayBalance;
  /** Sum of finite non-negative credits when courses/selections are provided in options; 0 otherwise. */
  totalCredits: number;
  personalBlockCount: number;
  courseBlockCount: number;
  dailyLoads: DayLoad[];
}

export interface ScheduleInsightsOptions {
  maxGapMinutes?: number;
  warningStreakCount?: number;
  warningStreakMinutes?: number;
  courses?: CourseLookup;
  selections?: readonly Selection[];
  includeHidden?: boolean;
}

function resolveThreshold(
  value: number | undefined,
  fallback: number,
  minInclusive: number,
): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= minInclusive) {
    return value;
  }
  return fallback;
}

function isLongerStreak(candidate: BackToBackStreak, current: BackToBackStreak | null): boolean {
  if (!current) return true;
  if (candidate.durationMinutes !== current.durationMinutes) {
    return candidate.durationMinutes > current.durationMinutes;
  }
  if (candidate.count !== current.count) return candidate.count > current.count;
  if (candidate.day !== current.day) return candidate.day < current.day;
  return candidate.start < current.start;
}

/**
 * Computes weekly schedule load insights from resolved calendar blocks in a single sweep per day.
 * Pure function with zero DOM or external dependencies and zero input mutation.
 */
export function computeScheduleInsights(
  blocks: readonly Block[],
  options: ScheduleInsightsOptions = {},
): ScheduleInsights {
  const safeOptions = options && typeof options === "object" ? options : {};
  const maxGapMinutes = resolveThreshold(safeOptions.maxGapMinutes, DEFAULT_MAX_GAP_MINUTES, 0);
  const warningStreakCount = resolveThreshold(
    safeOptions.warningStreakCount,
    DEFAULT_WARNING_STREAK_COUNT,
    2,
  );
  const warningStreakMinutes = resolveThreshold(
    safeOptions.warningStreakMinutes,
    DEFAULT_WARNING_STREAK_MINUTES,
    1,
  );

  const includeHidden = safeOptions.includeHidden === true;
  let hiddenCodes: Set<string> | null = null;
  if (!includeHidden && Array.isArray(safeOptions.selections)) {
    for (let i = 0; i < safeOptions.selections.length; i += 1) {
      const sel = safeOptions.selections[i];
      if (sel && typeof sel === "object" && sel.hidden === true && typeof sel.code === "string") {
        if (!hiddenCodes) hiddenCodes = new Set<string>();
        hiddenCodes.add(sel.code);
      }
    }
  }

  const byDay: Block[][] = [[], [], [], [], [], [], []];
  const seenKeys = new Set<string>();
  const seenCourseCodes = new Set<string>();
  let personalBlockCount = 0;
  let courseBlockCount = 0;

  if (Array.isArray(blocks)) {
    for (let i = 0; i < blocks.length; i += 1) {
      const block = blocks[i];
      if (!isValidBlock(block)) continue;
      if (typeof block.key === "string" && block.key.length > 0) {
        if (seenKeys.has(block.key)) continue;
        seenKeys.add(block.key);
      }
      const isPersonal = block.kind === "personal";
      if (
        !isPersonal &&
        hiddenCodes &&
        typeof block.code === "string" &&
        hiddenCodes.has(block.code)
      ) {
        continue;
      }
      byDay[block.day]!.push(block);
      if (isPersonal) {
        personalBlockCount += 1;
      } else {
        courseBlockCount += 1;
        if (typeof block.code === "string" && block.code.length > 0) {
          seenCourseCodes.add(block.code);
        }
      }
    }
  }

  const dailyLoads: DayLoad[] = [];
  const activeDays: number[] = [];
  const freeDays: number[] = [];
  const backToBackStreaks: BackToBackStreak[] = [];
  let totalMinutes = 0;
  let totalGapMinutes = 0;
  let totalGapCount = 0;
  let morningMinutes = 0;
  let afternoonMinutes = 0;
  let eveningMinutes = 0;
  let earliestStart: number | null = null;
  let latestEnd: number | null = null;
  let busiestDay: DaySummary | null = null;
  let lightestDay: DaySummary | null = null;
  let longestStreak: BackToBackStreak | null = null;

  for (let d = 0; d < DAYS.length; d += 1) {
    const day = DAYS[d]!;
    const label = dayLabel(day);
    const dayBlocks = byDay[day]!;

    if (dayBlocks.length === 0) {
      if (day <= 5) freeDays.push(day);
      dailyLoads.push({
        day,
        dayLabel: label,
        minutes: 0,
        hours: 0,
        blockCount: 0,
        earliestStart: null,
        latestEnd: null,
        gapMinutes: 0,
        gapCount: 0,
      });
      continue;
    }

    activeDays.push(day);
    if (dayBlocks.length > 1) {
      dayBlocks.sort(compareBlocks);
    }

    const first = dayBlocks[0]!;
    let mergedStart = first.start;
    let mergedEnd = first.end;
    let dayMinutes = 0;
    let dayGapMinutes = 0;
    let dayGapCount = 0;

    let runStart = first.start;
    let runEnd = first.end;
    let runCount = 1;
    let runCourseSet = new Set<string>();
    if (typeof first.code === "string" && first.code.length > 0) {
      runCourseSet.add(first.code);
    }

    const commitInterval = (start: number, end: number) => {
      dayMinutes += end - start;
      morningMinutes += overlapMinutes(start, end, 0, MORNING_END);
      afternoonMinutes += overlapMinutes(start, end, MORNING_END, EVENING_START);
      eveningMinutes += overlapMinutes(start, end, EVENING_START, MINUTES_PER_DAY);
    };

    const flushStreak = () => {
      if (runCount < 2) return;
      const streak: BackToBackStreak = {
        day,
        dayLabel: label,
        count: runCount,
        start: normalizeZero(runStart),
        end: normalizeZero(runEnd),
        durationMinutes: normalizeZero(runEnd - runStart),
        courses: Array.from(runCourseSet),
      };
      backToBackStreaks.push(streak);
      if (isLongerStreak(streak, longestStreak)) {
        longestStreak = streak;
      }
    };

    for (let i = 1; i < dayBlocks.length; i += 1) {
      const next = dayBlocks[i]!;

      // Merged interval & gap accumulation
      if (next.start <= mergedEnd) {
        if (next.end > mergedEnd) mergedEnd = next.end;
      } else {
        commitInterval(mergedStart, mergedEnd);
        dayGapMinutes += next.start - mergedEnd;
        dayGapCount += 1;
        mergedStart = next.start;
        mergedEnd = next.end;
      }

      // Back-to-back streak accumulation
      if (next.start - runEnd <= maxGapMinutes) {
        runCount += 1;
        if (typeof next.code === "string" && next.code.length > 0) {
          runCourseSet.add(next.code);
        }
        if (next.end > runEnd) runEnd = next.end;
      } else {
        flushStreak();
        runStart = next.start;
        runEnd = next.end;
        runCount = 1;
        runCourseSet = new Set<string>();
        if (typeof next.code === "string" && next.code.length > 0) {
          runCourseSet.add(next.code);
        }
      }
    }

    commitInterval(mergedStart, mergedEnd);
    flushStreak();

    const dayEarliest = normalizeZero(first.start);
    const dayLatest = normalizeZero(mergedEnd);
    const hours = roundHours(dayMinutes);
    dayMinutes = normalizeZero(dayMinutes);
    dayGapMinutes = normalizeZero(dayGapMinutes);

    totalMinutes += dayMinutes;
    totalGapMinutes += dayGapMinutes;
    totalGapCount += dayGapCount;
    if (earliestStart === null || dayEarliest < earliestStart) earliestStart = dayEarliest;
    if (latestEnd === null || dayLatest > latestEnd) latestEnd = dayLatest;

    dailyLoads.push({
      day,
      dayLabel: label,
      minutes: dayMinutes,
      hours,
      blockCount: dayBlocks.length,
      earliestStart: dayEarliest,
      latestEnd: dayLatest,
      gapMinutes: dayGapMinutes,
      gapCount: dayGapCount,
    });

    if (
      !busiestDay ||
      dayMinutes > busiestDay.minutes ||
      (dayMinutes === busiestDay.minutes && dayBlocks.length > busiestDay.blockCount)
    ) {
      busiestDay = {
        day,
        dayLabel: label,
        minutes: dayMinutes,
        hours,
        blockCount: dayBlocks.length,
      };
    }

    if (
      !lightestDay ||
      dayMinutes < lightestDay.minutes ||
      (dayMinutes === lightestDay.minutes && dayBlocks.length < lightestDay.blockCount)
    ) {
      lightestDay = {
        day,
        dayLabel: label,
        minutes: dayMinutes,
        hours,
        blockCount: dayBlocks.length,
      };
    }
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

  let totalCredits = 0;
  if (safeOptions.courses) {
    if (Array.isArray(safeOptions.selections)) {
      totalCredits = computeCreditTotal(safeOptions.selections, safeOptions.courses, {
        includeHidden,
      });
    } else {
      const courseMap = toCourseMap(safeOptions.courses);
      if (courseMap && courseMap.size > 0) {
        let sum = 0;
        for (const code of seenCourseCodes) {
          sum += safeCourseCredits(courseMap.get(code));
        }
        totalCredits = normalizeZero(Math.round(sum * 100) / 100);
      }
    }
  }

  totalMinutes = normalizeZero(totalMinutes);
  totalGapMinutes = normalizeZero(totalGapMinutes);
  morningMinutes = normalizeZero(morningMinutes);
  afternoonMinutes = normalizeZero(afternoonMinutes);
  eveningMinutes = normalizeZero(eveningMinutes);

  return {
    totalMinutes,
    totalHours: roundHours(totalMinutes),
    activeDays,
    freeDays,
    busiestDay,
    lightestDay,
    earliestStart,
    latestEnd,
    totalGapMinutes,
    totalGapCount,
    backToBackStreaks,
    streakWarnings,
    longestStreak,
    timeOfDay: {
      morningMinutes,
      afternoonMinutes,
      eveningMinutes,
      morningRatio: roundRatio(morningMinutes, totalMinutes),
      afternoonRatio: roundRatio(afternoonMinutes, totalMinutes),
      eveningRatio: roundRatio(eveningMinutes, totalMinutes),
    },
    totalCredits,
    personalBlockCount,
    courseBlockCount,
    dailyLoads,
  };
}
