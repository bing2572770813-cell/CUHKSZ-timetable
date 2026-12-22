import fs from "node:fs";
import path from "node:path";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getCachedCatalog, loadCatalog, resetCatalogCache } from "@/lib/schedule/catalog-loader";
import {
  CATALOG_SUMMARIES,
  EXAMPLE_CODES,
  getCatalogSummary,
  TOTAL_COURSES,
} from "@/lib/schedule/catalog-meta";
import { COURSES } from "@/lib/schedule/courses";
import { addCourse, EMPTY_STATE, setColors, setMeetings, setPick } from "@/lib/schedule/state";
import { CUSTOM_SECTION_ID, type Course } from "@/lib/schedule/types";
import { encodeState } from "@/lib/schedule/url-state";
import { Route as IndexRoute } from "@/routes/index";

function mockCatalogResponse(data: readonly Course[] = COURSES): Response {
  return {
    ok: true,
    status: 200,
    json: async () => data,
  } as Response;
}

function renderIndexAt(initialEntry: string) {
  const queryClient = new QueryClient();
  // Use a minimal root route without external <link rel="stylesheet"> tags because
  // React 19 suspends indefinitely on stylesheets in jsdom.
  const testRootRoute = createRootRoute({
    component: Outlet,
  });
  const testIndexRoute = createRoute({
    getParentRoute: () => testRootRoute,
    path: "/",
    ...(IndexRoute.options.validateSearch
      ? { validateSearch: IndexRoute.options.validateSearch }
      : {}),
    ...(IndexRoute.options.component ? { component: IndexRoute.options.component } : {}),
  });
  const testRouteTree = testRootRoute.addChildren([testIndexRoute]);
  const history = createMemoryHistory({ initialEntries: [initialEntry] });
  const router = createRouter({
    routeTree: testRouteTree,
    history,
  });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...utils, router, history };
}

describe("static catalog isolation and pre-parsed courses.json integrity", () => {
  it("has no static import of COURSES in src/routes/index.tsx", () => {
    const indexPath = path.resolve(process.cwd(), "src/routes/index.tsx");
    const source = fs.readFileSync(indexPath, "utf8");
    expect(source).not.toMatch(/from\s+["']@\/lib\/schedule\/courses["']/);
    expect(source).not.toMatch(/from\s+["'][^"']*courses\.json["']/);
    expect(source).not.toMatch(/\bCOURSES\b/);
  });

  it("matches exact course, section, and meeting counts with integer minutes and curated exclusions", () => {
    const jsonPath = path.resolve(process.cwd(), "src/lib/schedule/courses.json");
    const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as Course[];

    expect(parsed).toHaveLength(1243);
    expect(TOTAL_COURSES).toBe(1243);

    let sectionCount = 0;
    let meetingCount = 0;
    for (const course of parsed) {
      for (const section of course.sections) {
        sectionCount += 1;
        for (const meeting of section.meetings) {
          meetingCount += 1;
          expect(Number.isInteger(meeting.day)).toBe(true);
          expect(Number.isInteger(meeting.start)).toBe(true);
          expect(Number.isInteger(meeting.end)).toBe(true);
          expect(meeting.day).toBeGreaterThanOrEqual(1);
          expect(meeting.day).toBeLessThanOrEqual(7);
          expect(meeting.start).toBeGreaterThanOrEqual(0);
          expect(meeting.end).toBeLessThanOrEqual(24 * 60);
          expect(meeting.start).toBeLessThanOrEqual(meeting.end);
        }
      }
    }

    expect(sectionCount).toBe(1698);
    expect(meetingCount).toBe(1331);

    const byCode = new Map(parsed.map((c) => [c.code, c]));
    expect(byCode.get("CSC1001")?.exclusions).toContain("CSC1003");
    expect(byCode.get("CSC1003")?.exclusions).toContain("CSC1001");
    expect(byCode.get("STA2001")?.exclusions).toContain("STA2001H");
    expect(byCode.get("STA2001H")?.exclusions).toContain("STA2001");
    expect(byCode.get("DDA3020")?.exclusions).toContain("DDA3020H");
    expect(byCode.get("DDA3020H")?.exclusions).toContain("DDA3020");
  });

  it("matches precomputed catalog-meta summaries against live COURSES for every (term, level)", () => {
    const terms = ["ALL", "FALL", "SPRING"] as const;
    const levels = ["ALL", "UG", "PG"] as const;

    for (const term of terms) {
      for (const level of levels) {
        const visible = COURSES.filter((course) => {
          const matchesTerm = term === "ALL" || course.terms.includes(term);
          const matchesLevel = level === "ALL" || course.level === level;
          return matchesTerm && matchesLevel;
        });
        const expectedSchools = Array.from(new Set(visible.map((c) => c.school)));
        const counts = new Map<string, number>();
        for (const c of visible) counts.set(c.school, (counts.get(c.school) ?? 0) + 1);
        const expectedTop = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);

        const summary = getCatalogSummary(term, level);
        expect(summary.total).toBe(visible.length);
        expect(summary.schools).toEqual(expectedSchools);
        expect(summary.topSchools).toEqual(expectedTop);
        expect(CATALOG_SUMMARIES[`${term}:${level}`]).toEqual(summary);
      }
    }
  });
});

describe("catalog-loader caching and deduplication", () => {
  beforeEach(() => {
    resetCatalogCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetCatalogCache();
  });

  it("deduplicates concurrent requests, caches results, and resets on failure", async () => {
    let resolveFetch!: (res: Response) => void;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(() => Promise.reject(new Error("offline")))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      );

    await expect(loadCatalog()).rejects.toThrow("offline");
    expect(getCachedCatalog()).toBeNull();

    const p1 = loadCatalog();
    const p2 = loadCatalog();
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    resolveFetch(mockCatalogResponse());
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(r2);
    expect(r1).toHaveLength(1243);
    expect(getCachedCatalog()).toBe(r1);

    const r3 = await loadCatalog();
    expect(r3).toBe(r1);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

describe("lazy catalog loading on / route", () => {
  beforeEach(() => {
    localStorage.clear();
    resetCatalogCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    resetCatalogCache();
  });

  it("downloads zero catalog bytes on initial load and when switching to degree progress", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(mockCatalogResponse());

    renderIndexAt("/");

    await waitFor(() => {
      expect(screen.getByText("共 1243 门课程")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /SME\s*274/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /SSE\s*267/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /HSS\s*241/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /MED\s*134/ })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /专业修读进度/ }));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("preserves ?s= and ?o= while hydrating a shared link and restores the exact PlanState", async () => {
    const sta = COURSES.find((c) => c.code === "STA2001")!;
    const eco = COURSES.find((c) => c.code === "ECO2121")!;
    let expectedState = addCourse(addCourse(EMPTY_STATE, sta), eco);
    expectedState = setPick(expectedState, "STA2001", "LEC", "FALL_L01");
    expectedState = setColors(expectedState, "ECO2121", { bg: "#123abc", fg: "#fefefe" });
    expectedState = setMeetings(expectedState, "STA2001", CUSTOM_SECTION_ID, [
      { day: 5, start: 600, end: 680, location: "Review Room" },
    ]);
    const search = encodeState(expectedState);
    const url = `/?s=${encodeURIComponent(search.s!)}&o=${encodeURIComponent(search.o!)}`;

    let resolveFetch!: (res: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const { router } = renderIndexAt(url);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    // Wait longer than the 150ms URL-sync debounce while catalog fetch is still pending.
    await new Promise((resolve) => setTimeout(resolve, 220));
    expect(router.state.location.search).toEqual({ s: search.s, o: search.o });

    await act(async () => {
      resolveFetch(mockCatalogResponse());
    });

    await waitFor(() => {
      expect(screen.getByTestId("summary").textContent).toContain("已选 2 门");
    });

    // After hydration completes, URL still encodes the exact restored PlanState.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 220));
    });
    expect(router.state.location.search).toEqual({ s: search.s, o: search.o });
  });

  it("loads the catalog when clicking a school chip and displays courses for that school", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(mockCatalogResponse());

    renderIndexAt("/");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /SME\s*274/ })).toBeInTheDocument();
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /SME\s*274/ }));

    await waitFor(() => {
      expect(screen.getByTestId("available-ACT2111")).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("loads the catalog when typing in the search box and displays matching courses", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(mockCatalogResponse());

    renderIndexAt("/");
    await waitFor(() => {
      expect(screen.getByLabelText("搜索课程")).toBeInTheDocument();
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("搜索课程"), { target: { value: "STA2001" } });

    await waitFor(() => {
      expect(screen.getByTestId("available-STA2001")).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("loads the catalog when clicking the example timetable button and populates EXAMPLE_CODES", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(mockCatalogResponse());

    renderIndexAt("/");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /载入示例课表/ })).toBeInTheDocument();
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /载入示例课表/ }));

    const existingExampleCount = EXAMPLE_CODES.filter((code) =>
      COURSES.some((c) => c.code === code),
    ).length;
    await waitFor(() => {
      expect(screen.getByTestId("summary").textContent).toContain(
        `已选 ${existingExampleCount} 门`,
      );
    });
    expect(screen.getAllByText("STA2001").length).toBeGreaterThan(0);
    expect(screen.getAllByText("MAT2040").length).toBeGreaterThan(0);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("shows an error alert with a retry button on fetch failure and recovers on retry", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(mockCatalogResponse());

    renderIndexAt("/");
    await waitFor(() => {
      expect(screen.getByLabelText("搜索课程")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("搜索课程"), { target: { value: "STA2001" } });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("课程目录加载失败");
    });
    const retryButton = screen.getByRole("button", { name: /重试/ });
    expect(retryButton).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(screen.getByTestId("available-STA2001")).toBeInTheDocument();
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
