import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ControlPanel } from "@/components/schedule/ControlPanel";
import { SelectedCourseCard } from "@/components/schedule/SelectedCourseCard";
import { WeekCalendar } from "@/components/schedule/WeekCalendar";
import type { Slot } from "@/lib/schedule/conflicts";
import { COURSES } from "@/lib/schedule/courses";
import { EMPTY_STATE } from "@/lib/schedule/state";
import type { Block, Course, PlanState } from "@/lib/schedule/types";

const handler = () => undefined;

function renderCalendar(props: { hasSelections: boolean; termLabel?: string }) {
  return render(
    <WeekCalendar
      blocks={[]}
      slots={new Map()}
      conflictKeys={new Set()}
      hasSelections={props.hasSelections}
      {...(props.termLabel ? { termLabel: props.termLabel } : {})}
    />,
  );
}

describe("empty timetable message", () => {
  it("invites the user to add a course when nothing is selected", () => {
    renderCalendar({ hasSelections: false });
    expect(screen.getByText("从左侧加入课程，课表会显示在这里")).toBeTruthy();
  });

  it("explains that the current term has no sections instead of pretending the timetable is empty", () => {
    renderCalendar({ hasSelections: true, termLabel: "秋季" });
    expect(screen.getByText(/没有秋季班别/)).toBeTruthy();
    expect(screen.queryByText("从左侧加入课程，课表会显示在这里")).toBeNull();
  });

  it("points at missing meeting times when no term filter is active", () => {
    renderCalendar({ hasSelections: true });
    expect(screen.getByText(/先确认所选班别是否有上课时间/)).toBeTruthy();
  });
});

describe("selected course without meeting times", () => {
  const course: Course = {
    code: "TEST1000",
    name: "没有时间的课",
    credits: 3,
    language: "English",
    quota: 10,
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
        instructor: "TBA",
        meetings: [],
      },
    ],
  };
  const state: PlanState = {
    selections: [{ code: course.code, picks: { LEC: "FALL_L01" }, bg: "#2f6f5e", fg: "#ffffff" }],
    overrides: {},
  };

  it("warns that the section will not appear on the calendar", () => {
    render(
      <SelectedCourseCard
        course={course}
        selection={state.selections[0]!}
        state={state}
        hasConflict={false}
        hasExclusion={false}
        onPick={handler}
        onColors={handler}
        onMeetings={handler}
        onResetMeetings={handler}
        onRemove={handler}
      />,
    );
    expect(screen.getByText(/不会出现在周历上，也不参与冲突检测/)).toBeTruthy();
  });
});

describe("calendar blocks are reachable without a mouse", () => {
  const block: Block = {
    key: "CSC3050:FALL_L01:0",
    code: "CSC3050",
    sectionId: "FALL_L01",
    term: "FALL",
    label: "LEC 01",
    day: 1,
    start: 540,
    end: 620,
    location: "Teaching B 201",
    instructor: "Rui CHEN",
    bg: "#2f6f5e",
    fg: "#ffffff",
  };
  const slots = new Map<string, Slot>([["CSC3050:FALL_L01:0", { col: 0, cols: 1 }]]);

  it("is focusable and announces code, time, term and place", () => {
    render(<WeekCalendar blocks={[block]} slots={slots} conflictKeys={new Set()} hasSelections />);
    const item = screen.getByRole("group", { name: /CSC3050 LEC 01/ });
    expect(item.getAttribute("tabindex")).toBe("0");
    const label = item.getAttribute("aria-label") ?? "";
    expect(label).toContain("周一 9:00–10:20");
    expect(label).toContain("秋季");
    expect(label).toContain("Teaching B 201");
  });

  it("mentions the clash in the announced text", () => {
    render(
      <WeekCalendar
        blocks={[block]}
        slots={slots}
        conflictKeys={new Set([block.key])}
        hasSelections
      />,
    );
    expect(screen.getByRole("group", { name: /时间冲突/ })).toBeTruthy();
  });

  it("opens an inspector popover on click and supports switching section, color, focus, and removal", () => {
    const course: Course = {
      code: "CSC3050",
      name: "计算机体系结构",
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
          instructor: "Rui CHEN",
          meetings: [{ day: 1, start: 540, end: 620, location: "Teaching B 201" }],
        },
        {
          id: "FALL_L02",
          term: "FALL",
          type: "LEC",
          label: "LEC 02",
          instructor: "Wei LI",
          meetings: [{ day: 3, start: 630, end: 710, location: "Teaching A 101" }],
        },
      ],
    };
    const planState: PlanState = {
      selections: [{ code: "CSC3050", picks: { LEC: "FALL_L01" }, bg: "#2f6f5e", fg: "#ffffff" }],
      overrides: {},
    };
    const onPick = vi.fn();
    const onColors = vi.fn();
    const onRemove = vi.fn();
    const onFocusCourse = vi.fn();

    render(
      <WeekCalendar
        blocks={[block]}
        slots={slots}
        conflictKeys={new Set()}
        hasSelections
        courses={[course]}
        state={planState}
        onPick={onPick}
        onColors={onColors}
        onRemove={onRemove}
        onFocusCourse={onFocusCourse}
      />,
    );

    const item = screen.getByRole("group", { name: /CSC3050 LEC 01/ });
    fireEvent.click(item);

    const popover = screen.getByTestId("cal-block-popover");
    expect(popover.textContent).toContain("计算机体系结构");
    expect(popover.textContent).toContain("Teaching B 201");
    expect(popover.textContent).toContain("Rui CHEN");

    // Switch section directly from the calendar popover
    const select = screen.getByLabelText("CSC3050 LEC 班别（课表）") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "FALL_L02" } });
    expect(onPick).toHaveBeenCalledWith("CSC3050", "LEC", "FALL_L02");

    // Toggle color picker and pick a preset
    fireEvent.click(screen.getByRole("button", { name: /切换配色/ }));
    const presetButtons = screen.getAllByRole("button", { name: /CSC3050 配色/ });
    fireEvent.click(presetButtons[1]!);
    expect(onColors).toHaveBeenCalledTimes(1);

    // Focus course in sidebar
    fireEvent.click(screen.getByRole("button", { name: /在列表定位/ }));
    expect(onFocusCourse).toHaveBeenCalledWith("CSC3050");

    // Reopen via keyboard Enter and remove course
    fireEvent.keyDown(item, { key: "Enter" });
    expect(screen.getByTestId("cal-block-popover")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /移除课程/ }));
    expect(onRemove).toHaveBeenCalledWith("CSC3050");
  });

  it("shows exact overlapping course details in the popover when a block has a conflict", () => {
    const clashBlock: Block = {
      ...block,
      key: "MAT2041:FALL_L01:0",
      code: "MAT2041",
      label: "LEC 02",
      start: 560,
      end: 640,
      location: "Teaching A 102",
      instructor: "Lin ZHANG",
    };
    const clashSlots = new Map<string, Slot>([
      [block.key, { col: 0, cols: 2 }],
      [clashBlock.key, { col: 1, cols: 2 }],
    ]);

    render(
      <WeekCalendar
        blocks={[block, clashBlock]}
        slots={clashSlots}
        conflictKeys={new Set([block.key, clashBlock.key])}
        hasSelections
      />,
    );

    const item = screen.getByRole("group", { name: /CSC3050 LEC 01/ });
    fireEvent.keyDown(item, { key: " " });

    const popover = screen.getByTestId("cal-block-popover");
    expect(popover.textContent).toContain("时间冲突");
    expect(popover.textContent).toContain("MAT2041 LEC 02");
    expect(popover.textContent).toContain("周一 9:20–10:20");

    // Tooltip title and aria-description also surface exact colliding course and overlap slot
    expect(item.getAttribute("title")).toContain("周一 9:20–10:20 与 MAT2041 LEC 02 重叠");
    expect(item.getAttribute("aria-description")).toContain(
      "周一 9:20–10:20 与 MAT2041 LEC 02 重叠",
    );
  });

  it("highlights all sibling sessions (LEC/TUT/LAB) of the same course on hover and focus while dimming others", () => {
    const lecBlock: Block = { ...block, key: "CSC3050:FALL_L01:0", label: "LEC 01", day: 1 };
    const tutBlock: Block = {
      ...block,
      key: "CSC3050:FALL_T01:0",
      sectionId: "FALL_T01",
      label: "TUT 01",
      day: 3,
      start: 630,
      end: 680,
    };
    const otherBlock: Block = {
      ...block,
      key: "MAT2041:FALL_L01:0",
      code: "MAT2041",
      label: "LEC 01",
      day: 2,
      start: 540,
      end: 620,
    };
    const multiSlots = new Map<string, Slot>([
      [lecBlock.key, { col: 0, cols: 1 }],
      [tutBlock.key, { col: 0, cols: 1 }],
      [otherBlock.key, { col: 0, cols: 1 }],
    ]);

    render(
      <WeekCalendar
        blocks={[lecBlock, tutBlock, otherBlock]}
        slots={multiSlots}
        conflictKeys={new Set()}
        hasSelections
      />,
    );

    const lecEl = screen.getByRole("group", { name: /CSC3050 LEC 01/ });
    const tutEl = screen.getByRole("group", { name: /CSC3050 TUT 01/ });
    const otherEl = screen.getByRole("group", { name: /MAT2041 LEC 01/ });

    // Hover highlights both LEC and TUT of CSC3050 and dims MAT2041
    fireEvent.mouseEnter(lecEl);
    expect(lecEl.getAttribute("data-highlighted")).toBe("true");
    expect(tutEl.getAttribute("data-highlighted")).toBe("true");
    expect(otherEl.getAttribute("data-dimmed")).toBe("true");

    fireEvent.mouseLeave(lecEl);
    expect(lecEl.getAttribute("data-highlighted")).toBe("false");
    expect(tutEl.getAttribute("data-highlighted")).toBe("false");
    expect(otherEl.getAttribute("data-dimmed")).toBe("false");

    // Keyboard focus also highlights all sibling sessions and Escape clears focus
    fireEvent.focus(tutEl);
    expect(lecEl.getAttribute("data-highlighted")).toBe("true");
    expect(tutEl.getAttribute("data-highlighted")).toBe("true");
    expect(otherEl.getAttribute("data-dimmed")).toBe("true");

    fireEvent.keyDown(tutEl, { key: "Escape" });
    expect(lecEl.getAttribute("data-highlighted")).toBe("false");
    expect(tutEl.getAttribute("data-highlighted")).toBe("false");
    expect(otherEl.getAttribute("data-dimmed")).toBe("false");
  });

  it("does not enforce a rigid min-width that clips Saturday on mobile or in split view", () => {
    const { container } = render(
      <WeekCalendar blocks={[block]} slots={slots} conflictKeys={new Set()} hasSelections />,
    );
    expect(container.innerHTML).not.toContain("min-w-[680px]");
    expect(container.innerHTML).not.toContain("min-w-[460px]");
    expect(container.innerHTML).toContain("min-w-0");
  });

  it("ignores stale highlightedCode for a removed course so remaining blocks are not stuck dimmed", () => {
    render(
      <WeekCalendar
        blocks={[block]}
        slots={slots}
        conflictKeys={new Set()}
        hasSelections
        highlightedCode="REMOVED1001"
      />,
    );
    const rendered = screen.getByTestId("cal-block");
    expect(rendered.getAttribute("data-dimmed")).toBe("false");
    expect(rendered.getAttribute("data-highlighted")).toBe("false");
  });
});

describe("keyboard-first course search shortcuts", () => {
  function renderPanel() {
    return render(
      <ControlPanel
        courses={COURSES.slice(0, 20)}
        allCourses={COURSES.slice(0, 20)}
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
  }

  it("focuses search on / and Cmd/Ctrl+K, ignores / inside text inputs, and clears then blurs on Escape", () => {
    renderPanel();
    const searchInput = screen.getByLabelText("搜索课程") as HTMLInputElement;
    expect(screen.getByTestId("search-shortcut-hint").textContent).toBe("/");

    // Pressing `/` on window focuses search input
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(searchInput);

    // Typing a query replaces the shortcut hint with a clear button
    fireEvent.change(searchInput, { target: { value: "CSC" } });
    expect(screen.queryByTestId("search-shortcut-hint")).toBeNull();
    expect(screen.getByRole("button", { name: "清空搜索" })).toBeTruthy();

    // First Escape clears the query while keeping focus
    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(searchInput.value).toBe("");
    expect(document.activeElement).toBe(searchInput);

    // Second Escape blurs the search input
    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(document.activeElement).not.toBe(searchInput);

    // Pressing `/` inside another input does NOT steal focus
    const externalInput = document.createElement("input");
    document.body.appendChild(externalInput);
    externalInput.focus();
    fireEvent.keyDown(externalInput, { key: "/" });
    expect(document.activeElement).toBe(externalInput);

    // Pressing Ctrl+K focuses search even from another input
    fireEvent.keyDown(externalInput, { key: "k", ctrlKey: true });
    expect(document.activeElement).toBe(searchInput);
    externalInput.remove();
  });
});

describe("per-course hide toggle, bulk hide/show, and desktop ghost preview", () => {
  const sampleCourse: Course = {
    code: "STA2001",
    name: "概率论与数理统计",
    credits: 3,
    language: "English",
    quota: 80,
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
        instructor: "Prof. Wang",
        meetings: [{ day: 1, start: 840, end: 920, location: "TB 101" }],
      },
    ],
  };

  it("renders eye toggle, 已隐藏 badge, and suppresses conflict/exclusion badges on hidden cards", () => {
    const onToggleHidden = vi.fn();
    const hiddenState: PlanState = {
      selections: [
        {
          code: "STA2001",
          picks: { LEC: "FALL_L01" },
          bg: "#efeaf8",
          fg: "#4a336e",
          hidden: true,
        },
      ],
      overrides: {},
    };

    render(
      <SelectedCourseCard
        course={sampleCourse}
        selection={hiddenState.selections[0]!}
        state={hiddenState}
        hasConflict={true}
        hasExclusion={true}
        onPick={handler}
        onColors={handler}
        onMeetings={handler}
        onResetMeetings={handler}
        onToggleHidden={onToggleHidden}
        onRemove={handler}
      />,
    );

    const card = screen.getByTestId("selected-STA2001");
    expect(card.getAttribute("data-hidden")).toBe("true");
    expect(screen.getByTestId("hidden-badge-STA2001").textContent).toBe("已隐藏");
    expect(screen.queryByText("时间冲突")).toBeNull();
    expect(screen.queryByText("互斥")).toBeNull();

    const toggleBtn = screen.getByRole("button", { name: "显示 STA2001" });
    expect(toggleBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggleBtn);
    expect(onToggleHidden).toHaveBeenCalledTimes(1);
  });

  it("toggles between 全部隐藏 and 全部显示 in ControlPanel header", () => {
    const onSetAllHidden = vi.fn();
    const visibleState: PlanState = {
      selections: [{ code: "STA2001", picks: { LEC: "FALL_L01" }, bg: "#efeaf8", fg: "#4a336e" }],
      overrides: {},
    };

    const { rerender } = render(
      <ControlPanel
        courses={[sampleCourse]}
        allCourses={[sampleCourse]}
        selectedTerm="ALL"
        onSelectTerm={handler}
        selectedLevel="ALL"
        onSelectLevel={handler}
        state={visibleState}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={handler}
        onRemove={handler}
        onPick={handler}
        onColors={handler}
        onMeetings={handler}
        onResetMeetings={handler}
        onSetAllHidden={onSetAllHidden}
        onLoadExample={handler}
      />,
    );

    const hideAllBtn = screen.getByTestId("toggle-hide-all");
    expect(hideAllBtn.textContent).toContain("全部隐藏");
    fireEvent.click(hideAllBtn);
    expect(onSetAllHidden).toHaveBeenCalledWith(true);

    const allHiddenState: PlanState = {
      selections: [
        {
          code: "STA2001",
          picks: { LEC: "FALL_L01" },
          bg: "#efeaf8",
          fg: "#4a336e",
          hidden: true,
        },
      ],
      overrides: {},
    };

    rerender(
      <ControlPanel
        courses={[sampleCourse]}
        allCourses={[sampleCourse]}
        selectedTerm="ALL"
        onSelectTerm={handler}
        selectedLevel="ALL"
        onSelectLevel={handler}
        state={allHiddenState}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={handler}
        onRemove={handler}
        onPick={handler}
        onColors={handler}
        onMeetings={handler}
        onResetMeetings={handler}
        onSetAllHidden={onSetAllHidden}
        onLoadExample={handler}
      />,
    );

    expect(screen.getByTestId("toggle-hide-all").textContent).toContain("全部显示");
    fireEvent.click(screen.getByTestId("toggle-hide-all"));
    expect(onSetAllHidden).toHaveBeenLastCalledWith(false);
  });

  it("renders dashed ghost preview blocks on WeekCalendar and shows all-hidden empty state when not previewing", () => {
    const previewBlock: Block = {
      key: "STA2001:FALL_L01:0",
      code: "STA2001",
      sectionId: "FALL_L01",
      term: "FALL",
      label: "LEC 01",
      day: 1,
      start: 840,
      end: 920,
      location: "TB 101",
      instructor: "Prof. Wang",
      bg: "#efeaf8",
      fg: "#4a336e",
    };

    const { rerender } = render(
      <WeekCalendar
        blocks={[]}
        slots={new Map()}
        conflictKeys={new Set()}
        hasSelections
        allHidden
        previewBlocks={[previewBlock]}
      />,
    );

    const ghost = screen.getByTestId("cal-preview-block");
    expect(ghost.getAttribute("data-code")).toBe("STA2001");
    expect(ghost.textContent).toContain("STA2001");
    expect(ghost.textContent).toContain("预览");

    rerender(
      <WeekCalendar
        blocks={[]}
        slots={new Map()}
        conflictKeys={new Set()}
        hasSelections
        allHidden
        previewBlocks={[]}
      />,
    );

    expect(screen.queryByTestId("cal-preview-block")).toBeNull();
    expect(screen.getByText(/当前已选课程均已隐藏/)).toBeTruthy();
  });
});
