import type { Course } from "./types";

/** Courses loaded by the "example timetable" button: one time clash and one exclusion pair. */
export const EXAMPLE_CODES: readonly string[] = ["STA2001", "CSS3310", "ECO2121"];

export interface CourseCatalog {
  readonly courses: readonly Course[];
  readonly byCode: ReadonlyMap<string, Course>;
}

/** Builds an O(1) course lookup index keyed by course code. */
export function buildCourseIndex(courses: readonly Course[]): Map<string, Course> {
  const byCode = new Map<string, Course>();
  for (const course of courses) {
    byCode.set(course.code, course);
  }
  return byCode;
}

let cachedCatalog: CourseCatalog | null = null;
let pendingCatalog: Promise<CourseCatalog> | null = null;

/** Returns the already-loaded catalog synchronously, or null if not yet loaded. */
export function getLoadedCourseCatalog(): CourseCatalog | null {
  return cachedCatalog;
}

/**
 * Dynamically imports the course catalog chunk on demand and caches both the in-flight
 * promise and the indexed result so the ~440 kB catalog stays out of the initial bundle.
 */
export function loadCourseCatalog(): Promise<CourseCatalog> {
  if (cachedCatalog) return Promise.resolve(cachedCatalog);
  if (!pendingCatalog) {
    pendingCatalog = import("./courses")
      .then(({ COURSES }) => {
        const catalog: CourseCatalog = {
          courses: COURSES,
          byCode: buildCourseIndex(COURSES),
        };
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
