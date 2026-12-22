import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SelectedCourseCard } from "@/components/schedule/SelectedCourseCard";
import { WeekCalendar } from "@/components/schedule/WeekCalendar";
import type { Slot } from "@/lib/schedule/conflicts";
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

  it("renders a visible conflict badge and icon on conflicting blocks and omits them otherwise", () => {
    const { rerender } = render(
      <WeekCalendar blocks={[block]} slots={slots} conflictKeys={new Set()} hasSelections />,
    );
    expect(screen.queryByTestId("conflict-badge")).toBeNull();
    expect(screen.queryByText("冲突")).toBeNull();

    rerender(
      <WeekCalendar
        blocks={[block]}
        slots={new Map([[block.key, { col: 0, cols: 2 }]])}
        conflictKeys={new Set([block.key])}
        hasSelections
      />,
    );
    const badge = screen.getByTestId("conflict-badge");
    const label = screen.getByText("冲突");
    const icon = badge.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(label.className).not.toContain("sr-only");
    expect(screen.getByRole("group", { name: /时间冲突/ })).toBeTruthy();
  });

  it("keeps the conflict badge visible on short blocks under 40 minutes", () => {
    const shortBlock: Block = { ...block, start: 540, end: 570 };
    render(
      <WeekCalendar
        blocks={[shortBlock]}
        slots={new Map([[shortBlock.key, { col: 0, cols: 2 }]])}
        conflictKeys={new Set([shortBlock.key])}
        hasSelections
      />,
    );
    expect(screen.getByTestId("conflict-badge")).toBeTruthy();
    expect(screen.getByText("冲突")).toBeTruthy();
  });

  it("uses sr-only text in narrow 3+ column conflicts while keeping the icon visible", () => {
    render(
      <WeekCalendar
        blocks={[block]}
        slots={new Map([[block.key, { col: 0, cols: 3 }]])}
        conflictKeys={new Set([block.key])}
        hasSelections
      />,
    );
    const badge = screen.getByTestId("conflict-badge");
    expect(badge.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText("冲突").className).toContain("sr-only");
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
  });

  it("does not enforce a rigid min-width that clips Saturday on mobile or in split view", () => {
    const { container } = render(
      <WeekCalendar blocks={[block]} slots={slots} conflictKeys={new Set()} hasSelections />,
    );
    expect(container.innerHTML).not.toContain("min-w-[680px]");
    expect(container.innerHTML).not.toContain("min-w-[460px]");
    expect(container.innerHTML).toContain("min-w-0");
  });
});
