import catalogUrl from "./courses.json?url";
import type { Course } from "./types";

let cachedCatalog: readonly Course[] | null = null;
let inflightRequest: Promise<readonly Course[]> | null = null;

/** Returns the already-loaded catalog synchronously, or null if not fetched yet. */
export function getCachedCatalog(): readonly Course[] | null {
  return cachedCatalog;
}

/**
 * Fetches the pre-parsed course catalog JSON asset on demand, deduplicating concurrent
 * requests and caching the parsed array in memory. Clears the in-flight promise on error
 * so subsequent retry calls can re-fetch cleanly.
 */
export function loadCatalog(): Promise<readonly Course[]> {
  if (cachedCatalog) {
    return Promise.resolve(cachedCatalog);
  }
  if (!inflightRequest) {
    inflightRequest = fetch(catalogUrl)
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Failed to load course catalog (${response.status})`);
        }
        const data = (await response.json()) as readonly Course[];
        cachedCatalog = data;
        return data;
      })
      .catch((error) => {
        inflightRequest = null;
        throw error;
      });
  }
  return inflightRequest;
}

/** Clears cached catalog and in-flight state (intended for tests and explicit resets). */
export function resetCatalogCache(): void {
  cachedCatalog = null;
  inflightRequest = null;
}
