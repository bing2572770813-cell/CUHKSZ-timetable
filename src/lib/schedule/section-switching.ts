import { layoutBlocks, overlaps, type Slot } from "./conflicts";
import { getMeetings } from "./state";
import { isUsableMeeting } from "./time";
import {
  SECTION_TYPES,
  type Block,
  type Course,
  type PlanState,
  type Section,
  type SectionType,
  type Selection,
  type TermFilter,
} from "./types";

/**
 * When a course has more than this many alternative sections (e.g. ENG1001 with 37 Fall LEC
 * sections), auto-enable the clash-free filter so narrow day columns remain legible.
 */
export const AUTO_FILTER_CLASH_FREE_THRESHOLD = 12;

export interface SectionSwitchTarget {
  code: string;
  type: SectionType;
}

export interface SwitchCandidateBlock extends Block {
  sectionType: SectionType;
  isCurrent: boolean;
  /** True if any meeting of this candidate section clashes with another selected block. */
  sectionHasConflict: boolean;
  /** True if this specific meeting clashes with another selected block. */
  meetingHasConflict: boolean;
  /** Unique course codes that clash with this section (or this meeting). */
  collidingCodes: string[];
  /** Number of usable meetings in this section (e.g. 2 for paired Mon/Wed lectures). */
  meetingCount: number;
}

export interface SwitchOverlayData {
  target: SectionSwitchTarget;
  currentSectionId: string | null;
  totalCandidates: number;
  alternativeCount: number;
  clashFreeAlternativeCount: number;
  hiddenConflictCount: number;
  shouldAutoFilter: boolean;
  dimmedBlocks: Block[];
  currentBlocks: SwitchCandidateBlock[];
  alternativeBlocks: SwitchCandidateBlock[];
  slots: Map<string, Slot>;
  allVisibleBlocks: Block[];
}

/**
 * Infers a TermFilter from the localized termLabel prop when an explicit selectedTerm is not passed.
 */
export function resolveTermFilterFromLabel(termLabel?: string): TermFilter {
  if (termLabel === "秋季") return "FALL";
  if (termLabel === "春季") return "SPRING";
  return "ALL";
}

/**
 * Returns all sections of `type` for `course` that belong to `term` (or all terms when `"ALL"`)
 * and have at least one usable scheduled meeting (honoring custom meeting overrides via `getMeetings`).
 */
export function getEligibleSectionsForType(
  course: Course,
  state: PlanState,
  type: SectionType,
  term: TermFilter,
): Section[] {
  return course.sections.filter((section) => {
    if (section.type !== type) return false;
    if (term !== "ALL" && section.term !== term) return false;
    const meetings = getMeetings(state, course, section.id);
    return meetings.some(isUsableMeeting);
  });
}

/**
 * Returns every section type on `course` that has at least 2 scheduled sections in `term`,
 * making it eligible for direct on-grid section switching.
 */
export function getSwitchableSectionTypes(
  course: Course,
  state: PlanState,
  term: TermFilter,
): SectionType[] {
  return SECTION_TYPES.filter(
    (type) => getEligibleSectionsForType(course, state, type, term).length >= 2,
  );
}

interface BuildSwitchOverlayInput {
  course: Course;
  selection: Selection;
  state: PlanState;
  type: SectionType;
  term: TermFilter;
  baseBlocks: readonly Block[];
  onlyClashFree: boolean;
}

/**
 * Builds the complete on-grid switching overlay for `(course, type)`:
 * - Respects `getMeetings` overrides and `term` filtering.
 * - Checks every candidate meeting against all other selected blocks via `overlaps`.
 * - Optionally filters out clashing alternative sections while always keeping the current section.
 * - Computes side-by-side column slots via `layoutBlocks` across dimmed, current, and alternative blocks.
 */
export function buildSwitchOverlayData({
  course,
  selection,
  state,
  type,
  term,
  baseBlocks,
  onlyClashFree,
}: BuildSwitchOverlayInput): SwitchOverlayData | null {
  const eligibleSections = getEligibleSectionsForType(course, state, type, term);
  if (eligibleSections.length < 2) return null;

  const ofType = course.sections.filter((s) => s.type === type);
  const pickedId = selection.picks[type];
  const currentSection =
    (pickedId ? ofType.find((s) => s.id === pickedId) : undefined) ?? ofType[0];
  const currentSectionId = currentSection?.id ?? null;

  // All other selected blocks (other courses, other section types of the same course, and custom slots).
  const dimmedBlocks = baseBlocks.filter(
    (block) => !(block.code === course.code && block.sectionId === currentSectionId),
  );

  const currentBlocks: SwitchCandidateBlock[] = [];
  const allAlternativeBlocks: SwitchCandidateBlock[] = [];
  let alternativeCount = 0;
  let clashFreeAlternativeCount = 0;

  for (const section of eligibleSections) {
    const meetings = getMeetings(state, course, section.id).filter(isUsableMeeting);
    if (meetings.length === 0) continue;

    const isCurrent = section.id === currentSectionId;
    const sectionCollidingSet = new Set<string>();
    const meetingCollisionFlags: boolean[] = [];

    for (const meeting of meetings) {
      let meetingClash = false;
      for (const other of dimmedBlocks) {
        if (overlaps(meeting, other)) {
          meetingClash = true;
          sectionCollidingSet.add(other.code);
        }
      }
      meetingCollisionFlags.push(meetingClash);
    }

    const sectionHasConflict = sectionCollidingSet.size > 0;
    const collidingCodes = Array.from(sectionCollidingSet);

    if (!isCurrent) {
      alternativeCount += 1;
      if (!sectionHasConflict) {
        clashFreeAlternativeCount += 1;
      }
    }

    for (let index = 0; index < meetings.length; index += 1) {
      const meeting = meetings[index]!;
      const candidateBlock: SwitchCandidateBlock = {
        key: `switch:${course.code}:${section.id}:${index}`,
        code: course.code,
        sectionId: section.id,
        sectionType: type,
        term: section.term,
        label: section.label,
        day: meeting.day,
        start: meeting.start,
        end: meeting.end,
        location: meeting.location,
        instructor: section.instructor,
        bg: selection.bg,
        fg: selection.fg,
        isCurrent,
        sectionHasConflict,
        meetingHasConflict: meetingCollisionFlags[index] ?? false,
        collidingCodes,
        meetingCount: meetings.length,
      };

      if (isCurrent) {
        currentBlocks.push(candidateBlock);
      } else {
        allAlternativeBlocks.push(candidateBlock);
      }
    }
  }

  const alternativeBlocks = onlyClashFree
    ? allAlternativeBlocks.filter((block) => !block.sectionHasConflict)
    : allAlternativeBlocks;

  const hiddenConflictCount = onlyClashFree ? alternativeCount - clashFreeAlternativeCount : 0;
  const allVisibleBlocks: Block[] = [...dimmedBlocks, ...currentBlocks, ...alternativeBlocks];
  const slots = layoutBlocks(allVisibleBlocks);

  return {
    target: { code: course.code, type },
    currentSectionId,
    totalCandidates: eligibleSections.length,
    alternativeCount,
    clashFreeAlternativeCount,
    hiddenConflictCount,
    shouldAutoFilter: alternativeCount > AUTO_FILTER_CLASH_FREE_THRESHOLD,
    dimmedBlocks,
    currentBlocks,
    alternativeBlocks,
    slots,
    allVisibleBlocks,
  };
}
