import "@testing-library/jest-dom/vitest";

import { COURSE_CATALOG_URL } from "@/lib/schedule/catalog";
import compactCatalog from "@/lib/schedule/courses.compact.json";

const compactCatalogJson = JSON.stringify(compactCatalog);
const originalFetch = globalThis.fetch?.bind(globalThis);

globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url =
    typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (url === COURSE_CATALOG_URL) {
    return Promise.resolve(
      new Response(compactCatalogJson, {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  }
  if (!originalFetch) {
    return Promise.reject(new Error(`Unexpected fetch in jsdom test: ${url}`));
  }
  return originalFetch(input, init);
};

Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
