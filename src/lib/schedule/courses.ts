import { decodeCourseCatalog, type CompactCourseCatalog } from "./catalogCodec";
import compactCatalog from "./courses.compact.json";
import { applyCuratedRelations } from "./relations";
import type { Course } from "./types";

const decodedCourses: Course[] = decodeCourseCatalog(
  compactCatalog as unknown as CompactCourseCatalog,
);

// The catalogue dump carries no exclusion columns; merge the hand-curated pairs on load.
applyCuratedRelations(decodedCourses);

export const COURSES: readonly Course[] = decodedCourses;

/** Verified catalog courses loaded by the "example timetable" button, all with valid meetings. */
export const EXAMPLE_CODES: readonly string[] = ["STA2001", "MAT2040", "DDA3020", "ACT3141"];
