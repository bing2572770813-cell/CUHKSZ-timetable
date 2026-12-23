import { matchesCourseInstructor } from "./catalog";
import {
  blocksForTerm,
  fittingPicks,
  getExcludedCodes,
  getMeetings,
  groupMeetingsByDay,
  hasUsableTime as stateHasUsableTime,
  resolveBlocks,
} from "./state";
import { isUsableMeeting } from "./time";
import {
  TIME_SLOT_BIT,
  type Course,
  type CourseIndexEntry,
  type CourseLookup,
  type Meeting,
  type PlanState,
  type Section,
  type SectionType,
  type Term,
  type TermFilter,
} from "./types";

export { isUsableMeeting };

export const ALL_FILTER = "全部";

export type LevelFilter = "ALL" | "UG" | "PG";

export type TimeSlotId = "ALL" | "MORNING" | "AFTERNOON" | "EVENING";

export interface TimeSlotOption {
  id: TimeSlotId;
  label: string;
  hint: string;
  startMin: number;
  endMin: number;
}

export const TIME_SLOT_OPTIONS: readonly TimeSlotOption[] = [
  { id: "ALL", label: "不限时段", hint: "", startMin: 0, endMin: 24 * 60 },
  { id: "MORNING", label: "上午", hint: "08:00-12:30", startMin: 8 * 60, endMin: 12 * 60 + 30 },
  { id: "AFTERNOON", label: "下午", hint: "12:30-18:00", startMin: 12 * 60 + 30, endMin: 18 * 60 },
  { id: "EVENING", label: "晚间", hint: "18:00后", startMin: 18 * 60, endMin: 24 * 60 },
];

/** Why a course can or cannot join the current timetable; drives both the badge and the filter. */
export type FitStatus = "selected" | "no-time" | "excluded" | "clash" | "fit";

export interface CourseFit {
  status: FitStatus;
  picks: Partial<Record<SectionType, string>> | null;
}

export interface CourseFilterCriteria {
  school: string;
  keyword: string;
  onlyAvailableNoConflict: boolean;
  selectedDays: readonly number[];
  selectedTimeSlot: TimeSlotId;
}

export function formatTerm(term: Term): string {
  return term === "FALL" ? "秋季" : "春季";
}

export function optionalTermLabel(term: TermFilter): string | undefined {
  return term === "ALL" ? undefined : formatTerm(term);
}

/** Without a single section that has real times there is nothing to check against the timetable. */
export function hasUsableTime(course: Course): boolean {
  return course.sections.some((section) => section.meetings.some(isUsableMeeting));
}

/**
 * Picks the representative LEC section for course list summaries:
 * prefers the fitting LEC pick, falls back to the first LEC with usable times, then any LEC.
 */
export function pickSummaryLecture(course: Course, fit?: CourseFit): Section | undefined {
  return (
    course.sections.find((s) => s.id === fit?.picks?.LEC) ??
    course.sections.find((s) => s.type === "LEC" && s.meetings.some(isUsableMeeting)) ??
    course.sections.find((s) => s.type === "LEC")
  );
}

/**
 * Occupied meeting slots for the current timetable in the given term view.
 * Narrowing to `term` ensures e.g. SPRING sections do not block adding courses in FALL view.
 */
export function occupiedMeetingsForTerm(
  state: PlanState,
  courses: CourseLookup,
  term: TermFilter,
  indexByCode?: ReadonlyMap<string, CourseIndexEntry>,
): Meeting[] {
  return blocksForTerm(resolveBlocks(state, courses, indexByCode), term).map((block) => ({
    day: block.day,
    start: block.start,
    end: block.end,
    location: block.location,
  }));
}

/** Course codes mutually excluded by any currently selected course (either direction). */
export function excludedCodesForSelection(
  selectedCodes: readonly string[],
  courses: readonly Course[],
): Set<string> {
  const blocked = new Set<string>();
  if (selectedCodes.length === 0) return blocked;
  const selected = new Set(selectedCodes);
  for (const course of courses) {
    if (course.exclusions.some((code) => selected.has(code))) {
      blocked.add(course.code);
    }
    if (selected.has(course.code)) {
      for (const other of course.exclusions) blocked.add(other);
    }
  }
  return blocked;
}

export function filterCoursesByTermAndLevel(
  courses: readonly Course[],
  term: TermFilter,
  level: LevelFilter,
): Course[] {
  return courses.filter((course) => {
    const matchesTerm = term === "ALL" || course.terms.includes(term);
    const matchesLevel = level === "ALL" || course.level === level;
    return matchesTerm && matchesLevel;
  });
}

export interface EvaluateCourseFitsOptions {
  byCode?: ReadonlyMap<string, Course>;
  indexByCode?: ReadonlyMap<string, CourseIndexEntry>;
  exclusionIndex?: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * Evaluates whether each course can join the current timetable without time conflicts or exclusions.
 * Returns both the display status and the fitting section picks when available.
 */
export function evaluateCourseFits(
  courses: readonly Course[],
  allCourses: readonly Course[],
  state: PlanState,
  term: TermFilter,
  options?: EvaluateCourseFitsOptions,
): Map<string, CourseFit> {
  const selectedCodeList = state.selections.map((s) => s.code);
  const selectedCodes = new Set(selectedCodeList);
  const lookup: CourseLookup = options?.byCode ?? allCourses;
  const indexByCode = options?.indexByCode;
  const occupiedIndex = groupMeetingsByDay(
    occupiedMeetingsForTerm(state, lookup, term, indexByCode),
  );
  const excludedBySelection = options?.exclusionIndex
    ? getExcludedCodes(selectedCodeList, options.exclusionIndex)
    : excludedCodesForSelection(selectedCodeList, allCourses);
  const preferredTerm = term === "ALL" ? undefined : term;

  const map = new Map<string, CourseFit>();
  for (const course of courses) {
    if (selectedCodes.has(course.code)) {
      map.set(course.code, { status: "selected", picks: null });
    } else if (excludedBySelection.has(course.code)) {
      map.set(course.code, { status: "excluded", picks: null });
    } else {
      const entry = indexByCode?.get(course.code);
      if (!stateHasUsableTime(course, state.overrides, entry)) {
        map.set(course.code, { status: "no-time", picks: null });
      } else {
        const picks = fittingPicks(state, course, occupiedIndex, preferredTerm, false, entry);
        map.set(course.code, { status: picks ? "fit" : "clash", picks });
      }
    }
  }
  return map;
}

export function matchesTimeFilter(
  course: Course,
  state: PlanState,
  selectedDays: readonly number[],
  timeSlot: TimeSlotId,
): boolean {
  if (selectedDays.length === 0 && timeSlot === "ALL") return true;
  const activeSlot = TIME_SLOT_OPTIONS.find((t) => t.id === timeSlot) ?? TIME_SLOT_OPTIONS[0];
  return course.sections.some((section) => {
    const meetings = getMeetings(state, course, section.id);
    return meetings.some((m) => {
      const matchDay = selectedDays.length === 0 || selectedDays.includes(m.day);
      const matchSlot =
        !activeSlot ||
        activeSlot.id === "ALL" ||
        (m.start < activeSlot.endMin && m.end > activeSlot.startMin);
      return matchDay && matchSlot;
    });
  });
}

const SLOT_BIT_BY_ID: Readonly<Record<TimeSlotId, number>> = {
  ALL: 0,
  MORNING: TIME_SLOT_BIT.MORNING,
  AFTERNOON: TIME_SLOT_BIT.AFTERNOON,
  EVENING: TIME_SLOT_BIT.EVENING,
};

export function filterCourses(
  courses: readonly Course[],
  state: PlanState,
  fitMap: ReadonlyMap<string, CourseFit>,
  criteria: CourseFilterCriteria,
  indexByCode?: ReadonlyMap<string, CourseIndexEntry>,
): Course[] {
  const keyword = criteria.keyword.trim().toLowerCase();
  const keywordTokens = keyword === "" ? [] : keyword.split(/\s+/).filter(Boolean);
  let selectedDayMask = 0;
  for (const day of criteria.selectedDays) {
    if (day >= 1 && day <= 6) selectedDayMask |= 1 << day;
  }
  const hasDayFilter = selectedDayMask !== 0;
  const slotBit = SLOT_BIT_BY_ID[criteria.selectedTimeSlot];
  const hasSlotFilter = slotBit !== 0;

  return courses.filter((course) => {
    if (criteria.school !== ALL_FILTER && course.school !== criteria.school) return false;
    const entry = indexByCode?.get(course.code);
    if (keyword !== "") {
      const codeMatch = entry
        ? entry.codeLower.includes(keyword)
        : course.code.toLowerCase().includes(keyword);
      if (!codeMatch) {
        const nameMatch = entry
          ? entry.nameLower.includes(keyword)
          : course.name.toLowerCase().includes(keyword);
        if (!nameMatch && !matchesCourseInstructor(course, keyword, "ALL", entry, keywordTokens)) {
          return false;
        }
      }
    }
    if (criteria.onlyAvailableNoConflict && fitMap.get(course.code)?.status !== "fit") {
      return false;
    }
    if (hasDayFilter || hasSlotFilter) {
      if (entry && state.overrides[course.code] === undefined) {
        if (hasDayFilter && (entry.dayMask & selectedDayMask) === 0) return false;
        if (hasSlotFilter && (entry.slotMask & slotBit) === 0) return false;
        if (!hasDayFilter || !hasSlotFilter) return true;
      }
      if (!matchesTimeFilter(course, state, criteria.selectedDays, criteria.selectedTimeSlot)) {
        return false;
      }
    }
    return true;
  });
}
