export type SectionType = "LEC" | "TUT" | "LAB" | "THE" | "SEM";

export const SECTION_TYPES: readonly SectionType[] = ["LEC", "TUT", "LAB", "THE", "SEM"];

/** Section id used for the user's own extra time slots on a course. */
export const CUSTOM_SECTION_ID = "X";

/** day: 1 (Mon) to 6 (Sat); start/end: minutes since midnight. */
export interface Meeting {
  day: number;
  start: number;
  end: number;
  location: string;
}

export type Term = "FALL" | "SPRING";
export type TermFilter = "ALL" | Term;

export interface Section {
  id: string;
  term: Term;
  type: SectionType;
  label: string;
  instructor: string;
  meetings: Meeting[];
}

export interface Course {
  code: string;
  name: string;
  credits: number;
  language: string;
  quota: number;
  school: string;
  level: "UG" | "PG";
  terms: Term[];
  prerequisites: string[];
  exclusions: string[];
  note: string;
  sections: Section[];
}

export type CourseLookup = readonly Course[] | ReadonlyMap<string, Course>;

export function isCourseMap(courses: CourseLookup): courses is ReadonlyMap<string, Course> {
  return courses instanceof Map;
}

export interface Selection {
  code: string;
  picks: Partial<Record<SectionType, string>>;
  bg: string;
  fg: string;
  hidden?: boolean;
}

/** Standalone recurring personal commitment stored per plan. */
export interface PersonalBlock {
  id: string;
  title: string;
  /** Days of week from 1 (Mon) to 6 (Sat), sorted and unique. */
  days: number[];
  /** Start time in minutes since midnight (within calendar hours). */
  start: number;
  /** End time in minutes since midnight (strictly greater than start). */
  end: number;
  /** Optional location label. */
  location?: string;
  /** Whether this personal block participates in conflict checks (defaults to true). */
  blocksConflict?: boolean;
}

/** course code -> section id -> meetings replacing the built-in ones. */
export type Overrides = Record<string, Record<string, Meeting[]>>;

export interface PlanState {
  selections: Selection[];
  overrides: Overrides;
  personalBlocks?: PersonalBlock[];
}

export interface Block {
  key: string;
  code: string;
  sectionId: string;
  /** 该块所属班别的学期；用户自建的额外时间段没有学期，任何学期视图都会显示。 */
  term?: Term;
  label: string;
  day: number;
  start: number;
  end: number;
  location: string;
  instructor: string;
  bg: string;
  fg: string;
  /** Distinguishes standalone personal commitments from catalog course blocks. */
  kind?: "course" | "personal";
  /** Source PersonalBlock id when kind === "personal". */
  personalBlockId?: string;
  /** Whether this block participates in conflict checks / no-conflict filtering (defaults to true). */
  blocksConflict?: boolean;
}

/** Half-open minute interval [start, end) within a single day. */
export interface TimeInterval {
  readonly start: number;
  readonly end: number;
}

/** Bitmask constants for fast time-slot filtering in CourseIndexEntry. */
export const TIME_SLOT_BIT = {
  MORNING: 1 << 0,
  AFTERNOON: 1 << 1,
  EVENING: 1 << 2,
} as const;

/**
 * Precomputed metadata for a single course built once when the catalog loads.
 * Eliminates repeated `.toLowerCase()`, `sections.filter(...)`, and meeting scans
 * during interactive search, filtering, and conflict checks.
 */
export interface CourseIndexEntry {
  readonly codeLower: string;
  readonly nameLower: string;
  readonly instructors: readonly string[];
  readonly instructorsLower: readonly string[];
  readonly instructorsByTerm: Readonly<Record<Term, readonly string[]>>;
  readonly instructorsLowerByTerm: Readonly<Record<Term, readonly string[]>>;
  readonly sectionsByType: Readonly<Record<SectionType, readonly Section[]>>;
  readonly sectionsByTypeByTerm: Readonly<
    Record<Term, Readonly<Record<SectionType, readonly Section[]>>>
  >;
  readonly dayMask: number;
  readonly slotMask: number;
  readonly hasDefaultUsableTime: boolean;
  readonly defaultLecture: Section | undefined;
  readonly dayMaskByTerm: Readonly<Record<Term, number>>;
  readonly slotMaskByTerm: Readonly<Record<Term, number>>;
  readonly hasUsableTimeByTerm: Readonly<Record<Term, boolean>>;
  readonly defaultLectureByTerm: Readonly<Record<Term, Section | undefined>>;
}
