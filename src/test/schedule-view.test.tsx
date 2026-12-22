import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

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
});
