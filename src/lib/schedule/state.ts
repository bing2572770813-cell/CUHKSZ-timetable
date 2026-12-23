import { PRESETS, presetAt } from "./palette";
import { isUsableMeeting } from "./time";
import {
  CUSTOM_SECTION_ID,
  isCourseMap,
  SECTION_TYPES,
  type Block,
  type Course,
  type CourseIndexEntry,
  type CourseLookup,
  type Meeting,
  type Overrides,
  type PlanState,
  type Section,
  type SectionType,
  type Selection,
  type Term,
  type TermFilter,
  type TimeInterval,
} from "./types";

export const EMPTY_STATE: PlanState = { selections: [], overrides: {} };

function sameMeetings(a: readonly Meeting[], b: readonly Meeting[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const ma = a[i]!;
    const mb = b[i]!;
    if (
      ma.day !== mb.day ||
      ma.start !== mb.start ||
      ma.end !== mb.end ||
      ma.location !== mb.location
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Fast zero-allocation structural equality for two PlanStates.
 * Matches `encodeState` semantics (case-insensitive hex colors, ignores empty custom override arrays).
 */
export function arePlanStatesEqual(a: PlanState, b: PlanState): boolean {
  if (a === b) return true;
  if (a.selections.length !== b.selections.length) return false;

  for (let i = 0; i < a.selections.length; i += 1) {
    const sa = a.selections[i]!;
    const sb = b.selections[i]!;
    if (sa.code !== sb.code) return false;
    if (Boolean(sa.hidden) !== Boolean(sb.hidden)) return false;
    if (sa.bg.toLowerCase() !== sb.bg.toLowerCase()) return false;
    if (sa.fg.toLowerCase() !== sb.fg.toLowerCase()) return false;
    for (const type of SECTION_TYPES) {
      if ((sa.picks[type] ?? undefined) !== (sb.picks[type] ?? undefined)) return false;
    }

    const oa = a.overrides[sa.code];
    const ob = b.overrides[sb.code];
    if (oa === ob) continue;
    const keysA = oa
      ? Object.keys(oa).filter((k) => k !== CUSTOM_SECTION_ID || (oa[k]?.length ?? 0) > 0)
      : [];
    const keysB = ob
      ? Object.keys(ob).filter((k) => k !== CUSTOM_SECTION_ID || (ob[k]?.length ?? 0) > 0)
      : [];
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      const ma = oa?.[key];
      const mb = ob?.[key];
      if (!ma || !mb || !sameMeetings(ma, mb)) return false;
    }
  }
  return true;
}

/**
 * Pre-indexed occupied intervals grouped by day (1..6).
 * Each day's intervals are sorted and merged into disjoint half-open [start, end) spans,
 * and `dayMask` records which days have any busy spans for O(1) miss bailouts.
 */
export interface OccupiedByDay {
  readonly byDay: readonly (readonly TimeInterval[])[];
  readonly dayMask: number;
}

/** Why a course can or cannot join the current timetable; drives both the badge and the filter. */
export type FitStatus = "selected" | "no-time" | "excluded" | "clash" | "fit";

export interface CourseFitResult {
  status: FitStatus;
  picks: Partial<Record<SectionType, string>> | null;
}

/** O(1) course lookup when given a Map, with graceful array fallback for tests/callers. */
export function getCourse(courses: CourseLookup, code: string): Course | undefined {
  if (isCourseMap(courses)) return courses.get(code);
  return courses.find((course) => course.code === code);
}

/**
 * Builds a symmetric exclusion adjacency index once per catalog so computing all courses
 * excluded by the current selection is O(selected) instead of scanning the entire catalog.
 */
export function buildExclusionIndex(courses: readonly Course[]): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  const addLink = (from: string, to: string) => {
    let set = index.get(from);
    if (!set) {
      set = new Set<string>();
      index.set(from, set);
    }
    set.add(to);
  };
  for (const course of courses) {
    for (const excluded of course.exclusions) {
      addLink(course.code, excluded);
      addLink(excluded, course.code);
    }
  }
  return index;
}

/** Returns all course codes excluded by any currently selected course. */
export function getExcludedCodes(
  selectedCodes: readonly string[],
  exclusionIndex: ReadonlyMap<string, ReadonlySet<string>>,
): Set<string> {
  const blocked = new Set<string>();
  for (const code of selectedCodes) {
    const related = exclusionIndex.get(code);
    if (!related) continue;
    for (const other of related) blocked.add(other);
  }
  return blocked;
}

/** Extracts lightweight occupied time spans from resolved calendar blocks. */
export function extractOccupiedMeetings(blocks: readonly Block[]): Meeting[] {
  return blocks.map((block) => ({
    day: block.day,
    start: block.start,
    end: block.end,
    location: block.location,
  }));
}

/**
 * Groups meetings into day buckets (indices 1..6), sorting and merging overlapping or adjacent
 * intervals so subsequent overlap queries run in O(1) on empty days and O(log k) on busy days.
 */
export function groupMeetingsByDay(
  meetings: readonly (Pick<Meeting, "day" | "start" | "end"> & { location?: string })[],
): OccupiedByDay {
  const rawByDay: { start: number; end: number }[][] = [[], [], [], [], [], [], []];
  for (const meeting of meetings) {
    if (meeting.day >= 1 && meeting.day <= 6 && meeting.start < meeting.end) {
      rawByDay[meeting.day]!.push({ start: meeting.start, end: meeting.end });
    }
  }

  let dayMask = 0;
  const byDay: TimeInterval[][] = [[], [], [], [], [], [], []];
  for (let day = 1; day <= 6; day += 1) {
    const raw = rawByDay[day]!;
    if (raw.length === 0) continue;
    dayMask |= 1 << day;
    raw.sort((a, b) => a.start - b.start || a.end - b.end);
    const merged: { start: number; end: number }[] = [raw[0]!];
    for (let i = 1; i < raw.length; i += 1) {
      const current = raw[i]!;
      const last = merged[merged.length - 1]!;
      if (current.start <= last.end) {
        if (current.end > last.end) last.end = current.end;
      } else {
        merged.push(current);
      }
    }
    byDay[day] = merged;
  }
  return { byDay, dayMask };
}

/**
 * Checks whether [start, end) on `day` overlaps any merged occupied interval.
 * Uses an O(1) dayMask bailout and binary search over the day's disjoint sorted intervals.
 */
export function hasIntervalOverlap(
  occupied: OccupiedByDay,
  day: number,
  start: number,
  end: number,
): boolean {
  if (day < 1 || day > 6 || start >= end) return false;
  if ((occupied.dayMask & (1 << day)) === 0) return false;
  const intervals = occupied.byDay[day]!;
  let lo = 0;
  let hi = intervals.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const interval = intervals[mid]!;
    if (end <= interval.start) {
      hi = mid - 1;
    } else if (start >= interval.end) {
      lo = mid + 1;
    } else {
      return true;
    }
  }
  return false;
}

/**
 * Stable signature of only the schedule-affecting parts of visible selections (course codes and
 * picked sections), deliberately ignoring hidden courses and visual-only fields like `bg`/`fg`.
 */
export function scheduleSignature(selections: readonly Selection[]): string {
  return selections
    .filter((sel) => !sel.hidden)
    .map((sel) => `${sel.code}:${SECTION_TYPES.map((type) => sel.picks[type] ?? "").join(",")}`)
    .join("|");
}

/**
 * Resolves color-independent calendar blocks directly from a `scheduleSignature` and `overrides`.
 * Keying conflicts, layout slots, and occupied intervals off this result ensures color edits
 * (`setColors`) skip block resolution, conflict detection, and layout recomputation completely.
 */
export function resolveScheduleBlocks(
  signature: string,
  overrides: Overrides,
  courses: CourseLookup,
  term: TermFilter = "ALL",
  indexByCode?: ReadonlyMap<string, CourseIndexEntry>,
): Block[] {
  if (!signature) return [];
  const selections: Selection[] = signature.split("|").map((entry) => {
    const colon = entry.indexOf(":");
    const code = colon === -1 ? entry : entry.slice(0, colon);
    const pickParts = colon === -1 ? [] : entry.slice(colon + 1).split(",");
    const picks: Partial<Record<SectionType, string>> = {};
    SECTION_TYPES.forEach((type, idx) => {
      const id = pickParts[idx];
      if (id) picks[type] = id;
    });
    return { code, picks, bg: "", fg: "" };
  });
  return blocksForTerm(resolveBlocks({ selections, overrides }, courses, indexByCode), term);
}

/**
 * Resolves occupied meetings grouped by day directly from a `scheduleSignature` and `overrides`.
 * Because the signature omits colors, memoizing on it ensures color edits never re-resolve blocks.
 */
export function resolveOccupiedByDayFromSignature(
  signature: string,
  overrides: Overrides,
  courses: CourseLookup,
  term: TermFilter,
): OccupiedByDay {
  if (!signature) return groupMeetingsByDay([]);
  return groupMeetingsByDay(resolveScheduleBlocks(signature, overrides, courses, term));
}

/** Without a single section that has real times there is nothing to check against the timetable. */
export function hasUsableTime(
  course: Course,
  overrides?: Overrides,
  indexEntry?: CourseIndexEntry,
  strictTerm?: Term,
): boolean {
  const courseOverrides = overrides?.[course.code];
  if (!courseOverrides && indexEntry) {
    return strictTerm
      ? indexEntry.hasUsableTimeByTerm[strictTerm]
      : indexEntry.hasDefaultUsableTime;
  }
  return course.sections.some((section) => {
    if (strictTerm && section.term !== strictTerm) return false;
    const meetings = courseOverrides?.[section.id] ?? section.meetings;
    return meetings.some(isUsableMeeting);
  });
}

export function defaultPicks(
  course: Course,
  preferredTerm?: Term,
): Partial<Record<SectionType, string>> {
  const picks: Partial<Record<SectionType, string>> = {};
  for (const type of SECTION_TYPES) {
    const first =
      (preferredTerm
        ? (course.sections.find(
            (s) =>
              s.type === type &&
              s.term === preferredTerm &&
              s.meetings.some((m) => m.start < m.end),
          ) ?? course.sections.find((s) => s.type === type && s.term === preferredTerm))
        : undefined) ?? course.sections.find((s) => s.type === type);
    if (first) picks[type] = first.id;
  }
  return picks;
}

/**
 * Chooses one section per section type so the whole course lands without overlapping `occupied`,
 * or any of its own meetings. Sections of `preferredTerm` are tried first, so a timetable built
 * while the 秋季 filter is active does not silently pick a 春季 section. When `strictTerm` is
 * true and `preferredTerm` is set, only sections from `preferredTerm` are considered. Returns null
 * when no such combination exists (or when a section type has no section with real times).
 */
function isPlanState(value: PlanState | Overrides): value is PlanState {
  return "selections" in value && Array.isArray(value.selections) && "overrides" in value;
}

export function fittingPicks(
  stateOrOverrides: PlanState | Overrides,
  course: Course,
  occupied: readonly Meeting[] | OccupiedByDay,
  preferredTerm?: Term,
  strictTermOrIndexEntry?: boolean | CourseIndexEntry,
  maybeIndexEntry?: CourseIndexEntry,
): Partial<Record<SectionType, string>> | null {
  const strictTerm = typeof strictTermOrIndexEntry === "boolean" ? strictTermOrIndexEntry : false;
  const indexEntry =
    typeof strictTermOrIndexEntry === "boolean" ? maybeIndexEntry : strictTermOrIndexEntry;
  const overrides: Overrides = isPlanState(stateOrOverrides)
    ? stateOrOverrides.overrides
    : stateOrOverrides;
  const courseOverrides = overrides[course.code];

  const groups: (readonly Section[])[] = [];
  for (const type of SECTION_TYPES) {
    let baseSections: readonly Section[];
    if (strictTerm && preferredTerm) {
      baseSections = indexEntry
        ? indexEntry.sectionsByTypeByTerm[preferredTerm][type]
        : course.sections.filter(
            (section) => section.type === type && section.term === preferredTerm,
          );
    } else {
      baseSections = indexEntry
        ? indexEntry.sectionsByType[type]
        : course.sections.filter((section) => section.type === type);
    }
    if (baseSections.length === 0) continue;
    if (preferredTerm && !strictTerm && baseSections.length >= 2) {
      let hasPreferred = false;
      let hasOther = false;
      for (const section of baseSections) {
        if (section.term === preferredTerm) hasPreferred = true;
        else hasOther = true;
        if (hasPreferred && hasOther) break;
      }
      if (hasPreferred && hasOther) {
        const sorted = [...baseSections].sort(
          (a, b) => Number(b.term === preferredTerm) - Number(a.term === preferredTerm),
        );
        groups.push(sorted);
      } else {
        groups.push(baseSections);
      }
    } else {
      groups.push(baseSections);
    }
  }
  if (groups.length === 0) return null;

  const occupiedIndex: OccupiedByDay = Array.isArray(occupied)
    ? groupMeetingsByDay(occupied)
    : (occupied as OccupiedByDay);

  // Fast path: single section type (e.g. LEC-only) with no overrides and zero day overlap with occupied schedule.
  if (groups.length === 1 && !courseOverrides && indexEntry) {
    const courseDayMask =
      strictTerm && preferredTerm ? indexEntry.dayMaskByTerm[preferredTerm] : indexEntry.dayMask;
    if ((occupiedIndex.dayMask & courseDayMask) === 0) {
      for (const section of groups[0]!) {
        if (section.meetings.some(isUsableMeeting)) {
          return { [section.type]: section.id };
        }
      }
      return null;
    }
  }

  const chosen: Section[] = [];
  const chosenMeetings: Meeting[] = [];

  const fits = (meetings: readonly Meeting[]) => {
    for (const meeting of meetings) {
      if (hasIntervalOverlap(occupiedIndex, meeting.day, meeting.start, meeting.end)) {
        return false;
      }
      for (const other of chosenMeetings) {
        if (meeting.day === other.day && meeting.start < other.end && other.start < meeting.end) {
          return false;
        }
      }
    }
    return true;
  };

  const search = (index: number): boolean => {
    if (index === groups.length) return true;
    for (const section of groups[index] ?? []) {
      const rawMeetings = courseOverrides?.[section.id] ?? section.meetings;
      let usableCount = 0;
      for (const m of rawMeetings) {
        if (isUsableMeeting(m)) usableCount += 1;
      }
      if (usableCount === 0) continue;
      const meetings =
        usableCount === rawMeetings.length ? rawMeetings : rawMeetings.filter(isUsableMeeting);
      if (!fits(meetings)) continue;
      chosen.push(section);
      const prevLen = chosenMeetings.length;
      for (const meeting of meetings) chosenMeetings.push(meeting);
      if (search(index + 1)) return true;
      chosen.pop();
      chosenMeetings.length = prevLen;
    }
    return false;
  };

  if (!search(0)) return null;
  const picks: Partial<Record<SectionType, string>> = {};
  for (const section of chosen) picks[section.type] = section.id;
  return picks;
}

/** Evaluates whether a single course can be added cleanly to the current timetable. */
export function evaluateCourseFit(
  course: Course,
  overrides: Overrides,
  selectedCodes: ReadonlySet<string>,
  excludedCodes: ReadonlySet<string>,
  occupied: readonly Meeting[] | OccupiedByDay,
  preferredTerm?: Term,
  indexEntry?: CourseIndexEntry,
  strictTerm = false,
): CourseFitResult {
  if (selectedCodes.has(course.code)) {
    return { status: "selected", picks: null };
  }
  if (excludedCodes.has(course.code)) {
    return { status: "excluded", picks: null };
  }
  if (!hasUsableTime(course, overrides, indexEntry, strictTerm ? preferredTerm : undefined)) {
    return { status: "no-time", picks: null };
  }
  const picks = fittingPicks(overrides, course, occupied, preferredTerm, strictTerm, indexEntry);
  return { status: picks ? "fit" : "clash", picks };
}

/** Checks whether a single selected course produces at least one drawable block. */
export function courseHasBlocks(
  state: PlanState,
  course: Course,
  indexEntry?: CourseIndexEntry,
): boolean {
  const selection = state.selections.find((s) => s.code === course.code);
  if (!selection) return false;
  const isDrawable = (meeting: Meeting) =>
    meeting.end > meeting.start && meeting.day >= 1 && meeting.day <= 6;
  for (const type of SECTION_TYPES) {
    const ofType = indexEntry
      ? indexEntry.sectionsByType[type]
      : course.sections.filter((s) => s.type === type);
    const section = ofType.find((s) => s.id === selection.picks[type]) ?? ofType[0];
    if (!section) continue;
    const meetings = state.overrides[course.code]?.[section.id] ?? section.meetings;
    if (meetings.some(isDrawable)) return true;
  }
  const custom = state.overrides[course.code]?.[CUSTOM_SECTION_ID] ?? [];
  return custom.some(isDrawable);
}

function nextPreset(selections: Selection[]) {
  const used = new Set(selections.map((s) => s.bg.toLowerCase()));
  return PRESETS.find((p) => !used.has(p.bg)) ?? presetAt(selections.length);
}

export function addCourse(
  state: PlanState,
  course: Course,
  picks?: Partial<Record<SectionType, string>>,
): PlanState {
  if (state.selections.some((s) => s.code === course.code)) return state;
  const preset = nextPreset(state.selections);
  return {
    ...state,
    selections: [
      ...state.selections,
      { code: course.code, picks: picks ?? defaultPicks(course), bg: preset.bg, fg: preset.fg },
    ],
  };
}

export function removeCourse(state: PlanState, code: string): PlanState {
  return {
    selections: state.selections.filter((s) => s.code !== code),
    overrides: Object.fromEntries(Object.entries(state.overrides).filter(([key]) => key !== code)),
  };
}

function mapSelection(
  state: PlanState,
  code: string,
  fn: (selection: Selection) => Selection,
): PlanState {
  return { ...state, selections: state.selections.map((s) => (s.code === code ? fn(s) : s)) };
}

export function setPick(
  state: PlanState,
  code: string,
  type: SectionType,
  sectionId: string,
): PlanState {
  return mapSelection(state, code, (s) => ({ ...s, picks: { ...s.picks, [type]: sectionId } }));
}

export function setColors(
  state: PlanState,
  code: string,
  colors: Partial<Pick<Selection, "bg" | "fg">>,
): PlanState {
  return mapSelection(state, code, (s) => ({ ...s, ...colors }));
}

function withHiddenFlag(selection: Selection, hidden: boolean): Selection {
  if (hidden) {
    return selection.hidden ? selection : { ...selection, hidden: true };
  }
  if (!selection.hidden) return selection;
  const { hidden: _omitted, ...rest } = selection;
  void _omitted;
  return rest;
}

export function toggleCourseHidden(state: PlanState, code: string): PlanState {
  if (!state.selections.some((s) => s.code === code)) return state;
  return mapSelection(state, code, (s) => withHiddenFlag(s, !s.hidden));
}

export function setAllCoursesHidden(state: PlanState, hidden: boolean): PlanState {
  if (state.selections.length === 0) return state;
  const changed = state.selections.some((s) => Boolean(s.hidden) !== hidden);
  if (!changed) return state;
  return {
    ...state,
    selections: state.selections.map((s) => withHiddenFlag(s, hidden)),
  };
}

export function setMeetings(
  state: PlanState,
  code: string,
  sectionId: string,
  meetings: Meeting[],
): PlanState {
  return {
    ...state,
    overrides: {
      ...state.overrides,
      [code]: { ...(state.overrides[code] ?? {}), [sectionId]: meetings },
    },
  };
}

export function resetMeetings(state: PlanState, code: string, sectionId: string): PlanState {
  const rest = Object.fromEntries(
    Object.entries(state.overrides[code] ?? {}).filter(([key]) => key !== sectionId),
  );
  const others = Object.entries(state.overrides).filter(([key]) => key !== code);
  return {
    ...state,
    overrides: Object.fromEntries(
      Object.keys(rest).length > 0 ? [...others, [code, rest] as const] : others,
    ),
  };
}

export function isOverridden(state: PlanState, code: string, sectionId: string): boolean {
  return state.overrides[code]?.[sectionId] !== undefined;
}

/** Meetings in effect for a section: the user's edit when there is one, else the built-in ones. */
export function getMeetings(state: PlanState, course: Course, sectionId: string): Meeting[] {
  const override = state.overrides[course.code]?.[sectionId];
  if (override) return override;
  return course.sections.find((s) => s.id === sectionId)?.meetings ?? [];
}

function appendSelectionBlocks(
  blocks: Block[],
  selection: Selection,
  overrides: Overrides,
  courses: CourseLookup,
  indexByCode?: ReadonlyMap<string, CourseIndexEntry>,
): void {
  const course = getCourse(courses, selection.code);
  if (!course) return;
  const courseOverrides = overrides[course.code];
  const indexEntry = indexByCode?.get(course.code);
  const push = (
    sectionId: string,
    label: string,
    instructor: string,
    meetings: readonly Meeting[],
    term?: Term,
  ) => {
    for (let index = 0; index < meetings.length; index += 1) {
      const meeting = meetings[index]!;
      // 目录数据里有 start === end === 0 的坏时间段；它画不出来，也不能参与冲突计算。
      if (meeting.end <= meeting.start || meeting.day < 1 || meeting.day > 6) continue;
      blocks.push({
        key: `${course.code}:${sectionId}:${index}`,
        code: course.code,
        sectionId,
        ...(term ? { term } : {}),
        label,
        day: meeting.day,
        start: meeting.start,
        end: meeting.end,
        location: meeting.location,
        instructor,
        bg: selection.bg,
        fg: selection.fg,
      });
    }
  };
  for (const type of SECTION_TYPES) {
    const ofType = indexEntry
      ? indexEntry.sectionsByType[type]
      : course.sections.filter((s) => s.type === type);
    if (ofType.length === 0) continue;
    const pickedId = selection.picks[type];
    const section = (pickedId ? ofType.find((s) => s.id === pickedId) : undefined) ?? ofType[0];
    if (!section) continue;
    push(
      section.id,
      section.label,
      section.instructor,
      courseOverrides?.[section.id] ?? section.meetings,
      section.term,
    );
  }
  const customMeetings = courseOverrides?.[CUSTOM_SECTION_ID];
  if (customMeetings && customMeetings.length > 0) {
    push(CUSTOM_SECTION_ID, "自定义", "", customMeetings);
  }
}

/** Every time block the current plan puts on the calendar (excluding hidden courses). */
export function resolveBlocks(
  state: PlanState,
  courses: CourseLookup,
  indexByCode?: ReadonlyMap<string, CourseIndexEntry>,
): Block[] {
  const blocks: Block[] = [];
  for (const selection of state.selections) {
    if (selection.hidden) continue;
    appendSelectionBlocks(blocks, selection, state.overrides, courses, indexByCode);
  }
  return blocks;
}

/**
 * Resolves ghost preview blocks for a single hidden selection without mutating plan state.
 * Returns an empty array if the course is not selected or is already visible.
 */
export function resolvePreviewBlocks(
  state: PlanState,
  code: string,
  courses: CourseLookup,
  term: TermFilter = "ALL",
  indexByCode?: ReadonlyMap<string, CourseIndexEntry>,
): Block[] {
  const selection = state.selections.find((s) => s.code === code);
  if (!selection?.hidden) return [];
  const blocks: Block[] = [];
  appendSelectionBlocks(blocks, selection, state.overrides, courses, indexByCode);
  return blocksForTerm(blocks, term);
}

/**
 * 周历按学期收窄：选了「秋季」就只画秋季班别。用户自建的额外时间段没有学期归属，
 * 任何学期视图都保留，否则它会在切换学期时凭空消失。
 */
export function blocksForTerm(blocks: readonly Block[], term: TermFilter): Block[] {
  if (term === "ALL") return [...blocks];
  return blocks.filter((block) => block.term === undefined || block.term === term);
}
