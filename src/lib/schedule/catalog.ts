import { decodeCourseCatalog, type CompactCourseCatalog } from "./catalogCodec";
import catalogUrl from "./courses.compact.json?url";
import { applyCuratedRelations } from "./relations";
import { buildExclusionIndex } from "./state";
import {
  TIME_SLOT_BIT,
  type Course,
  type CourseIndexEntry,
  type Section,
  type SectionType,
  type Term,
} from "./types";

/** Hashed static asset URL for the compact tuple course catalog JSON (preloaded in `<head>`). */
export const COURSE_CATALOG_URL: string = catalogUrl;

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
