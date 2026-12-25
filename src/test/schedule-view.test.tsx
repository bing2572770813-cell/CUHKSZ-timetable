import { fireEvent, render, screen } from "@testing-library/react";
import { Profiler } from "react";
import { describe, expect, it, vi } from "vitest";

import { ControlPanel } from "@/components/schedule/ControlPanel";
import {
  CourseHighlightContext,
  createCourseHighlightStore,
} from "@/components/schedule/highlightStore";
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

  it("is focusable as a native button and announces code, time, term and place", () => {
    render(<WeekCalendar blocks={[block]} slots={slots} conflictKeys={new Set()} hasSelections />);
    const item = screen.getByRole("button", { name: /CSC3050 LEC 01/ });
    expect(item.tagName).toBe("BUTTON");
    expect((item as HTMLButtonElement).tabIndex).toBe(0);
    expect(item.getAttribute("aria-haspopup")).toBe("dialog");
    expect(item.getAttribute("aria-expanded")).toBe("false");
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
    expect(screen.getByRole("button", { name: /时间冲突/ })).toBeTruthy();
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

    const item = screen.getByRole("button", { name: /CSC3050 LEC 01/ });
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
    const presetButtons = screen.getAllByRole("radio", { name: /CSC3050 配色/ });
    fireEvent.click(presetButtons[1]!);
    expect(onColors).toHaveBeenCalledTimes(1);

    // Focus course in sidebar
    fireEvent.click(screen.getByRole("button", { name: /在列表定位/ }));
    expect(onFocusCourse).toHaveBeenCalledWith("CSC3050");

    // Reopen via native button click and remove course
    fireEvent.click(item);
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

    const item = screen.getByRole("button", { name: /CSC3050 LEC 01/ });
    fireEvent.click(item);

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

    const lecEl = screen.getByRole("button", { name: /CSC3050 LEC 01/ });
    const tutEl = screen.getByRole("button", { name: /CSC3050 TUT 01/ });
    const otherEl = screen.getByRole("button", { name: /MAT2041 LEC 01/ });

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

  it("mounts zero popover portals when closed, switches between blocks, restores focus on Escape, dismisses on outside click, and clamps to viewport", () => {
    const secondBlock: Block = {
      ...block,
      key: "MAT2041:FALL_L01:0",
      code: "MAT2041",
      label: "LEC 02",
      day: 5,
      start: 600,
      end: 680,
      location: "Teaching A 102",
      instructor: "Lin ZHANG",
    };
    const multiSlots = new Map<string, Slot>([
      [block.key, { col: 0, cols: 1 }],
      [secondBlock.key, { col: 0, cols: 1 }],
    ]);

    render(
      <WeekCalendar
        blocks={[block, secondBlock]}
        slots={multiSlots}
        conflictKeys={new Set()}
        hasSelections
      />,
    );

    // Zero popovers mounted before any block is activated
    expect(screen.queryAllByTestId("cal-block-popover")).toHaveLength(0);

    const firstEl = screen.getByRole("button", { name: /CSC3050 LEC 01/ });
    const secondEl = screen.getByRole("button", { name: /MAT2041 LEC 02/ });

    // Mock anchor near right viewport edge to exercise viewport clamping
    vi.spyOn(secondEl, "getBoundingClientRect").mockReturnValue(
      new DOMRect(window.innerWidth - 40, window.innerHeight - 30, 120, 60),
    );

    // Click first block -> mounts exactly one dialog popover
    fireEvent.click(firstEl);
    expect(screen.getAllByTestId("cal-block-popover")).toHaveLength(1);
    expect(screen.getByTestId("cal-block-popover").getAttribute("role")).toBe("dialog");
    expect(screen.getByTestId("cal-block-popover").textContent).toContain("CSC3050");

    // Click second block -> switches single popover to second block and clamps inside viewport
    fireEvent.click(secondEl);
    const secondPopover = screen.getAllByTestId("cal-block-popover");
    expect(secondPopover).toHaveLength(1);
    expect(secondPopover[0]!.textContent).toContain("MAT2041");
    const clampedLeft = Number.parseFloat(secondPopover[0]!.style.left);
    const clampedTop = Number.parseFloat(secondPopover[0]!.style.top);
    expect(clampedLeft).toBeGreaterThanOrEqual(12);
    expect(clampedTop).toBeGreaterThanOrEqual(12);

    // Escape closes popover and restores focus to triggering block
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryAllByTestId("cal-block-popover")).toHaveLength(0);
    expect(document.activeElement).toBe(secondEl);

    // Reopen native button trigger and dismiss via outside pointerdown
    fireEvent.click(firstEl);
    expect(screen.getAllByTestId("cal-block-popover")).toHaveLength(1);
    fireEvent.pointerDown(document.body);
    expect(screen.queryAllByTestId("cal-block-popover")).toHaveLength(0);
  });

  it("isolates course hover and focus highlight state so parent and unaffected cards do not re-render", () => {
    const sampleCourses = COURSES.slice(0, 3);
    const [c1, c2, c3] = sampleCourses;
    if (!c1 || !c2 || !c3) throw new Error("Expected at least 3 catalog courses");
    const course1: Course = c1;
    const course2: Course = c2;
    const course3: Course = c3;

    const planState: PlanState = {
      selections: [
        { code: c1.code, picks: {}, bg: "#2f6f5e", fg: "#ffffff" },
        { code: c2.code, picks: {}, bg: "#3b5998", fg: "#ffffff" },
        { code: c3.code, picks: {}, bg: "#8a4f7d", fg: "#ffffff" },
      ],
      overrides: {},
    };
    const sampleBlocks: Block[] = [
      { ...block, key: `${c1.code}:L01:0`, code: c1.code, day: 1 },
      { ...block, key: `${c2.code}:L01:0`, code: c2.code, day: 2 },
      { ...block, key: `${c3.code}:L01:0`, code: c3.code, day: 3 },
    ];
    const sampleSlots = new Map<string, Slot>(
      sampleBlocks.map((b) => [b.key, { col: 0, cols: 1 }]),
    );
    const store = createCourseHighlightStore();
    let hostRenders = 0;
    const card1Renders = vi.fn();
    const card2Renders = vi.fn();
    const card3Renders = vi.fn();

    function TestHost() {
      hostRenders += 1;
      return (
        <CourseHighlightContext.Provider value={store}>
          <ul>
            <Profiler id="card-1" onRender={card1Renders}>
              <SelectedCourseCard
                course={course1}
                selection={planState.selections[0]!}
                state={planState}
                hasConflict={false}
                hasExclusion={false}
                onPick={handler}
                onColors={handler}
                onMeetings={handler}
                onResetMeetings={handler}
                onRemove={handler}
              />
            </Profiler>
            <Profiler id="card-2" onRender={card2Renders}>
              <SelectedCourseCard
                course={course2}
                selection={planState.selections[1]!}
                state={planState}
                hasConflict={false}
                hasExclusion={false}
                onPick={handler}
                onColors={handler}
                onMeetings={handler}
                onResetMeetings={handler}
                onRemove={handler}
              />
            </Profiler>
            <Profiler id="card-3" onRender={card3Renders}>
              <SelectedCourseCard
                course={course3}
                selection={planState.selections[2]!}
                state={planState}
                hasConflict={false}
                hasExclusion={false}
                onPick={handler}
                onColors={handler}
                onMeetings={handler}
                onResetMeetings={handler}
                onRemove={handler}
              />
            </Profiler>
          </ul>
          <WeekCalendar
            blocks={sampleBlocks}
            slots={sampleSlots}
            conflictKeys={new Set()}
            hasSelections
          />
        </CourseHighlightContext.Provider>
      );
    }

    render(<TestHost />);

    const initialHostRenders = hostRenders;
    const initialCard1 = card1Renders.mock.calls.length;
    const initialCard2 = card2Renders.mock.calls.length;
    const initialCard3 = card3Renders.mock.calls.length;

    const card1 = screen.getByTestId(`selected-${c1.code}`);
    const card2 = screen.getByTestId(`selected-${c2.code}`);
    const card3 = screen.getByTestId(`selected-${c3.code}`);
    const block1 = screen.getAllByTestId("cal-block").find((el) => el.dataset["code"] === c1.code)!;
    const block2 = screen.getAllByTestId("cal-block").find((el) => el.dataset["code"] === c2.code)!;

    // Hovering card 1 highlights card 1 + block 1 and dims other blocks without re-rendering host or cards 2/3
    fireEvent.mouseEnter(card1);
    expect(card1.getAttribute("data-highlighted")).toBe("true");
    expect(card2.getAttribute("data-highlighted")).toBe("false");
    expect(card3.getAttribute("data-highlighted")).toBe("false");
    expect(block1.getAttribute("data-highlighted")).toBe("true");
    expect(block2.getAttribute("data-dimmed")).toBe("true");
    expect(hostRenders).toBe(initialHostRenders);
    expect(card1Renders).toHaveBeenCalledTimes(initialCard1 + 1);
    expect(card2Renders).toHaveBeenCalledTimes(initialCard2);
    expect(card3Renders).toHaveBeenCalledTimes(initialCard3);

    // Moving hover to calendar block 2 updates cross-panel highlight while card 3 still has 0 re-renders
    fireEvent.mouseLeave(card1);
    fireEvent.mouseEnter(block2);
    expect(card1.getAttribute("data-highlighted")).toBe("false");
    expect(card2.getAttribute("data-highlighted")).toBe("true");
    expect(block2.getAttribute("data-highlighted")).toBe("true");
    expect(block1.getAttribute("data-dimmed")).toBe("true");
    expect(hostRenders).toBe(initialHostRenders);
    expect(card3Renders).toHaveBeenCalledTimes(initialCard3);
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

  it("focuses search on Cmd/Ctrl+K, ignores unmodified /, and clears then blurs on Escape", () => {
    renderPanel();
    const searchInput = screen.getByLabelText("搜索课程") as HTMLInputElement;
    expect(screen.getByTestId("search-shortcut-hint").textContent).toBe("Ctrl/⌘K");
    expect(searchInput.getAttribute("aria-keyshortcuts")).toBe("Control+K Meta+K");

    // Pressing unmodified `/` on window must NOT move focus (WCAG 2.2 SC 2.1.4)
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).not.toBe(searchInput);

    // Pressing Cmd+K focuses search input
    fireEvent.keyDown(window, { key: "k", metaKey: true });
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

    // Pressing Ctrl+K focuses search even from another input
    const externalInput = document.createElement("input");
    document.body.appendChild(externalInput);
    externalInput.focus();
    fireEvent.keyDown(externalInput, { key: "/" });
    expect(document.activeElement).toBe(externalInput);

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

describe("on-grid section switching mode in WeekCalendar", () => {
  const multiSectionCourse: Course = {
    code: "ACT2111",
    name: "财务会计导论",
    credits: 3,
    language: "English",
    quota: 80,
    school: "SME",
    level: "UG",
    terms: ["FALL", "SPRING"],
    prerequisites: [],
    exclusions: [],
    note: "",
    sections: [
      {
        id: "FALL_L04",
        term: "FALL",
        type: "LEC",
        label: "LEC 04",
        instructor: "Xinyi HUANG",
        meetings: [
          { day: 1, start: 630, end: 710, location: "B206" },
          { day: 3, start: 630, end: 710, location: "B206" },
        ],
      },
      {
        id: "FALL_L05",
        term: "FALL",
        type: "LEC",
        label: "LEC 05",
        instructor: "Prof. Zhang",
        meetings: [
          { day: 2, start: 630, end: 710, location: "A102" },
          { day: 4, start: 630, end: 710, location: "A102" },
        ],
      },
      {
        id: "FALL_L06",
        term: "FALL",
        type: "LEC",
        label: "LEC 06",
        instructor: "Prof. Li",
        meetings: [
          { day: 1, start: 810, end: 890, location: "A103" },
          { day: 3, start: 810, end: 890, location: "A103" },
        ],
      },
      {
        id: "SPRING_L01",
        term: "SPRING",
        type: "LEC",
        label: "LEC 01",
        instructor: "Spring Prof",
        meetings: [{ day: 5, start: 630, end: 710, location: "C101" }],
      },
      {
        id: "FALL_T01",
        term: "FALL",
        type: "TUT",
        label: "TUT 01",
        instructor: "TA One",
        meetings: [{ day: 5, start: 810, end: 860, location: "D101" }],
      },
    ],
  };

  const staCourse: Course = {
    code: "STA2001",
    name: "概率论与数理统计",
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
        instructor: "Prof. Wang",
        meetings: [{ day: 1, start: 810, end: 890, location: "B101" }],
      },
    ],
  };

  const baseBlocks: Block[] = [
    {
      key: "ACT2111:FALL_L04:0",
      code: "ACT2111",
      sectionId: "FALL_L04",
      term: "FALL",
      label: "LEC 04",
      day: 1,
      start: 630,
      end: 710,
      location: "B206",
      instructor: "Xinyi HUANG",
      bg: "#1e5c45",
      fg: "#ffffff",
    },
    {
      key: "ACT2111:FALL_L04:1",
      code: "ACT2111",
      sectionId: "FALL_L04",
      term: "FALL",
      label: "LEC 04",
      day: 3,
      start: 630,
      end: 710,
      location: "B206",
      instructor: "Xinyi HUANG",
      bg: "#1e5c45",
      fg: "#ffffff",
    },
    {
      key: "ACT2111:FALL_T01:0",
      code: "ACT2111",
      sectionId: "FALL_T01",
      term: "FALL",
      label: "TUT 01",
      day: 5,
      start: 810,
      end: 860,
      location: "D101",
      instructor: "TA One",
      bg: "#1e5c45",
      fg: "#ffffff",
    },
    {
      key: "STA2001:FALL_L01:0",
      code: "STA2001",
      sectionId: "FALL_L01",
      term: "FALL",
      label: "LEC 01",
      day: 1,
      start: 810,
      end: 890,
      location: "B101",
      instructor: "Prof. Wang",
      bg: "#475569",
      fg: "#ffffff",
    },
  ];

  const baseSlots = new Map<string, Slot>(baseBlocks.map((b) => [b.key, { col: 0, cols: 1 }]));
  const baseState: PlanState = {
    selections: [
      {
        code: "ACT2111",
        picks: { LEC: "FALL_L04", TUT: "FALL_T01" },
        bg: "#1e5c45",
        fg: "#ffffff",
      },
      { code: "STA2001", picks: { LEC: "FALL_L01" }, bg: "#475569", fg: "#ffffff" },
    ],
    overrides: {},
  };

  it("enters switching mode from popover, highlights paired meetings on hover/focus, filters clashes, and switches in one click", () => {
    const onPick = vi.fn();
    const onAnnounce = vi.fn();

    render(
      <WeekCalendar
        blocks={baseBlocks}
        slots={baseSlots}
        conflictKeys={new Set()}
        termLabel="秋季"
        selectedTerm="FALL"
        hasSelections
        courses={[multiSectionCourse, staCourse]}
        state={baseState}
        onPick={onPick}
        onAnnounce={onAnnounce}
      />,
    );

    // Open ACT2111 popover
    const monBlock = screen.getByRole("button", { name: /ACT2111 LEC 04.*周一/ });
    fireEvent.click(monBlock);

    // Multi-section LEC shows grid switch trigger; single-section TUT does not
    const switchTrigger = screen.getByTestId("switch-on-grid-ACT2111-LEC");
    expect(switchTrigger.textContent).toContain("3 个班别");
    expect(screen.queryByTestId("switch-on-grid-ACT2111-TUT")).toBeNull();

    // Enter switching mode
    fireEvent.click(switchTrigger);
    expect(screen.getByTestId("section-switch-banner").textContent).toContain("ACT2111 · LEC");
    expect(onAnnounce).toHaveBeenCalledWith(
      expect.stringContaining("已进入 ACT2111 LEC 课表切换模式"),
    );

    // Out-of-term SPRING_L01 must not appear when selectedTerm="FALL"
    const options = screen.getAllByTestId("switch-option-block");
    expect(options.some((el) => el.getAttribute("data-section-id") === "SPRING_L01")).toBe(false);

    // Paired Tue/Thu FALL_L05 blocks are clash-free; FALL_L06 clashes with STA2001
    const l05Buttons = options.filter((el) => el.getAttribute("data-section-id") === "FALL_L05");
    const l06Buttons = options.filter((el) => el.getAttribute("data-section-id") === "FALL_L06");
    expect(l05Buttons).toHaveLength(2);
    expect(l06Buttons).toHaveLength(2);
    expect(l05Buttons[0]!.getAttribute("data-conflict")).toBe("false");
    expect(l06Buttons[0]!.getAttribute("data-conflict")).toBe("true");
    expect(l05Buttons[0]!.getAttribute("aria-label")).toContain("Prof. Zhang");
    expect(l05Buttons[0]!.getAttribute("aria-label")).toContain("无冲突");
    expect(l06Buttons[0]!.getAttribute("aria-label")).toContain("STA2001");

    // Hovering Tuesday FALL_L05 highlights both Tuesday and Thursday meetings
    fireEvent.mouseEnter(l05Buttons[0]!);
    expect(l05Buttons[0]!.getAttribute("data-group-hovered")).toBe("true");
    expect(l05Buttons[1]!.getAttribute("data-group-hovered")).toBe("true");
    fireEvent.mouseLeave(l05Buttons[0]!);

    // Focusing Thursday FALL_L05 also highlights both meetings
    fireEvent.focus(l05Buttons[1]!);
    expect(l05Buttons[0]!.getAttribute("data-group-hovered")).toBe("true");
    expect(l05Buttons[1]!.getAttribute("data-group-hovered")).toBe("true");

    // Toggling clash-free filter hides clashing FALL_L06 immediately
    const filterToggle = screen.getByTestId("switch-clash-free-toggle");
    expect(filterToggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(filterToggle);
    expect(filterToggle.getAttribute("aria-checked")).toBe("true");
    const remaining = screen.getAllByTestId("switch-option-block");
    expect(remaining.every((el) => el.getAttribute("data-section-id") === "FALL_L05")).toBe(true);

    // One-click switches section, calls onPick once, announces, and exits switching mode
    fireEvent.click(remaining[0]!);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith("ACT2111", "LEC", "FALL_L05");
    expect(screen.queryByTestId("section-switch-banner")).toBeNull();
    expect(onAnnounce).toHaveBeenCalledWith(expect.stringContaining("切换为 LEC 05"));
  });

  it("cancels switching mode without mutating state on Escape, current-section click, cancel button, and empty grid click", () => {
    const onPick = vi.fn();
    const onAnnounce = vi.fn();

    render(
      <WeekCalendar
        blocks={baseBlocks}
        slots={baseSlots}
        conflictKeys={new Set()}
        selectedTerm="FALL"
        hasSelections
        courses={[multiSectionCourse, staCourse]}
        state={baseState}
        onPick={onPick}
        onAnnounce={onAnnounce}
      />,
    );

    const enterMode = () => {
      fireEvent.click(screen.getByRole("button", { name: /ACT2111 LEC 04.*周一/ }));
      fireEvent.click(screen.getByTestId("switch-on-grid-ACT2111-LEC"));
      expect(screen.getByTestId("section-switch-banner")).toBeTruthy();
    };

    // 1. Escape key cancels
    enterMode();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("section-switch-banner")).toBeNull();

    // 2. Clicking current section exits without mutating
    enterMode();
    fireEvent.click(screen.getAllByTestId("switch-current-block")[0]!);
    expect(screen.queryByTestId("section-switch-banner")).toBeNull();

    // 3. Clicking banner cancel button exits without mutating
    enterMode();
    fireEvent.click(screen.getByTestId("switch-cancel-btn"));
    expect(screen.queryByTestId("section-switch-banner")).toBeNull();

    // 4. Clicking empty calendar column space exits without mutating
    enterMode();
    fireEvent.click(screen.getByTestId("day-6"));
    expect(screen.queryByTestId("section-switch-banner")).toBeNull();

    expect(onPick).not.toHaveBeenCalled();
    expect(onAnnounce).toHaveBeenCalledWith("已取消 ACT2111 LEC 班别切换");
  });

  it("auto-enables clash-free filter when a course exceeds 12 alternative sections", () => {
    const eng = COURSES.find((c) => c.code === "ENG1001")!;
    const fallLecs = eng.sections.filter((s) => s.term === "FALL" && s.type === "LEC");
    const first = fallLecs[0]!;
    const firstMeeting = first.meetings[0]!;
    const engBlock: Block = {
      key: `ENG1001:${first.id}:0`,
      code: "ENG1001",
      sectionId: first.id,
      term: "FALL",
      label: first.label,
      day: firstMeeting.day,
      start: firstMeeting.start,
      end: firstMeeting.end,
      location: firstMeeting.location,
      instructor: first.instructor,
      bg: "#d97706",
      fg: "#ffffff",
    };
    const engState: PlanState = {
      selections: [{ code: "ENG1001", picks: { LEC: first.id }, bg: "#d97706", fg: "#ffffff" }],
      overrides: {},
    };

    render(
      <WeekCalendar
        blocks={[engBlock]}
        slots={new Map([[engBlock.key, { col: 0, cols: 1 }]])}
        conflictKeys={new Set()}
        selectedTerm="FALL"
        hasSelections
        courses={[eng]}
        state={engState}
        onPick={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("cal-block"));
    fireEvent.click(screen.getByTestId("switch-on-grid-ENG1001-LEC"));

    const toggle = screen.getByTestId("switch-clash-free-toggle");
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });
});
