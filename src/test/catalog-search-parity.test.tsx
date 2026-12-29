import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ControlPanel } from "@/components/schedule/ControlPanel";
import {
  buildCourseCatalog,
  countSectionsForTerm,
  matchesCustomTimeWindow,
  matchesSchoolFilter,
  sortCatalogCourses,
} from "@/lib/schedule/catalog";
import { COURSES } from "@/lib/schedule/courses";
import * as scheduleState from "@/lib/schedule/state";
import { addCourse, EMPTY_STATE, type CourseFitResult } from "@/lib/schedule/state";
import type { Course, PlanState, TermFilter } from "@/lib/schedule/types";

const noop = () => undefined;

function makeCourse(overrides: Partial<Course> & Pick<Course, "code" | "name">): Course {
  return {
    credits: 3,
    language: "English",
    quota: 60,
    school: "SDS",
    level: "UG",
    terms: ["FALL"],
    prerequisites: [],
    exclusions: [],
    note: "",
    sections: [
      {
        id: "FALL_L01",
        term: "FALL",
        type: "LEC",
        label: "LEC 01",
        instructor: "Alice ZHANG",
        meetings: [{ day: 1, start: 630, end: 710, location: "TA 101" }],
      },
    ],
    ...overrides,
  };
}

function renderControlPanel({
  courses = COURSES,
  allCourses = courses,
  state = EMPTY_STATE,
  selectedTerm = "ALL" as TermFilter,
}: {
  courses?: readonly Course[];
  allCourses?: readonly Course[];
  state?: PlanState;
  selectedTerm?: TermFilter;
} = {}) {
  const catalog = buildCourseCatalog(allCourses);
  return render(
    <ControlPanel
      courses={courses}
      allCourses={allCourses}
      courseByCode={catalog.byCode}
      courseIndexByCode={catalog.indexByCode}
      exclusionIndex={catalog.exclusionIndex}
      selectedTerm={selectedTerm}
      onSelectTerm={noop}
      selectedLevel="ALL"
      onSelectLevel={noop}
      state={state}
      conflictCodes={new Set()}
      exclusionCodes={new Set()}
      onAdd={noop}
      onRemove={noop}
      onPick={noop}
      onColors={noop}
      onMeetings={noop}
      onResetMeetings={noop}
      onLoadExample={noop}
    />,
  );
}

describe("catalog pure filtering and sorting helpers", () => {
  it("matches multi-school selections with arrays and Sets", () => {
    expect(matchesSchoolFilter("SDS", [])).toBe(true);
    expect(matchesSchoolFilter("SDS", new Set())).toBe(true);
    expect(matchesSchoolFilter("SDS", ["SDS", "SSE"])).toBe(true);
    expect(matchesSchoolFilter("SME", ["SDS", "SSE"])).toBe(false);
    expect(matchesSchoolFilter("SSE", new Set(["SDS", "SSE"]))).toBe(true);
    expect(matchesSchoolFilter("HSS", new Set(["SDS", "SSE"]))).toBe(false);
  });

  it("matches custom time windows using full-section containment and optional weekday mask", () => {
    const window10to12 = { startMin: 10 * 60, endMin: 12 * 60 };
    expect(
      matchesCustomTimeWindow(
        [
          { day: 1, start: 10 * 60 + 30, end: 11 * 60 + 50, location: "A101" },
          { day: 3, start: 10 * 60 + 30, end: 11 * 60 + 50, location: "A101" },
        ],
        window10to12,
      ),
    ).toBe(true);

    // Rejects section if any usable meeting starts before the custom window
    expect(
      matchesCustomTimeWindow(
        [
          { day: 1, start: 8 * 60 + 30, end: 9 * 60 + 50, location: "A101" },
          { day: 3, start: 10 * 60 + 30, end: 11 * 60 + 50, location: "A101" },
        ],
        window10to12,
      ),
    ).toBe(false);

    // Respects weekday bitmask
    const tuesdayMask = 1 << 2;
    expect(
      matchesCustomTimeWindow(
        [{ day: 1, start: 10 * 60 + 30, end: 11 * 60 + 50, location: "A101" }],
        window10to12,
        tuesdayMask,
      ),
    ).toBe(false);
    expect(
      matchesCustomTimeWindow(
        [{ day: 2, start: 10 * 60 + 30, end: 11 * 60 + 50, location: "A101" }],
        window10to12,
        tuesdayMask,
      ),
    ).toBe(true);

    // Rejects invalid windows and empty/unusable meetings
    expect(matchesCustomTimeWindow([], window10to12)).toBe(false);
    expect(
      matchesCustomTimeWindow(
        [{ day: 1, start: 10 * 60, end: 10 * 60, location: "" }],
        window10to12,
      ),
    ).toBe(false);
    expect(
      matchesCustomTimeWindow(
        [{ day: 1, start: 10 * 60 + 30, end: 11 * 60 + 50, location: "A101" }],
        { startMin: 14 * 60, endMin: 12 * 60 },
      ),
    ).toBe(false);
  });

  it("counts term-scoped sections and sorts deterministically across all five sort fields", () => {
    const courseA = makeCourse({
      code: "CSC2001",
      name: "Algorithms",
      quota: 120,
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "Prof A",
          meetings: [{ day: 1, start: 630, end: 710, location: "A101" }],
        },
        {
          id: "FALL_T01",
          term: "FALL",
          type: "TUT",
          label: "TUT 01",
          instructor: "TA A",
          meetings: [{ day: 3, start: 630, end: 710, location: "A102" }],
        },
        {
          id: "SPRING_L01",
          term: "SPRING",
          type: "LEC",
          label: "LEC 01",
          instructor: "Prof A",
          meetings: [{ day: 2, start: 630, end: 710, location: "A103" }],
        },
      ],
    });
    const courseB = makeCourse({
      code: "ACT1001",
      name: "Accounting",
      quota: 40,
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "Prof B",
          meetings: [{ day: 4, start: 630, end: 710, location: "B101" }],
        },
      ],
    });
    const courseC = makeCourse({
      code: "MAT3001",
      name: "Linear Algebra",
      quota: 80,
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "Prof C",
          meetings: [{ day: 5, start: 630, end: 710, location: "C101" }],
        },
        {
          id: "FALL_L02",
          term: "FALL",
          type: "LEC",
          label: "LEC 02",
          instructor: "Prof C2",
          meetings: [{ day: 5, start: 810, end: 890, location: "C102" }],
        },
        {
          id: "FALL_T01",
          term: "FALL",
          type: "TUT",
          label: "TUT 01",
          instructor: "TA C",
          meetings: [{ day: 2, start: 810, end: 890, location: "C103" }],
        },
      ],
    });

    const list = [courseA, courseB, courseC];
    const catalog = buildCourseCatalog(list);

    expect(countSectionsForTerm(courseA, "ALL", catalog.indexByCode.get("CSC2001"))).toBe(3);
    expect(countSectionsForTerm(courseA, "FALL", catalog.indexByCode.get("CSC2001"))).toBe(2);
    expect(countSectionsForTerm(courseA, "SPRING")).toBe(1);

    expect(
      sortCatalogCourses(list, { field: "code", direction: "asc", selectedTerm: "ALL" }).map(
        (c) => c.code,
      ),
    ).toEqual(["ACT1001", "CSC2001", "MAT3001"]);
    expect(
      sortCatalogCourses(list, { field: "code", direction: "desc", selectedTerm: "ALL" }).map(
        (c) => c.code,
      ),
    ).toEqual(["MAT3001", "CSC2001", "ACT1001"]);

    expect(
      sortCatalogCourses(list, { field: "name", direction: "asc", selectedTerm: "ALL" }).map(
        (c) => c.code,
      ),
    ).toEqual(["ACT1001", "CSC2001", "MAT3001"]);

    expect(
      sortCatalogCourses(list, { field: "quota", direction: "desc", selectedTerm: "ALL" }).map(
        (c) => c.code,
      ),
    ).toEqual(["CSC2001", "MAT3001", "ACT1001"]);

    expect(
      sortCatalogCourses(list, {
        field: "sections",
        direction: "desc",
        selectedTerm: "FALL",
        searchIndex: catalog.indexByCode,
      }).map((c) => c.code),
    ).toEqual(["MAT3001", "CSC2001", "ACT1001"]);

    const fitMap = new Map<string, CourseFitResult>([
      ["ACT1001", { status: "clash", picks: null }],
      ["CSC2001", { status: "excluded", picks: null }],
      ["MAT3001", { status: "fit", picks: { LEC: "FALL_L01" } }],
    ]);
    expect(
      sortCatalogCourses(list, {
        field: "fit",
        direction: "asc",
        selectedTerm: "ALL",
        fitMap,
      }).map((c) => c.code),
    ).toEqual(["MAT3001", "ACT1001", "CSC2001"]);
  });
});

describe("ControlPanel multi-school and custom time-window filters", () => {
  it("supports multi-select toggles across all 10 catalog schools and updates collapsed summary", () => {
    const distinctSchools = Array.from(new Set(COURSES.map((c) => c.school)));
    expect(distinctSchools.length).toBeGreaterThanOrEqual(10);

    renderControlPanel();
    fireEvent.click(screen.getByRole("button", { name: /筛选/ }));

    const schoolGroup = screen.getByRole("group", { name: "学院筛选（可多选）" });
    for (const schoolName of distinctSchools) {
      expect(within(schoolGroup).getByRole("button", { name: schoolName })).toBeTruthy();
    }

    const sdsBtn = within(schoolGroup).getByRole("button", { name: "SDS" });
    const smeBtn = within(schoolGroup).getByRole("button", { name: "SME" });
    const allBtn = within(schoolGroup).getByRole("button", { name: "全部" });

    fireEvent.click(sdsBtn);
    fireEvent.click(smeBtn);
    expect(sdsBtn).toHaveAttribute("aria-pressed", "true");
    expect(smeBtn).toHaveAttribute("aria-pressed", "true");
    expect(allBtn).toHaveAttribute("aria-pressed", "false");

    const shownCodes = screen
      .getAllByTestId(/^available-/)
      .map((el) => el.getAttribute("data-testid")!.replace("available-", ""));
    expect(shownCodes.length).toBeGreaterThan(0);
    const byCode = new Map(COURSES.map((c) => [c.code, c]));
    for (const code of shownCodes) {
      expect(["SDS", "SME"]).toContain(byCode.get(code)?.school);
    }

    // Collapse drawer -> summary strip displays both selected schools
    fireEvent.click(screen.getByRole("button", { name: /^筛选/ }));
    expect(screen.getByText("SDS / SME")).toBeTruthy();

    // Reopen and clear via 全部
    fireEvent.click(screen.getByRole("button", { name: /^筛选/ }));
    fireEvent.click(
      within(screen.getByRole("group", { name: "学院筛选（可多选）" })).getByRole("button", {
        name: "全部",
      }),
    );
    expect(screen.queryAllByTestId(/^available-/)).toHaveLength(0);
  });

  it("filters by custom start/end clock window and validates invalid ranges", () => {
    const earlyCourse = makeCourse({
      code: "WIN1001",
      name: "Early Morning Class",
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "Prof Early",
          meetings: [{ day: 1, start: 8 * 60 + 30, end: 9 * 60 + 50, location: "A101" }],
        },
      ],
    });
    const middayCourse = makeCourse({
      code: "WIN2001",
      name: "Midday Class",
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "Prof Midday",
          meetings: [{ day: 2, start: 10 * 60 + 30, end: 11 * 60 + 50, location: "B202" }],
        },
      ],
    });
    const lateCourse = makeCourse({
      code: "WIN3001",
      name: "Evening Class",
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "Prof Late",
          meetings: [{ day: 2, start: 19 * 60, end: 20 * 60 + 50, location: "C303" }],
        },
      ],
    });

    renderControlPanel({ courses: [earlyCourse, middayCourse, lateCourse] });
    fireEvent.click(screen.getByRole("button", { name: /筛选/ }));
    fireEvent.click(screen.getByRole("button", { name: "自定义" }));

    const startInput = screen.getByLabelText("自定义开始时间");
    const endInput = screen.getByLabelText("自定义结束时间");
    expect(startInput).toHaveValue("08:00");
    expect(endInput).toHaveValue("22:00");

    // Narrow to 10:00–12:00 -> only WIN2001 matches
    fireEvent.change(startInput, { target: { value: "10:00" } });
    fireEvent.change(endInput, { target: { value: "12:00" } });
    expect(screen.queryByTestId("available-WIN1001")).toBeNull();
    expect(screen.getByTestId("available-WIN2001")).toBeTruthy();
    expect(screen.queryByTestId("available-WIN3001")).toBeNull();

    // Collapsed summary displays the custom range
    fireEvent.click(screen.getByRole("button", { name: /^筛选/ }));
    expect(screen.getByText("10:00–12:00")).toBeTruthy();

    // Reopen and set invalid range (start >= end)
    fireEvent.click(screen.getByRole("button", { name: /^筛选/ }));
    fireEvent.change(screen.getByLabelText("自定义开始时间"), { target: { value: "16:00" } });
    fireEvent.change(screen.getByLabelText("自定义结束时间"), { target: { value: "14:00" } });
    expect(screen.getByRole("alert").textContent).toContain("开始时间须早于结束时间");
    expect(screen.queryAllByTestId(/^available-/)).toHaveLength(0);
  });
});

describe("ControlPanel catalog sorting", () => {
  it("sorts search results by code, quota, sections, and conflict-free fit in asc/desc order", () => {
    const occupied = makeCourse({
      code: "OCC1000",
      name: "Occupied",
      quota: 50,
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "Prof O",
          meetings: [{ day: 1, start: 630, end: 710, location: "A101" }],
        },
      ],
    });
    const clashCourse = makeCourse({
      code: "SRT1001",
      name: "Alpha Clash",
      quota: 200,
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "Prof 1",
          meetings: [{ day: 1, start: 630, end: 710, location: "A102" }],
        },
      ],
    });
    const fitCourse = makeCourse({
      code: "SRT2002",
      name: "Zeta Fit",
      quota: 30,
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "Prof 2",
          meetings: [{ day: 3, start: 630, end: 710, location: "B201" }],
        },
        {
          id: "FALL_T01",
          term: "FALL",
          type: "TUT",
          label: "TUT 01",
          instructor: "TA 2",
          meetings: [{ day: 4, start: 630, end: 710, location: "B202" }],
        },
      ],
    });

    const fixture = [occupied, clashCourse, fitCourse];
    const state = addCourse(EMPTY_STATE, occupied);
    renderControlPanel({ courses: fixture, state });

    fireEvent.change(screen.getByLabelText("搜索课程"), { target: { value: "SRT" } });
    const getVisibleOrder = () =>
      screen
        .getAllByTestId(/^available-/)
        .map((el) => el.getAttribute("data-testid")!.replace("available-", ""));

    expect(getVisibleOrder()).toEqual(["SRT1001", "SRT2002"]);

    const sortSelect = screen.getByLabelText("课程排序方式");
    const dirBtn = screen.getByRole("button", { name: /切换排序方向/ });

    // Quota ascending: SRT2002 (30) before SRT1001 (200)
    fireEvent.change(sortSelect, { target: { value: "quota" } });
    expect(getVisibleOrder()).toEqual(["SRT2002", "SRT1001"]);

    // Toggle descending: SRT1001 (200) before SRT2002 (30)
    fireEvent.click(dirBtn);
    expect(getVisibleOrder()).toEqual(["SRT1001", "SRT2002"]);

    // Sections descending: SRT2002 (2 sections) before SRT1001 (1 section)
    fireEvent.change(sortSelect, { target: { value: "sections" } });
    expect(getVisibleOrder()).toEqual(["SRT2002", "SRT1001"]);

    // Fit ascending: SRT2002 (fit) before SRT1001 (clash)
    fireEvent.click(dirBtn); // back to asc
    fireEvent.change(sortSelect, { target: { value: "fit" } });
    expect(getVisibleOrder()).toEqual(["SRT2002", "SRT1001"]);
  });

  it("keeps fit evaluation lazy (<= 60 scans) when sorting by non-fit fields", () => {
    const fitSpy = vi.spyOn(scheduleState, "evaluateCourseFit");
    try {
      renderControlPanel();
      expect(fitSpy).toHaveBeenCalledTimes(0);

      fireEvent.change(screen.getByLabelText("搜索课程"), { target: { value: "CSC" } });
      fitSpy.mockClear();

      fireEvent.change(screen.getByLabelText("课程排序方式"), { target: { value: "quota" } });
      expect(fitSpy.mock.calls.length).toBeGreaterThan(0);
      expect(fitSpy.mock.calls.length).toBeLessThanOrEqual(60);
    } finally {
      fitSpy.mockRestore();
    }
  });
});

describe("AvailableCourseRow pre-add course details", () => {
  it("inspects sections, instructors, rooms, times, and symmetric mutual exclusions before adding", () => {
    const selectedExcluded = makeCourse({
      code: "EX1001",
      name: "Already Selected Exclusion",
      exclusions: ["DET2001"],
    });
    const inspectedCourse = makeCourse({
      code: "DET2001",
      name: "Detailed Systems Course",
      prerequisites: ["CSC1001"],
      exclusions: ["EX1002"],
      note: "Bring a laptop to lab sessions.",
      terms: ["FALL", "SPRING"],
      sections: [
        {
          id: "FALL_L01",
          term: "FALL",
          type: "LEC",
          label: "LEC 01",
          instructor: "Dr. Ada LOVELACE; Dr. Alan TURING",
          meetings: [
            { day: 1, start: 630, end: 710, location: "TB 201" },
            { day: 3, start: 630, end: 710, location: "TB 201" },
          ],
        },
        {
          id: "FALL_T01",
          term: "FALL",
          type: "TUT",
          label: "TUT 01",
          instructor: "Grace HOPPER",
          meetings: [{ day: 5, start: 810, end: 860, location: "TD 305" }],
        },
        {
          id: "SPRING_L01",
          term: "SPRING",
          type: "LEC",
          label: "LEC 01",
          instructor: "Spring Prof",
          meetings: [{ day: 2, start: 900, end: 980, location: "TC 404" }],
        },
      ],
    });

    const state = addCourse(EMPTY_STATE, selectedExcluded);
    renderControlPanel({
      courses: [selectedExcluded, inspectedCourse],
      state,
      selectedTerm: "FALL",
    });

    fireEvent.change(screen.getByLabelText("搜索课程"), { target: { value: "DET2001" } });

    const inspectBtn = screen.getByRole("button", { name: "查看 DET2001 课程详情" });
    expect(inspectBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("course-details-DET2001")).toBeNull();

    fireEvent.click(inspectBtn);
    expect(inspectBtn).toHaveAttribute("aria-expanded", "true");

    const detailsRegion = screen.getByRole("region", { name: "DET2001 课程详情" });
    expect(detailsRegion.textContent).toContain("LEC 01");
    expect(detailsRegion.textContent).toContain("TUT 01");
    expect(detailsRegion.textContent).toContain("Dr. Ada LOVELACE");
    expect(detailsRegion.textContent).toContain("Dr. Alan TURING");
    expect(detailsRegion.textContent).toContain("Grace HOPPER");
    expect(detailsRegion.textContent).toContain("TB 201");
    expect(detailsRegion.textContent).toContain("TD 305");
    expect(detailsRegion.textContent).toContain("周一/周三 10:30–11:50");
    expect(detailsRegion.textContent).toContain("周五 13:30–14:20");
    // Symmetric exclusion EX1001 (selected) and direct exclusion EX1002
    expect(detailsRegion.textContent).toContain("EX1001（已选）");
    expect(detailsRegion.textContent).toContain("EX1002");
    expect(detailsRegion.textContent).toContain("CSC1001");
    expect(detailsRegion.textContent).toContain("Bring a laptop to lab sessions.");
    // SPRING section is not leaked when selectedTerm is FALL
    expect(detailsRegion.textContent).not.toContain("TC 404");
    expect(detailsRegion.textContent).not.toContain("Spring Prof");

    // Collapsing via the inner 收起 button restores focus to the inspect toggle button
    const innerCollapse = within(detailsRegion).getByRole("button", { name: "收起" });
    innerCollapse.focus();
    fireEvent.click(innerCollapse);
    expect(screen.queryByTestId("course-details-DET2001")).toBeNull();
    expect(document.activeElement).toBe(inspectBtn);
  });
});

describe("ControlPanel keyboard focus preservation on filter actions", () => {
  it("transfers focus to a surviving control when top-bar 重置, drawer 清空筛选, empty-state 清空筛选条件, or Escape closes filters", () => {
    renderControlPanel();
    const searchInput = screen.getByLabelText("搜索课程");

    // 1. Top-bar 重置 button unmounts on click -> focus moves to search input
    fireEvent.change(searchInput, { target: { value: "CSC3050" } });
    const topResetBtn = screen.getByRole("button", { name: "重置" });
    topResetBtn.focus();
    fireEvent.click(topResetBtn);
    expect(screen.queryByRole("button", { name: "重置" })).toBeNull();
    expect(document.activeElement).toBe(searchInput);

    // 2. Empty-results 清空筛选条件 button unmounts on click -> focus moves to search input
    fireEvent.change(searchInput, { target: { value: "ZZZZ9999" } });
    const emptyResetBtn = screen.getByRole("button", { name: "清空筛选条件" });
    emptyResetBtn.focus();
    fireEvent.click(emptyResetBtn);
    expect(screen.queryByRole("button", { name: "清空筛选条件" })).toBeNull();
    expect(document.activeElement).toBe(searchInput);

    // 3. Drawer 清空筛选 button unmounts on click -> focus moves to search input
    const filterToggle = screen.getByRole("button", { name: /筛选/ });
    fireEvent.click(filterToggle);
    fireEvent.click(screen.getByRole("button", { name: "周一" }));
    const drawerResetBtn = screen.getByRole("button", { name: "清空筛选" });
    drawerResetBtn.focus();
    fireEvent.click(drawerResetBtn);
    expect(screen.queryByRole("button", { name: "清空筛选" })).toBeNull();
    expect(document.activeElement).toBe(searchInput);

    // 4. Pressing Escape while focus is inside the advanced filter drawer moves focus to 筛选 toggle
    const mondayBtn = screen.getByRole("button", { name: "周一" });
    mondayBtn.focus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("advanced-filters")).toBeNull();
    expect(document.activeElement).toBe(filterToggle);
  });
});
