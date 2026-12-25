import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ControlPanel } from "@/components/schedule/ControlPanel";
import { buildCourseCatalog } from "@/lib/schedule/catalog";
import { COURSES } from "@/lib/schedule/courses";
import * as scheduleState from "@/lib/schedule/state";
import { addCourse, EMPTY_STATE, setColors } from "@/lib/schedule/state";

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
    expect(container.textContent).toContain("输入课号、课名或教师开始");
    expect(screen.getByLabelText("搜索课程")).toHaveAttribute(
      "placeholder",
      "按课号、课名或教师搜索，如 STA2001",
    );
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

describe("instructor search and row display", () => {
  it("matches instructors case-insensitively and in reversed token order, and renders matched badges", () => {
    renderPanel(EMPTY_STATE);

    search("huang");
    const actRow = screen.getByTestId("available-ACT2111");
    expect(actRow.textContent).toContain("教师匹配");
    expect(actRow.textContent).toContain("Xinyi HUANG");
    expect(actRow.textContent).toContain("Kanyuan HUANG");

    // Reversed token order still matches single instructor names
    search("huang xinyi");
    const reversedRow = screen.getByTestId("available-ACT2111");
    expect(reversedRow.textContent).toContain("教师匹配");
    expect(reversedRow.textContent).toContain("Xinyi HUANG");
    expect(reversedRow.textContent).not.toContain("Kanyuan HUANG");

    // Semicolon-delimited co-taught instructors are individually searchable
    search("tsang waipong");
    const coTaughtRow = screen.getByTestId("available-ACT2111");
    expect(coTaughtRow.textContent).toContain("Waipong TSANG");
    expect(coTaughtRow.textContent).not.toContain("Paige CHEN");

    // Placeholder "待定" is excluded from instructor search
    search("待定");
    expect(screen.queryAllByTestId(/^available-/)).toHaveLength(0);
  });

  it("scopes instructor matches to selectedTerm on two-term courses", () => {
    const twoTermCourse = {
      code: "DUAL3001",
      name: "双学期测试课程",
      credits: 3,
      language: "English",
      quota: 50,
      school: "SME",
      level: "UG" as const,
      terms: ["FALL" as const, "SPRING" as const],
      prerequisites: [],
      exclusions: [],
      note: "",
      sections: [
        {
          id: "FALL_L01",
          term: "FALL" as const,
          type: "LEC" as const,
          label: "LEC 01",
          instructor: "Alice FALLPROF",
          meetings: [{ day: 1, start: 630, end: 710, location: "A101" }],
        },
        {
          id: "SPRING_L01",
          term: "SPRING" as const,
          type: "LEC" as const,
          label: "LEC 01",
          instructor: "Bob SPRINGPROF",
          meetings: [{ day: 2, start: 630, end: 710, location: "B101" }],
        },
      ],
    };

    const { rerender } = render(
      <ControlPanel
        courses={[twoTermCourse]}
        allCourses={[twoTermCourse]}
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

    search("SPRINGPROF");
    expect(screen.queryByTestId("available-DUAL3001")).toBeNull();

    search("FALLPROF");
    expect(screen.getByTestId("available-DUAL3001").textContent).toContain("Alice FALLPROF");

    rerender(
      <ControlPanel
        courses={[twoTermCourse]}
        allCourses={[twoTermCourse]}
        selectedTerm="SPRING"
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

    expect(screen.queryByTestId("available-DUAL3001")).toBeNull();
    search("SPRINGPROF");
    expect(screen.getByTestId("available-DUAL3001").textContent).toContain("Bob SPRINGPROF");
  });

  it("shows primary lecture instructor in metadata when searching by code and omits 待定", () => {
    const namedCourse = {
      code: "META1001",
      name: "有教师课程",
      credits: 3,
      language: "English",
      quota: 60,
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
          instructor: "Xinyi HUANG",
          meetings: [{ day: 1, start: 630, end: 710, location: "A101" }],
        },
      ],
    };
    const tbaCourse = {
      ...namedCourse,
      code: "META1002",
      name: "无教师课程",
      sections: [
        {
          id: "FALL_L01",
          term: "FALL" as const,
          type: "LEC" as const,
          label: "LEC 01",
          instructor: "待定",
          meetings: [{ day: 2, start: 630, end: 710, location: "A102" }],
        },
      ],
    };

    render(
      <ControlPanel
        courses={[namedCourse, tbaCourse]}
        allCourses={[namedCourse, tbaCourse]}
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

    search("META100");
    const namedRow = screen.getByTestId("available-META1001");
    expect(namedRow.textContent).toContain("Xinyi HUANG");
    expect(namedRow.textContent).not.toContain("教师匹配");

    const tbaRow = screen.getByTestId("available-META1002");
    expect(tbaRow.textContent).not.toContain("待定");
  });
});
