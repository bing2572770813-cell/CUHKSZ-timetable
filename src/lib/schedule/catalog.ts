import { buildExclusionIndex } from "./state";
import {
  TIME_SLOT_BIT,
  type Course,
  type CourseIndexEntry,
  type Section,
  type SectionType,
} from "./types";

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

    let dayMask = 0;
    let slotMask = 0;
    let hasDefaultUsableTime = false;
    let usableLecture: Section | undefined;
    let firstLecture: Section | undefined;

    for (const section of course.sections) {
      switch (section.type) {
        case "LEC":
          lec.push(section);
          if (!firstLecture) firstLecture = section;
          break;
        case "TUT":
          tut.push(section);
          break;
        case "LAB":
          lab.push(section);
          break;
        case "THE":
          the.push(section);
          break;
        case "SEM":
          sem.push(section);
          break;
      }

      let sectionHasUsable = false;
      for (const meeting of section.meetings) {
        if (meeting.day >= 1 && meeting.day <= 6) {
          dayMask |= 1 << meeting.day;
        }
        if (meeting.start < meeting.end) {
          sectionHasUsable = true;
          hasDefaultUsableTime = true;
        }
        if (meeting.start < MORNING_END && meeting.end > MORNING_START) {
          slotMask |= TIME_SLOT_BIT.MORNING;
        }
        if (meeting.start < AFTERNOON_END && meeting.end > MORNING_END) {
          slotMask |= TIME_SLOT_BIT.AFTERNOON;
        }
        if (meeting.start < EVENING_END && meeting.end > AFTERNOON_END) {
          slotMask |= TIME_SLOT_BIT.EVENING;
        }
      }
      if (section.type === "LEC" && sectionHasUsable && !usableLecture) {
        usableLecture = section;
      }
    }

    const sectionsByType: Record<SectionType, readonly Section[]> = {
      LEC: lec,
      TUT: tut,
      LAB: lab,
      THE: the,
      SEM: sem,
    };

    indexByCode.set(course.code, {
      codeLower: course.code.toLowerCase(),
      nameLower: course.name.toLowerCase(),
      sectionsByType,
      dayMask,
      slotMask,
      hasDefaultUsableTime,
      defaultLecture: usableLecture ?? firstLecture,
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

/**
 * Dynamically imports the course catalog chunk on demand and caches both the in-flight
 * promise and the pre-indexed result so the ~428 kB catalog stays out of the initial bundle.
 */
export function loadCourseCatalog(): Promise<CourseCatalog> {
  if (cachedCatalog) return Promise.resolve(cachedCatalog);
  if (!pendingCatalog) {
    pendingCatalog = import("./courses")
      .then(({ COURSES }) => {
        const catalog = buildCourseCatalog(COURSES);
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
