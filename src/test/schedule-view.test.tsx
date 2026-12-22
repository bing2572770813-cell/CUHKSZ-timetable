import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SelectedCourseCard } from "@/components/schedule/SelectedCourseCard";
import { WeekCalendar } from "@/components/schedule/WeekCalendar";
import type { Slot } from "@/lib/schedule/conflicts";
import { CUSTOM_SECTION_ID, type Block, type Course, type PlanState } from "@/lib/schedule/types";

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
    const item = screen.getByRole("button", { name: /CSC3050 LEC 01/ });
    expect(item.tabIndex).toBe(0);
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
});

describe("interactive calendar block popover", () => {
  const course: Course = {
    code: "CSC3050",
    name: "计算机体系结构",
    credits: 3,
    language: "English",
    quota: 120,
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
        meetings: [
          { day: 1, start: 540, end: 620, location: "Teaching B 201" },
          { day: 3, start: 540, end: 620, location: "Teaching B 201" },
        ],
      },
      {
        id: "FALL_L02",
        term: "FALL",
        type: "LEC",
        label: "LEC 02",
        instructor: "Wei LI",
        meetings: [{ day: 2, start: 630, end: 710, location: "Teaching A 102" }],
      },
    ],
  };

  const state: PlanState = {
    selections: [{ code: "CSC3050", picks: { LEC: "FALL_L01" }, bg: "#2f6f5e", fg: "#ffffff" }],
    overrides: {},
  };

  const blocks: Block[] = [
    {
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
    },
    {
      key: "CSC3050:FALL_L01:1",
      code: "CSC3050",
      sectionId: "FALL_L01",
      term: "FALL",
      label: "LEC 01",
      day: 3,
      start: 540,
      end: 620,
      location: "Teaching B 201",
      instructor: "Rui CHEN",
      bg: "#2f6f5e",
      fg: "#ffffff",
    },
  ];
  const slots = new Map<string, Slot>(blocks.map((b) => [b.key, { col: 0, cols: 1 }]));

  it("opens popover on click, switches sections, and removes the course", () => {
    const onPick = vi.fn();
    const onRemove = vi.fn();
    const onFocusCourse = vi.fn();

    render(
      <WeekCalendar
        blocks={blocks}
        slots={slots}
        conflictKeys={new Set()}
        hasSelections
        courses={[course]}
        selections={state.selections}
        state={state}
        onPick={onPick}
        onRemove={onRemove}
        onFocusCourse={onFocusCourse}
      />,
    );

    const triggers = screen.getAllByTestId("cal-block");
    fireEvent.click(triggers[0]!);

    expect(screen.getByText("计算机体系结构")).toBeTruthy();

    const select = screen.getByLabelText("切换 CSC3050 LEC 班别");
    fireEvent.change(select, { target: { value: "FALL_L02" } });
    expect(onPick).toHaveBeenCalledWith("CSC3050", "LEC", "FALL_L02");

    fireEvent.click(screen.getByRole("button", { name: /移除课程/ }));
    expect(onRemove).toHaveBeenCalledWith("CSC3050");
  });

  it("calls onFocusCourse when provided and hides the jump button when omitted", () => {
    const onFocusCourse = vi.fn();
    const { rerender } = render(
      <WeekCalendar
        blocks={[blocks[0]!]}
        slots={slots}
        conflictKeys={new Set()}
        hasSelections
        courses={[course]}
        selections={state.selections}
        state={state}
        onPick={handler}
        onRemove={handler}
        onFocusCourse={onFocusCourse}
      />,
    );

    fireEvent.click(screen.getByTestId("cal-block"));
    fireEvent.click(screen.getByRole("button", { name: /定位到已选卡片/ }));
    expect(onFocusCourse).toHaveBeenCalledWith("CSC3050");

    rerender(
      <WeekCalendar
        blocks={[blocks[0]!]}
        slots={slots}
        conflictKeys={new Set()}
        hasSelections
        courses={[course]}
        selections={state.selections}
        state={state}
        onPick={handler}
        onRemove={handler}
      />,
    );

    fireEvent.click(screen.getByTestId("cal-block"));
    expect(screen.queryByRole("button", { name: /定位到已选卡片/ })).toBeNull();
  });

  it("highlights linked blocks of the same course on hover", () => {
    render(
      <WeekCalendar
        blocks={blocks}
        slots={slots}
        conflictKeys={new Set()}
        hasSelections
        courses={[course]}
        selections={state.selections}
        state={state}
      />,
    );

    const triggers = screen.getAllByTestId("cal-block");
    expect(triggers[0]!.getAttribute("data-highlighted")).toBeNull();
    expect(triggers[1]!.getAttribute("data-highlighted")).toBeNull();

    fireEvent.mouseEnter(triggers[0]!);
    expect(triggers[0]!.getAttribute("data-highlighted")).toBe("true");
    expect(triggers[1]!.getAttribute("data-highlighted")).toBe("true");

    fireEvent.mouseLeave(triggers[0]!);
    expect(triggers[0]!.getAttribute("data-highlighted")).toBeNull();
    expect(triggers[1]!.getAttribute("data-highlighted")).toBeNull();
  });

  it("shows time details and remove action without a section dropdown for custom time blocks", () => {
    const onRemove = vi.fn();
    const customBlock: Block = {
      key: `CSC3050:${CUSTOM_SECTION_ID}:0`,
      code: "CSC3050",
      sectionId: CUSTOM_SECTION_ID,
      label: "自定义",
      day: 4,
      start: 840,
      end: 900,
      location: "Library",
      instructor: "",
      bg: "#2f6f5e",
      fg: "#ffffff",
    };
    const customSlots = new Map<string, Slot>([[customBlock.key, { col: 0, cols: 1 }]]);

    render(
      <WeekCalendar
        blocks={[customBlock]}
        slots={customSlots}
        conflictKeys={new Set()}
        hasSelections
        courses={[course]}
        selections={state.selections}
        state={state}
        onPick={handler}
        onRemove={onRemove}
      />,
    );

    fireEvent.click(screen.getByTestId("cal-block"));
    expect(screen.getByText("周四 14:00–15:00")).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /移除课程/ }));
    expect(onRemove).toHaveBeenCalledWith("CSC3050");
  });
});
