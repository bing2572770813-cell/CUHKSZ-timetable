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

import { Toaster } from "@/components/ui/sonner";
import { COURSES } from "@/lib/schedule/courses";
import { addCourse, EMPTY_STATE, setColors, setMeetings } from "@/lib/schedule/state";
import {
  createDefaultStore,
  getActiveSchedule,
  loadScheduleStore,
  saveScheduleStore,
  STORAGE_KEY,
} from "@/lib/schedule/storage";
import { encodeState } from "@/lib/schedule/url-state";
import { Route as IndexRoute } from "@/routes/index";

function makeRouter(initialEntries: string[]) {
  const testRootRoute = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <Toaster position="bottom-center" />
      </>
    ),
  });
  const testIndexRoute = createRoute({
    getParentRoute: () => testRootRoute,
    path: "/",
    ...(IndexRoute.options.validateSearch
      ? { validateSearch: IndexRoute.options.validateSearch }
      : {}),
    ...(IndexRoute.options.component ? { component: IndexRoute.options.component } : {}),
  });
  const history = createMemoryHistory({ initialEntries });
  const router = createRouter({
    routeTree: testRootRoute.addChildren([testIndexRoute]),
    history,
  });
  return { router, history };
}

describe("draft persistence and URL synchronization", () => {
  beforeEach(() => {
    window.localStorage.removeItem(STORAGE_KEY);
  });

  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.removeItem(STORAGE_KEY);
  });

  it("restores saved draft from localStorage on root URL and mirrors it to the URL", async () => {
    const course = COURSES.find((c) => c.code === "CSC3050")!;
    let saved = addCourse(EMPTY_STATE, course);
    saved = setColors(saved, course.code, { bg: "#123456", fg: "#ffffff" });
    saved = setMeetings(saved, course.code, course.sections[0]!.id, [
      { day: 2, start: 600, end: 680, location: "Lab 101" },
    ]);
    saveScheduleStore(createDefaultStore(saved));

    const { router } = makeRouter(["/"]);
    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(screen.getByTestId("summary").textContent).toContain("已选 1 门");
    });

    const expectedSearch = encodeState(saved);
    await waitFor(
      () => {
        expect(router.state.location.search).toEqual(expectedSearch);
      },
      { timeout: 1000 },
    );
  });

  it("applies URL-first precedence over an older localStorage draft", async () => {
    const localCourse = COURSES.find((c) => c.code === "CSC3050")!;
    const sharedCourse = COURSES.find((c) => c.code === "STA2001")!;
    saveScheduleStore(createDefaultStore(addCourse(EMPTY_STATE, localCourse)));

    const sharedSearch = encodeState(addCourse(EMPTY_STATE, sharedCourse));
    const { router } = makeRouter([`/?s=${encodeURIComponent(sharedSearch.s!)}`]);
    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(screen.getByTestId("summary").textContent).toContain("已选 1 门");
    });
    expect(screen.getAllByText("STA2001").length).toBeGreaterThan(0);
    expect(screen.queryByText("CSC3050")).toBeNull();
  });

  it("syncs state on browser Back and Forward without the 150ms effect reverting the URL", async () => {
    const courseA = COURSES.find((c) => c.code === "CSC3050")!;
    const courseB = COURSES.find((c) => c.code === "STA2001")!;
    const searchA = encodeState(addCourse(EMPTY_STATE, courseA));
    const searchB = encodeState(addCourse(EMPTY_STATE, courseB));

    const urlA = `/?s=${encodeURIComponent(searchA.s!)}`;
    const urlB = `/?s=${encodeURIComponent(searchB.s!)}`;
    const { router, history } = makeRouter([urlA, urlB]);
    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(screen.getAllByText("STA2001").length).toBeGreaterThan(0);
    });

    // Navigate Back to urlA
    act(() => {
      history.back();
    });

    await waitFor(() => {
      expect(screen.getAllByText("CSC3050").length).toBeGreaterThan(0);
    });

    // Wait longer than the 150ms debounce to confirm the URL is not reverted to searchB
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(router.state.location.search).toEqual(searchA);
    expect(screen.getAllByText("CSC3050").length).toBeGreaterThan(0);

    // Navigate Forward back to urlB
    act(() => {
      history.forward();
    });

    await waitFor(() => {
      expect(screen.getAllByText("STA2001").length).toBeGreaterThan(0);
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(router.state.location.search).toEqual(searchB);
  });

  it("clears localStorage when clearing the timetable and restores on undo", async () => {
    const course = COURSES.find((c) => c.code === "CSC3050")!;
    const saved = addCourse(EMPTY_STATE, course);
    saveScheduleStore(createDefaultStore(saved));

    const { router } = makeRouter(["/"]);
    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(screen.getByTestId("summary").textContent).toContain("已选 1 门");
    });

    fireEvent.click(screen.getByRole("button", { name: "清空课表" }));

    await waitFor(() => {
      expect(screen.getByTestId("summary").textContent).toContain("已选 0 门");
      const persisted = loadScheduleStore(COURSES);
      expect(getActiveSchedule(persisted).state.selections).toHaveLength(0);
    });

    const undoButton = await screen.findByRole("button", { name: "撤销" });
    fireEvent.click(undoButton);

    await waitFor(() => {
      expect(screen.getByTestId("summary").textContent).toContain("已选 1 门");
      const persisted = loadScheduleStore(COURSES);
      expect(getActiveSchedule(persisted).state.selections.map((s) => s.code)).toEqual(["CSC3050"]);
    });
  });
});
