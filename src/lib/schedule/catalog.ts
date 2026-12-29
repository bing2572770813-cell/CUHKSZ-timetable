import { decodeCourseCatalog, type CompactCourseCatalog } from "./catalogCodec";
import catalogUrl from "./courses.compact.json?url";
import { applyCuratedRelations } from "./relations";
import { buildExclusionIndex, type CourseFitResult, type FitStatus } from "./state";
import { isUsableMeeting } from "./time";
import {
  SECTION_TYPES,
  TIME_SLOT_BIT,
  type Course,
  type CourseIndexEntry,
  type Meeting,
  type Section,
  type SectionType,
  type Term,
  type TermFilter,
} from "./types";

/** Hashed static asset URL for the compact tuple course catalog JSON (preloaded in `<head>`). */
export const COURSE_CATALOG_URL: string = catalogUrl;

const PLACEHOLDER_INSTRUCTOR = "待定";

/**
 * Splits a raw section instructor string on `;`, trims whitespace, and drops empty values
 * and the `"待定"` placeholder.
 */
export function parseInstructorNames(raw: string): string[] {
  if (!raw) return [];
  const names: string[] = [];
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    if (trimmed !== "" && trimmed !== PLACEHOLDER_INSTRUCTOR) {
      names.push(trimmed);
    }
  }
  return names;
}

/**
 * Matches a lowercased instructor name against a trimmed, lowercased search keyword via
 * direct substring inclusion or all whitespace-separated query tokens matching within that name.
 */
export function matchesInstructorName(
  instructorLower: string,
  keyword: string,
  tokens?: readonly string[],
): boolean {
  if (keyword === "") return false;
  if (instructorLower.includes(keyword)) return true;
  const queryTokens = tokens ?? keyword.split(/\s+/).filter(Boolean);
  if (queryTokens.length <= 1) return false;
  return queryTokens.every((token) => instructorLower.includes(token));
}

function collectFallbackInstructors(
  course: Course,
  selectedTerm: TermFilter,
): { display: string[]; lower: string[] } {
  const display: string[] = [];
  const lower: string[] = [];
  const seen = new Set<string>();
  for (const section of course.sections) {
    if (selectedTerm !== "ALL" && section.term !== selectedTerm) continue;
    for (const name of parseInstructorNames(section.instructor)) {
      const nameLower = name.toLowerCase();
      if (!seen.has(nameLower)) {
        seen.add(nameLower);
        display.push(name);
        lower.push(nameLower);
      }
    }
  }
  return { display, lower };
}

/** Returns whether any term-scoped instructor on the course matches the search keyword. */
export function matchesCourseInstructor(
  course: Course,
  keyword: string,
  selectedTerm: TermFilter,
  entry?: CourseIndexEntry,
  tokens?: readonly string[],
): boolean {
  if (keyword === "") return false;
  const instructorsLower = entry
    ? selectedTerm === "ALL"
      ? entry.instructorsLower
      : entry.instructorsLowerByTerm[selectedTerm]
    : collectFallbackInstructors(course, selectedTerm).lower;
  for (const nameLower of instructorsLower) {
    if (matchesInstructorName(nameLower, keyword, tokens)) return true;
  }
  return false;
}

/** Returns deduplicated display names of term-scoped instructors matching the search keyword. */
export function getMatchedInstructors(
  course: Course,
  keyword: string,
  selectedTerm: TermFilter,
  entry?: CourseIndexEntry,
  tokens?: readonly string[],
): string[] {
  if (keyword === "") return [];
  let display: readonly string[];
  let lower: readonly string[];
  if (entry) {
    display = selectedTerm === "ALL" ? entry.instructors : entry.instructorsByTerm[selectedTerm];
    lower =
      selectedTerm === "ALL" ? entry.instructorsLower : entry.instructorsLowerByTerm[selectedTerm];
  } else {
    const fallback = collectFallbackInstructors(course, selectedTerm);
    display = fallback.display;
    lower = fallback.lower;
  }
  const matched: string[] = [];
  for (let i = 0; i < lower.length; i += 1) {
    if (matchesInstructorName(lower[i]!, keyword, tokens)) {
      matched.push(display[i]!);
    }
  }
  return matched;
}

/** Verified catalog courses loaded by the "example timetable" button, all with valid meetings. */
export const EXAMPLE_CODES: readonly string[] = ["STA2001", "MAT2040", "DDA3020", "ACT3141"];

const MORNING_START = 8 * 60;
const MORNING_END = 12 * 60 + 30;
const AFTERNOON_END = 18 * 60;
const EVENING_END = 24 * 60;

export interface CourseCatalog {
  readonly courses: readonly Course[];
  readonly byCode: ReadonlyMap<string, Course>;
  readonly indexByCode: ReadonlyMap<string, CourseIndexEntry>;
  readonly exclusionIndex: ReadonlyMap<string, ReadonlySet<string>>;
}

/** Builds an O(1) course lookup index keyed by course code. */
export function buildCourseIndex(courses: readonly Course[]): Map<string, Course> {
  const byCode = new Map<string, Course>();
  for (const course of courses) {
    byCode.set(course.code, course);
  }
  return byCode;
}

/**
 * Precomputes per-course search/filter/section metadata once when the catalog loads so
 * typing, day/slot filtering, and conflict evaluation avoid repeated string/array allocations.
 */
export function buildCourseSearchIndex(courses: readonly Course[]): Map<string, CourseIndexEntry> {
  const indexByCode = new Map<string, CourseIndexEntry>();
  for (const course of courses) {
    const lec: Section[] = [];
    const tut: Section[] = [];
    const lab: Section[] = [];
    const the: Section[] = [];
    const sem: Section[] = [];

    const fallLec: Section[] = [];
    const fallTut: Section[] = [];
    const fallLab: Section[] = [];
    const fallThe: Section[] = [];
    const fallSem: Section[] = [];

    const springLec: Section[] = [];
    const springTut: Section[] = [];
    const springLab: Section[] = [];
    const springThe: Section[] = [];
    const springSem: Section[] = [];

    const instructors: string[] = [];
    const instructorsLower: string[] = [];
    const seenInstructors = new Set<string>();
    const fallInstructors: string[] = [];
    const fallInstructorsLower: string[] = [];
    const seenFallInstructors = new Set<string>();
    const springInstructors: string[] = [];
    const springInstructorsLower: string[] = [];
    const seenSpringInstructors = new Set<string>();

    let dayMask = 0;
    let slotMask = 0;
    let hasDefaultUsableTime = false;
    let usableLecture: Section | undefined;
    let firstLecture: Section | undefined;

    let fallDayMask = 0;
    let springDayMask = 0;
    let fallSlotMask = 0;
    let springSlotMask = 0;
    let hasFallUsableTime = false;
    let hasSpringUsableTime = false;
    let fallUsableLecture: Section | undefined;
    let fallFirstLecture: Section | undefined;
    let springUsableLecture: Section | undefined;
    let springFirstLecture: Section | undefined;

    for (const section of course.sections) {
      const isFall = section.term === "FALL";
      for (const name of parseInstructorNames(section.instructor)) {
        const lower = name.toLowerCase();
        if (!seenInstructors.has(lower)) {
          seenInstructors.add(lower);
          instructors.push(name);
          instructorsLower.push(lower);
        }
        if (isFall) {
          if (!seenFallInstructors.has(lower)) {
            seenFallInstructors.add(lower);
            fallInstructors.push(name);
            fallInstructorsLower.push(lower);
          }
        } else if (!seenSpringInstructors.has(lower)) {
          seenSpringInstructors.add(lower);
          springInstructors.push(name);
          springInstructorsLower.push(lower);
        }
      }
      switch (section.type) {
        case "LEC":
          lec.push(section);
          if (!firstLecture) firstLecture = section;
          if (isFall) {
            fallLec.push(section);
            if (!fallFirstLecture) fallFirstLecture = section;
          } else {
            springLec.push(section);
            if (!springFirstLecture) springFirstLecture = section;
          }
          break;
        case "TUT":
          tut.push(section);
          if (isFall) fallTut.push(section);
          else springTut.push(section);
          break;
        case "LAB":
          lab.push(section);
          if (isFall) fallLab.push(section);
          else springLab.push(section);
          break;
        case "THE":
          the.push(section);
          if (isFall) fallThe.push(section);
          else springThe.push(section);
          break;
        case "SEM":
          sem.push(section);
          if (isFall) fallSem.push(section);
          else springSem.push(section);
          break;
      }

      let sectionHasUsable = false;
      for (const meeting of section.meetings) {
        const usable = meeting.start < meeting.end;
        if (usable) {
          sectionHasUsable = true;
          hasDefaultUsableTime = true;
          if (isFall) hasFallUsableTime = true;
          else hasSpringUsableTime = true;
        }
        if (meeting.day >= 1 && meeting.day <= 6) {
          const dBit = 1 << meeting.day;
          dayMask |= dBit;
          if (usable) {
            if (isFall) fallDayMask |= dBit;
            else springDayMask |= dBit;
          }
        }
        let mSlot = 0;
        if (meeting.start < MORNING_END && meeting.end > MORNING_START) {
          mSlot |= TIME_SLOT_BIT.MORNING;
        }
        if (meeting.start < AFTERNOON_END && meeting.end > MORNING_END) {
          mSlot |= TIME_SLOT_BIT.AFTERNOON;
        }
        if (meeting.start < EVENING_END && meeting.end > AFTERNOON_END) {
          mSlot |= TIME_SLOT_BIT.EVENING;
        }
        if (mSlot !== 0) {
          slotMask |= mSlot;
          if (usable) {
            if (isFall) fallSlotMask |= mSlot;
            else springSlotMask |= mSlot;
          }
        }
      }
      if (section.type === "LEC" && sectionHasUsable) {
        if (!usableLecture) usableLecture = section;
        if (isFall) {
          if (!fallUsableLecture) fallUsableLecture = section;
        } else if (!springUsableLecture) {
          springUsableLecture = section;
        }
      }
    }

    const sectionsByType: Record<SectionType, readonly Section[]> = {
      LEC: lec,
      TUT: tut,
      LAB: lab,
      THE: the,
      SEM: sem,
    };

    const sectionsByTypeByTerm: Record<Term, Record<SectionType, readonly Section[]>> = {
      FALL: {
        LEC: fallLec,
        TUT: fallTut,
        LAB: fallLab,
        THE: fallThe,
        SEM: fallSem,
      },
      SPRING: {
        LEC: springLec,
        TUT: springTut,
        LAB: springLab,
        THE: springThe,
        SEM: springSem,
      },
    };

    indexByCode.set(course.code, {
      codeLower: course.code.toLowerCase(),
      nameLower: course.name.toLowerCase(),
      instructors,
      instructorsLower,
      instructorsByTerm: { FALL: fallInstructors, SPRING: springInstructors },
      instructorsLowerByTerm: { FALL: fallInstructorsLower, SPRING: springInstructorsLower },
      sectionsByType,
      sectionsByTypeByTerm,
      dayMask,
      slotMask,
      hasDefaultUsableTime,
      defaultLecture: usableLecture ?? firstLecture,
      dayMaskByTerm: { FALL: fallDayMask, SPRING: springDayMask },
      slotMaskByTerm: { FALL: fallSlotMask, SPRING: springSlotMask },
      hasUsableTimeByTerm: { FALL: hasFallUsableTime, SPRING: hasSpringUsableTime },
      defaultLectureByTerm: {
        FALL: fallUsableLecture ?? fallFirstLecture,
        SPRING: springUsableLecture ?? springFirstLecture,
      },
    });
  }
  return indexByCode;
}

/** Builds the complete pre-indexed CourseCatalog from an array of courses. */
export function buildCourseCatalog(courses: readonly Course[]): CourseCatalog {
  return {
    courses,
    byCode: buildCourseIndex(courses),
    indexByCode: buildCourseSearchIndex(courses),
    exclusionIndex: buildExclusionIndex(courses),
  };
}

let cachedCatalog: CourseCatalog | null = null;
let pendingCatalog: Promise<CourseCatalog> | null = null;

/** Returns the already-loaded catalog synchronously, or null if not yet loaded. */
export function getLoadedCourseCatalog(): CourseCatalog | null {
  return cachedCatalog;
}

async function fetchCompactCatalogPayload(): Promise<CompactCourseCatalog> {
  const response = await fetch(COURSE_CATALOG_URL);
  if (!response.ok) {
    throw new Error(`课程目录加载失败 (HTTP ${response.status})`);
  }
  return (await response.json()) as CompactCourseCatalog;
}

/**
 * Fetches the preloaded compact tuple JSON catalog, decodes courses, applies curated relations,
 * and caches both the in-flight promise and the pre-indexed result.
 */
export function loadCourseCatalog(): Promise<CourseCatalog> {
  if (cachedCatalog) return Promise.resolve(cachedCatalog);
  if (!pendingCatalog) {
    pendingCatalog = fetchCompactCatalogPayload()
      .then((payload) => {
        const courses = decodeCourseCatalog(payload);
        applyCuratedRelations(courses);
        const catalog = buildCourseCatalog(courses);
        cachedCatalog = catalog;
        return catalog;
      })
      .catch((error: unknown) => {
        pendingCatalog = null;
        throw error;
      });
  }
  return pendingCatalog;
}

/** Clears the cached catalog (for unit tests). */
export function resetCourseCatalogCache(): void {
  cachedCatalog = null;
  pendingCatalog = null;
}

/** Bounds (in minutes since midnight) for the custom catalog time-window filter. */
export const CUSTOM_TIME_WINDOW_MIN = 8 * 60;
export const CUSTOM_TIME_WINDOW_MAX = 22 * 60;

export interface TimeWindowRange {
  readonly startMin: number;
  readonly endMin: number;
}

export type CatalogSortField = "code" | "name" | "quota" | "sections" | "fit";
export type CatalogSortDirection = "asc" | "desc";

export interface CatalogSortOptions {
  readonly field: CatalogSortField;
  readonly direction: CatalogSortDirection;
  readonly selectedTerm: TermFilter;
  readonly searchIndex?: ReadonlyMap<string, CourseIndexEntry>;
  readonly fitMap?: ReadonlyMap<string, CourseFitResult>;
}

const FIT_SORT_RANK: Readonly<Record<FitStatus, number>> = {
  fit: 0,
  "no-time": 1,
  clash: 2,
  excluded: 3,
  selected: 4,
};

/**
 * Returns whether a course's school matches a multi-school selection.
 * An empty selection represents "all schools".
 */
export function matchesSchoolFilter(
  courseSchool: string,
  selectedSchools: ReadonlySet<string> | readonly string[],
): boolean {
  if (Array.isArray(selectedSchools)) {
    return selectedSchools.length === 0 || selectedSchools.includes(courseSchool);
  }
  const set = selectedSchools as ReadonlySet<string>;
  return set.size === 0 || set.has(courseSchool);
}

/**
 * Returns whether a section's effective meetings satisfy a custom clock window `[startMin, endMin]`
 * and optional weekday bitmask. Every usable meeting in the section must fall within the window
 * (`start >= startMin && end <= endMin`), and when `selectedDayMask !== 0`, at least one usable
 * meeting must occur on a selected weekday.
 */
export function matchesCustomTimeWindow(
  meetings: readonly Meeting[],
  window: TimeWindowRange,
  selectedDayMask = 0,
): boolean {
  if (window.startMin >= window.endMin) return false;
  let usableCount = 0;
  let hasMatchingDay = selectedDayMask === 0;
  for (const meeting of meetings) {
    if (!isUsableMeeting(meeting)) continue;
    usableCount += 1;
    if (meeting.start < window.startMin || meeting.end > window.endMin) {
      return false;
    }
    if (!hasMatchingDay && meeting.day >= 1 && meeting.day <= 6) {
      if ((selectedDayMask & (1 << meeting.day)) !== 0) {
        hasMatchingDay = true;
      }
    }
  }
  return usableCount > 0 && hasMatchingDay;
}

/** Counts how many sections a course offers in the active term filter. */
export function countSectionsForTerm(
  course: Course,
  selectedTerm: TermFilter,
  entry?: CourseIndexEntry,
): number {
  if (entry) {
    const byType =
      selectedTerm === "ALL" ? entry.sectionsByType : entry.sectionsByTypeByTerm[selectedTerm];
    let total = 0;
    for (const type of SECTION_TYPES) {
      total += byType[type].length;
    }
    return total;
  }
  if (selectedTerm === "ALL") return course.sections.length;
  let total = 0;
  for (const section of course.sections) {
    if (section.term === selectedTerm) total += 1;
  }
  return total;
}

/**
 * Returns a deterministically sorted copy of `courses` according to the selected catalog sort field
 * and direction, breaking ties by course code ascending.
 */
export function sortCatalogCourses(
  courses: readonly Course[],
  options: CatalogSortOptions,
): Course[] {
  const { field, direction, selectedTerm, searchIndex, fitMap } = options;
  const dir = direction === "asc" ? 1 : -1;
  const sorted = [...courses];

  sorted.sort((a, b) => {
    let cmp = 0;
    switch (field) {
      case "code":
        cmp = a.code.localeCompare(b.code, "en");
        break;
      case "name":
        cmp = a.name.localeCompare(b.name, "zh-Hans-CN", { sensitivity: "base" });
        break;
      case "quota":
        cmp = a.quota - b.quota;
        break;
      case "sections": {
        const countA = countSectionsForTerm(a, selectedTerm, searchIndex?.get(a.code));
        const countB = countSectionsForTerm(b, selectedTerm, searchIndex?.get(b.code));
        cmp = countA - countB;
        break;
      }
      case "fit": {
        const rankA = FIT_SORT_RANK[fitMap?.get(a.code)?.status ?? "fit"];
        const rankB = FIT_SORT_RANK[fitMap?.get(b.code)?.status ?? "fit"];
        cmp = rankA - rankB;
        break;
      }
    }
    if (cmp !== 0) return cmp * dir;
    return a.code.localeCompare(b.code, "en");
  });

  return sorted;
}
