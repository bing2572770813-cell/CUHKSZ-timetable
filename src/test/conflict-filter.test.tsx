import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ControlPanel } from "@/components/schedule/ControlPanel";
import { buildCourseCatalog } from "@/lib/schedule/catalog";
import { COURSES } from "@/lib/schedule/courses";
import * as scheduleState from "@/lib/schedule/state";
import {
  addCourse,
  blocksForTerm,
  EMPTY_STATE,
  resolveBlocks,
  setColors,
  setMeetings,
} from "@/lib/schedule/state";

const handler = () => undefined;

function renderPanel(
  state = addCourse(
    EMPTY_STATE,
    COURSES.find((c) => c.code === "CSC3050")!,
  ),
) {
  return render(
    <ControlPanel
      courses={COURSES}
      allCourses={COURSES}
      selectedTerm="ALL"
      onSelectTerm={handler}
      selectedLevel="ALL"
      onSelectLevel={handler}
      state={state}
      conflictCodes={new Set()}
      exclusionCodes={new Set()}
      onAdd={handler}
      onRemove={handler}
      onPick={handler}
      onColors={handler}
      onMeetings={handler}
      onResetMeetings={handler}
      onLoadExample={handler}
    />,
  );
}

/** 首屏只显示引导；搜索后才渲染课程行，所以每个用例先输入。 */
function search(value: string) {
  fireEvent.change(screen.getByLabelText("搜索课程"), { target: { value } });
}

describe("course list disclosure", () => {
  it("shows a prompt instead of thousands of rows before any criteria", () => {
    const { container } = renderPanel();
    expect(container.textContent).toContain("输入课号或课名开始");
    expect(screen.queryAllByTestId(/^available-/)).toHaveLength(0);
  });
});

describe("conflict-aware availability", () => {
  it("labels a course that cannot be placed at all as 时间冲突", () => {
    renderPanel();
    // CSC4107 only meets Mon/Wed 13:30–14:50, genuinely clashing with CSC3050.
    search("CSC4107");
    expect(screen.getByTestId("available-CSC4107").textContent).toContain("时间冲突");
  });

  it("labels a course without any timetable slot as 时间待定", () => {
    renderPanel();
    search("ACT3121");
    expect(screen.getByTestId("available-ACT3121").textContent).toContain("时间待定");
  });

  it("labels a course that still has a free section as 可无冲突加入", () => {
    renderPanel();
    search("MAT3007");
    expect(screen.getByTestId("available-MAT3007").textContent).toContain("可无冲突加入");
  });

  it("actually filters the list when 仅看无冲突可选课 is enabled", () => {
    renderPanel();
    search("CSC");
    const before = screen.getAllByTestId(/^available-/).length;

    fireEvent.click(screen.getByRole("button", { name: /仅看无冲突可选课/ }));

    expect(screen.queryByTestId("available-CSC4107")).toBeNull();
    expect(screen.getAllByTestId(/^available-/).length).toBeLessThan(before);
  });

  it("preserves conflict status when only a selected course color changes", () => {
    const initial = addCourse(
      EMPTY_STATE,
      COURSES.find((c) => c.code === "CSC3050")!,
    );
    const { rerender } = renderPanel(initial);
    search("CSC4107");
    expect(screen.getByTestId("available-CSC4107").textContent).toContain("时间冲突");

    const recolored = setColors(initial, "CSC3050", { bg: "#123456", fg: "#ffffff" });
    rerender(
      <ControlPanel
        courses={COURSES}
        allCourses={COURSES}
        selectedTerm="ALL"
        onSelectTerm={handler}
        selectedLevel="ALL"
        onSelectLevel={handler}
        state={recolored}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={handler}
        onRemove={handler}
        onPick={handler}
        onColors={handler}
        onMeetings={handler}
        onResetMeetings={handler}
        onLoadExample={handler}
      />,
    );
    expect(screen.getByTestId("available-CSC4107").textContent).toContain("时间冲突");
  });

  it("triggers 0 catalog fit scans on mount and 0 fit scans on color changes", () => {
    const catalog = buildCourseCatalog(COURSES);
    const initial = addCourse(EMPTY_STATE, catalog.byCode.get("CSC3050")!);
    const fitSpy = vi.spyOn(scheduleState, "evaluateCourseFit");
    const occSpy = vi.spyOn(scheduleState, "resolveOccupiedByDayFromSignature");

    try {
      const { rerender } = render(
        <ControlPanel
          courses={catalog.courses}
          allCourses={catalog.courses}
          courseByCode={catalog.byCode}
          courseIndexByCode={catalog.indexByCode}
          exclusionIndex={catalog.exclusionIndex}
          selectedTerm="ALL"
          onSelectTerm={handler}
          selectedLevel="ALL"
          onSelectLevel={handler}
          state={initial}
          conflictCodes={new Set()}
          exclusionCodes={new Set()}
          onAdd={handler}
          onRemove={handler}
          onPick={handler}
          onColors={handler}
          onMeetings={handler}
          onResetMeetings={handler}
          onLoadExample={handler}
        />,
      );

      // 1. Mounting with no active criteria must perform 0 fit evaluations across the 1,243-course catalog.
      expect(fitSpy).toHaveBeenCalledTimes(0);

      // 2. Searching evaluates fit only for the visible slice (<= 60 rows).
      search("CSC");
      expect(fitSpy.mock.calls.length).toBeGreaterThan(0);
      expect(fitSpy.mock.calls.length).toBeLessThanOrEqual(60);

      // 3. Changing only the color of a selected course must trigger 0 fit scans and 0 occupied-interval rebuilds.
      fitSpy.mockClear();
      occSpy.mockClear();
      const recolored = setColors(initial, "CSC3050", { bg: "#123456", fg: "#ffffff" });
      rerender(
        <ControlPanel
          courses={catalog.courses}
          allCourses={catalog.courses}
          courseByCode={catalog.byCode}
          courseIndexByCode={catalog.indexByCode}
          exclusionIndex={catalog.exclusionIndex}
          selectedTerm="ALL"
          onSelectTerm={handler}
          selectedLevel="ALL"
          onSelectLevel={handler}
          state={recolored}
          conflictCodes={new Set()}
          exclusionCodes={new Set()}
          onAdd={handler}
          onRemove={handler}
          onPick={handler}
          onColors={handler}
          onMeetings={handler}
          onResetMeetings={handler}
          onLoadExample={handler}
        />,
      );

      expect(fitSpy).toHaveBeenCalledTimes(0);
      expect(occSpy).toHaveBeenCalledTimes(0);
      expect(screen.getByTestId("available-CSC4107").textContent).toContain("时间冲突");
    } finally {
      fitSpy.mockRestore();
      occSpy.mockRestore();
    }
  });

  it("shows a clean loading state while the lazy catalog chunk is loading", () => {
    render(
      <ControlPanel
        courses={[]}
        allCourses={[]}
        catalogLoading
        selectedTerm="ALL"
        onSelectTerm={handler}
        selectedLevel="ALL"
        onSelectLevel={handler}
        state={EMPTY_STATE}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={handler}
        onRemove={handler}
        onPick={handler}
        onColors={handler}
        onMeetings={handler}
        onResetMeetings={handler}
        onLoadExample={handler}
      />,
    );
    expect(screen.getAllByText(/正在加载课程目录/).length).toBeGreaterThan(0);
  });
});

describe("selectedTerm accuracy in ControlPanel fitMap and filters", () => {
  const occupiedCourse = {
    code: "OCC1001",
    name: "已选秋季课",
    credits: 3,
    language: "English",
    quota: 50,
    school: "SDS",
    level: "UG" as const,
    terms: ["FALL" as const],
    prerequisites: [],
    exclusions: [],
    note: "",
    sections: [
      {
        id: "FALL_L01",
        term: "FALL" as const,
        type: "LEC" as const,
        label: "LEC 01",
        instructor: "TBA",
        meetings: [{ day: 1, start: 630, end: 710, location: "A101" }],
      },
    ],
  };

  const clashInFallFreeInSpring = {
    ...occupiedCourse,
    code: "TERM2001",
    name: "秋冲突春空闲",
    terms: ["FALL" as const, "SPRING" as const],
    sections: [
      {
        id: "FALL_L01",
        term: "FALL" as const,
        type: "LEC" as const,
        label: "LEC 01",
        instructor: "TBA",
        meetings: [{ day: 1, start: 630, end: 710, location: "A102" }],
      },
      {
        id: "SPRING_L01",
        term: "SPRING" as const,
        type: "LEC" as const,
        label: "LEC 01",
        instructor: "TBA",
        meetings: [{ day: 4, start: 900, end: 980, location: "B201" }],
      },
    ],
  };

  const noTimeInFallHasSpring = {
    ...occupiedCourse,
    code: "TERM2002",
    name: "秋无时间春有时间",
    terms: ["FALL" as const, "SPRING" as const],
    sections: [
      {
        id: "FALL_L01",
        term: "FALL" as const,
        type: "LEC" as const,
        label: "LEC 01",
        instructor: "TBA",
        meetings: [],
      },
      {
        id: "SPRING_L01",
        term: "SPRING" as const,
        type: "LEC" as const,
        label: "LEC 01",
        instructor: "TBA",
        meetings: [{ day: 2, start: 540, end: 620, location: "C301" }],
      },
    ],
  };

  const fixtureCourses = [occupiedCourse, clashInFallFreeInSpring, noTimeInFallHasSpring];

  it("evaluates clash and no-time strictly against the selectedTerm sections", () => {
    const state = addCourse(EMPTY_STATE, occupiedCourse);
    render(
      <ControlPanel
        courses={fixtureCourses}
        allCourses={fixtureCourses}
        selectedTerm="FALL"
        onSelectTerm={handler}
        selectedLevel="ALL"
        onSelectLevel={handler}
        state={state}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={handler}
        onRemove={handler}
        onPick={handler}
        onColors={handler}
        onMeetings={handler}
        onResetMeetings={handler}
        onLoadExample={handler}
      />,
    );

    search("TERM");
    expect(screen.getByTestId("available-TERM2001").textContent).toContain("时间冲突");
    expect(screen.getByTestId("available-TERM2002").textContent).toContain("时间待定");
  });

  it("filters by weekday using only sections belonging to selectedTerm", () => {
    render(
      <ControlPanel
        courses={fixtureCourses}
        allCourses={fixtureCourses}
        selectedTerm="FALL"
        onSelectTerm={handler}
        selectedLevel="ALL"
        onSelectLevel={handler}
        state={EMPTY_STATE}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={handler}
        onRemove={handler}
        onPick={handler}
        onColors={handler}
        onMeetings={handler}
        onResetMeetings={handler}
        onLoadExample={handler}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /筛选/ }));
    fireEvent.click(screen.getByRole("button", { name: "周四" }));
    // TERM2001 only meets on Thursday in SPRING, not FALL.
    expect(screen.queryByTestId("available-TERM2001")).toBeNull();
  });

  it("never leaks SPRING lecture times into the row summary when selectedTerm is FALL", () => {
    render(
      <ControlPanel
        courses={fixtureCourses}
        allCourses={fixtureCourses}
        selectedTerm="FALL"
        onSelectTerm={handler}
        selectedLevel="ALL"
        onSelectLevel={handler}
        state={EMPTY_STATE}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={handler}
        onRemove={handler}
        onPick={handler}
        onColors={handler}
        onMeetings={handler}
        onResetMeetings={handler}
        onLoadExample={handler}
      />,
    );

    search("TERM2002");
    const rowText = screen.getByTestId("available-TERM2002").textContent ?? "";
    expect(rowText).toContain("时间待定");
    expect(rowText).not.toContain("周二");
  });

  it("shows a term-mismatch notice and one-click switch in SelectedCourseCard", () => {
    const picked: Array<{ code: string; type: string; sectionId: string }> = [];
    const springState = addCourse(EMPTY_STATE, clashInFallFreeInSpring, { LEC: "SPRING_L01" });

    render(
      <ControlPanel
        courses={fixtureCourses}
        allCourses={fixtureCourses}
        selectedTerm="FALL"
        onSelectTerm={handler}
        selectedLevel="ALL"
        onSelectLevel={handler}
        state={springState}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={handler}
        onRemove={handler}
        onPick={(code, type, sectionId) => picked.push({ code, type, sectionId })}
        onColors={handler}
        onMeetings={handler}
        onResetMeetings={handler}
        onLoadExample={handler}
      />,
    );

    const card = screen.getByTestId("selected-TERM2001");
    expect(card.textContent).toContain("当前周历仅显示秋季班别");
    fireEvent.click(screen.getByRole("button", { name: "切到秋季班别" }));
    expect(picked).toEqual([{ code: "TERM2001", type: "LEC", sectionId: "FALL_L01" }]);
  });
});

describe("advanced filter drawer layout", () => {
  it("expands as a single-column stack without stray col-start-2 direct children", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /筛选/ }));

    const drawer = screen.getByTestId("advanced-filters");
    const directChildren = Array.from(drawer.children);
    expect(directChildren.length).toBeGreaterThanOrEqual(5);
    for (const child of directChildren) {
      expect(child.className).not.toContain("col-start-2");
    }
    expect(drawer.textContent).toContain("周历只画该学期的班别");
  });
});

describe("lazy fit checks and memo stability", () => {
  it("skips fittingPicks on initial mount when no filter criteria are active", () => {
    const initialState = addCourse(
      EMPTY_STATE,
      COURSES.find((c) => c.code === "CSC3050")!,
    );
    const blocks = blocksForTerm(resolveBlocks(initialState, COURSES), "ALL");
    const resolveSpy = vi.spyOn(scheduleState, "resolveBlocks");
    const fitSpy = vi.spyOn(scheduleState, "evaluateCourseFit");

    try {
      render(
        <ControlPanel
          courses={COURSES}
          allCourses={COURSES}
          blocks={blocks}
          selectedTerm="ALL"
          onSelectTerm={handler}
          selectedLevel="ALL"
          onSelectLevel={handler}
          state={initialState}
          conflictCodes={new Set()}
          exclusionCodes={new Set()}
          onAdd={handler}
          onRemove={handler}
          onPick={handler}
          onColors={handler}
          onMeetings={handler}
          onResetMeetings={handler}
          onLoadExample={handler}
        />,
      );

      expect(fitSpy).toHaveBeenCalledTimes(0);
      expect(resolveSpy).toHaveBeenCalledTimes(0);
    } finally {
      resolveSpy.mockRestore();
      fitSpy.mockRestore();
    }
  });

  it("does not recompute fit checks or ControlPanel resolveBlocks on setColors or location-only edits", () => {
    const csc3050 = COURSES.find((c) => c.code === "CSC3050")!;
    const initialState = addCourse(EMPTY_STATE, csc3050);
    const initialBlocks = blocksForTerm(resolveBlocks(initialState, COURSES), "ALL");

    const buildPanel = (nextState: typeof initialState, nextBlocks: typeof initialBlocks) => (
      <ControlPanel
        courses={COURSES}
        allCourses={COURSES}
        blocks={nextBlocks}
        selectedTerm="ALL"
        onSelectTerm={handler}
        selectedLevel="ALL"
        onSelectLevel={handler}
        state={nextState}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={handler}
        onRemove={handler}
        onPick={handler}
        onColors={handler}
        onMeetings={handler}
        onResetMeetings={handler}
        onLoadExample={handler}
      />
    );

    const { rerender } = render(buildPanel(initialState, initialBlocks));
    search("CSC");
    expect(screen.getByTestId("available-CSC4107").textContent).toContain("时间冲突");

    // Simulate a setColors edit (new state and new blocks with updated bg/fg).
    const recolored = setColors(initialState, "CSC3050", { bg: "#123456", fg: "#ffffff" });
    const recoloredBlocks = blocksForTerm(resolveBlocks(recolored, COURSES), "ALL");
    const resolveSpy = vi.spyOn(scheduleState, "resolveBlocks");
    const fitSpy = vi.spyOn(scheduleState, "evaluateCourseFit");

    try {
      rerender(buildPanel(recolored, recoloredBlocks));

      expect(fitSpy).toHaveBeenCalledTimes(0);
      expect(resolveSpy).toHaveBeenCalledTimes(0);
      expect(screen.getByTestId("available-CSC4107").textContent).toContain("时间冲突");

      // Simulate a location-only meeting edit (same day/start/end, different location).
      const firstLec = csc3050.sections.find((s) => s.type === "LEC")!;
      const locationEdited = setMeetings(
        recolored,
        "CSC3050",
        firstLec.id,
        firstLec.meetings.map((m) => ({ ...m, location: "New Room 999" })),
      );
      const locationEditedBlocks = blocksForTerm(resolveBlocks(locationEdited, COURSES), "ALL");
      resolveSpy.mockClear();
      fitSpy.mockClear();

      rerender(buildPanel(locationEdited, locationEditedBlocks));

      expect(fitSpy).toHaveBeenCalledTimes(0);
      expect(resolveSpy).toHaveBeenCalledTimes(0);
    } finally {
      resolveSpy.mockRestore();
      fitSpy.mockRestore();
    }
  });

  it("evaluates only the visible slice when 仅看无冲突可选课 is off and supports load-more pagination", () => {
    renderPanel();
    const fitSpy = vi.spyOn(scheduleState, "evaluateCourseFit");

    try {
      // A broad query matching >60 courses renders only the first 60 rows.
      search("1");

      expect(screen.getAllByTestId(/^available-/)).toHaveLength(60);
      expect(fitSpy.mock.calls.length).toBeLessThanOrEqual(60);

      fireEvent.click(screen.getByRole("button", { name: /显示更多/ }));
      expect(screen.getAllByTestId(/^available-/).length).toBeGreaterThan(60);
    } finally {
      fitSpy.mockRestore();
    }
  });
});
