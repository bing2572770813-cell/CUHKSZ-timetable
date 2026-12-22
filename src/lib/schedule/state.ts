import { overlaps } from "./conflicts";
import { PRESETS, presetAt } from "./palette";
import {
  CUSTOM_SECTION_ID,
  SECTION_TYPES,
  type Block,
  type Course,
  type Meeting,
  type PlanState,
  type Section,
  type SectionType,
  type Selection,
  type Term,
  type TermFilter,
} from "./types";

export const EMPTY_STATE: PlanState = { selections: [], overrides: {} };

export function defaultPicks(course: Course): Partial<Record<SectionType, string>> {
  const picks: Partial<Record<SectionType, string>> = {};
  for (const type of SECTION_TYPES) {
    const first = course.sections.find((s) => s.type === type);
    if (first) picks[type] = first.id;
  }
  return picks;
}

/**
 * Chooses one section per section type so the whole course lands without overlapping `occupied`,
 * or any of its own meetings. Sections of `preferredTerm` are tried first, so a timetable built
 * while the 秋季 filter is active does not silently pick a 春季 section. Returns null when no such
 * combination exists (or when a section type has no section with real times).
 */
export function fittingPicks(
  state: PlanState,
  course: Course,
  occupied: readonly Meeting[],
  preferredTerm?: Term,
): Partial<Record<SectionType, string>> | null {
  const groups = SECTION_TYPES.map((type) => {
    const sections = course.sections.filter((section) => section.type === type);
    if (!preferredTerm || sections.length < 2) return sections;
    return [...sections].sort(
      (a, b) => Number(b.term === preferredTerm) - Number(a.term === preferredTerm),
    );
  }).filter((sections) => sections.length > 0);
  if (groups.length === 0) return null;

  const chosen: Section[] = [];
  let chosenMeetings: Meeting[] = [];

  const fits = (meetings: readonly Meeting[]) =>
    !meetings.some(
      (meeting) =>
        occupied.some((other) => overlaps(meeting, other)) ||
        chosenMeetings.some((other) => overlaps(meeting, other)),
    );

  const search = (index: number): boolean => {
    if (index === groups.length) return true;
    for (const section of groups[index] ?? []) {
      const meetings = getMeetings(state, course, section.id).filter(
        (meeting) => meeting.start < meeting.end,
      );
      if (meetings.length === 0 || !fits(meetings)) continue;
      chosen.push(section);
      chosenMeetings = [...chosenMeetings, ...meetings];
      if (search(index + 1)) return true;
      chosen.pop();
      chosenMeetings = chosenMeetings.slice(0, chosenMeetings.length - meetings.length);
    }
    return false;
  };

  if (!search(0)) return null;
  const picks: Partial<Record<SectionType, string>> = {};
  for (const section of chosen) picks[section.type] = section.id;
  return picks;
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

/** Every time block the current plan puts on the calendar. */
export function resolveBlocks(state: PlanState, courses: readonly Course[]): Block[] {
  const blocks: Block[] = [];
  for (const selection of state.selections) {
    const course = courses.find((c) => c.code === selection.code);
    if (!course) continue;
    const push = (
      sectionId: string,
      label: string,
      instructor: string,
      meetings: Meeting[],
      term?: Term,
    ) => {
      meetings.forEach((meeting, index) => {
        // 目录数据里有 start === end === 0 的坏时间段；它画不出来，也不能参与冲突计算。
        if (meeting.end <= meeting.start || meeting.day < 1 || meeting.day > 6) return;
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
      });
    };
    for (const type of SECTION_TYPES) {
      const ofType = course.sections.filter((s) => s.type === type);
      const section = ofType.find((s) => s.id === selection.picks[type]) ?? ofType[0];
      if (!section) continue;
      push(
        section.id,
        section.label,
        section.instructor,
        getMeetings(state, course, section.id),
        section.term,
      );
    }
    push(CUSTOM_SECTION_ID, "自定义", "", state.overrides[course.code]?.[CUSTOM_SECTION_ID] ?? []);
  }
  return blocks;
}

/**
 * 周历按学期收窄：选了「秋季」就只画秋季班别。用户自建的额外时间段没有学期归属，
 * 任何学期视图都保留，否则它会在切换学期时凭空消失。
 */
export function blocksForTerm(blocks: readonly Block[], term: TermFilter): Block[] {
  if (term === "ALL") return [...blocks];
  return blocks.filter((block) => block.term === undefined || block.term === term);
}

/** Occupied meeting slots in the given term view (including custom slots, which have no term). */
export function occupiedMeetingsForTerm(
  state: PlanState,
  courses: readonly Course[],
  term: TermFilter,
): Meeting[] {
  return blocksForTerm(resolveBlocks(state, courses), term).map((block) => ({
    day: block.day,
    start: block.start,
    end: block.end,
    location: block.location,
  }));
}

/** Why a course can or cannot join the current timetable; drives both the badge and the filter. */
export type FitStatus = "selected" | "no-time" | "excluded" | "clash" | "fit";

export interface CourseFit {
  status: FitStatus;
  picks: Partial<Record<SectionType, string>> | null;
}

/** Without a single section that has real times there is nothing to check against the timetable. */
function hasUsableTime(course: Course): boolean {
  return course.sections.some((section) => section.meetings.some((m) => m.start < m.end));
}

/**
 * Evaluates whether `course` can join `state` without clashing with `occupied` meetings,
 * preferring sections in `preferredTerm` (when not "ALL").
 */
export function evaluateCourseFit(
  state: PlanState,
  course: Course,
  occupied: readonly Meeting[],
  options: {
    selectedCodes?: ReadonlySet<string>;
    excludedCodes?: ReadonlySet<string>;
    preferredTerm?: TermFilter;
  } = {},
): CourseFit {
  const isSelected = options.selectedCodes
    ? options.selectedCodes.has(course.code)
    : state.selections.some((s) => s.code === course.code);
  if (isSelected) return { status: "selected", picks: null };
  if (options.excludedCodes?.has(course.code)) return { status: "excluded", picks: null };
  if (!hasUsableTime(course)) return { status: "no-time", picks: null };
  const term =
    options.preferredTerm && options.preferredTerm !== "ALL" ? options.preferredTerm : undefined;
  const picks = fittingPicks(state, course, occupied, term);
  return { status: picks ? "fit" : "clash", picks };
}
