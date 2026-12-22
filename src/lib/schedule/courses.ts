import coursesData from "./courses.json";
import type { Course } from "./types";

export { EXAMPLE_CODES } from "./catalog-meta";

/**
 * Pre-parsed course catalog backed by `courses.json` (integer minute timestamps and
 * curated exclusions already applied at build time). Kept as a convenience export for
 * tests and offline tools; runtime routes should load the catalog on demand via
 * `loadCatalog()` in `./catalog-loader`.
 */
export const COURSES: readonly Course[] = coursesData as readonly Course[];
