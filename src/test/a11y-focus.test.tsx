import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { ColorPicker } from "@/components/schedule/ColorPicker";
import { ControlPanel } from "@/components/schedule/ControlPanel";
import { SectionEditor } from "@/components/schedule/SectionEditor";
import { Button } from "@/components/ui/button";
import { COURSES } from "@/lib/schedule/courses";
import { PRESETS } from "@/lib/schedule/palette";
import { addCourse, EMPTY_STATE, removeCourse } from "@/lib/schedule/state";
import type { Meeting, PlanState } from "@/lib/schedule/types";

const noop = () => undefined;

const SAMPLE_COURSES = COURSES.slice(0, 3);

function makeInitialState(): PlanState {
  return SAMPLE_COURSES.reduce((state, course) => addCourse(state, course), EMPTY_STATE);
}

function StatefulControlPanel({ initialState }: { initialState: PlanState }) {
  const [state, setState] = useState<PlanState>(initialState);

  return (
    <ControlPanel
      courses={SAMPLE_COURSES}
      allCourses={SAMPLE_COURSES}
      selectedTerm="ALL"
      onSelectTerm={noop}
      selectedLevel="ALL"
      onSelectLevel={noop}
      state={state}
      conflictCodes={new Set()}
      exclusionCodes={new Set()}
      onAdd={noop}
      onRemove={(code) => setState((prev) => removeCourse(prev, code))}
      onPick={noop}
      onColors={noop}
      onMeetings={noop}
      onResetMeetings={noop}
      onLoadExample={noop}
    />
  );
}

function StatefulSectionEditor({ initialMeetings }: { initialMeetings: Meeting[] }) {
  const [meetings, setMeetings] = useState<Meeting[]>(initialMeetings);

  return (
    <SectionEditor
      name="CSC3050 LEC 01"
      title="LEC 01"
      meetings={meetings}
      overridden={false}
      onChange={setMeetings}
    />
  );
}

describe("course removal focus restoration", () => {
  it("moves focus to the adjacent remove button and finally to the empty-state container", () => {
    const [first, second, third] = SAMPLE_COURSES;
    render(<StatefulControlPanel initialState={makeInitialState()} />);

    const removeMiddle = screen.getByRole("button", { name: `移除 ${second!.code}` });
    removeMiddle.focus();
    fireEvent.click(removeMiddle);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: `移除 ${third!.code}` }),
    );
    expect(document.activeElement).not.toBe(document.body);

    const removeLast = screen.getByRole("button", { name: `移除 ${third!.code}` });
    removeLast.focus();
    fireEvent.click(removeLast);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: `移除 ${first!.code}` }),
    );
    expect(document.activeElement).not.toBe(document.body);

    const removeOnly = screen.getByRole("button", { name: `移除 ${first!.code}` });
    removeOnly.focus();
    fireEvent.click(removeOnly);
    expect(document.activeElement).toBe(screen.getByTestId("empty-selected-courses"));
    expect(document.activeElement).not.toBe(document.body);
  });

  it("moves focus to the next course when removing the first course", () => {
    const [first, second] = SAMPLE_COURSES;
    render(<StatefulControlPanel initialState={makeInitialState()} />);

    const removeFirst = screen.getByRole("button", { name: `移除 ${first!.code}` });
    removeFirst.focus();
    fireEvent.click(removeFirst);

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: `移除 ${second!.code}` }),
    );
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe("meeting deletion focus restoration", () => {
  const initialMeetings: Meeting[] = [
    { day: 1, start: 540, end: 620, location: "TB 201" },
    { day: 3, start: 540, end: 620, location: "TB 201" },
    { day: 5, start: 630, end: 710, location: "TB 202" },
  ];

  it("moves focus to the adjacent delete button and finally to the add-meeting button", () => {
    render(<StatefulSectionEditor initialMeetings={initialMeetings} />);

    const deleteLast = screen.getByRole("button", { name: "删除 CSC3050 LEC 01 时间段 3" });
    deleteLast.focus();
    fireEvent.click(deleteLast);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "删除 CSC3050 LEC 01 时间段 2" }),
    );
    expect(document.activeElement).not.toBe(document.body);

    const deleteFirst = screen.getByRole("button", { name: "删除 CSC3050 LEC 01 时间段 1" });
    deleteFirst.focus();
    fireEvent.click(deleteFirst);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "删除 CSC3050 LEC 01 时间段 1" }),
    );
    expect(document.activeElement).not.toBe(document.body);

    const deleteOnly = screen.getByRole("button", { name: "删除 CSC3050 LEC 01 时间段 1" });
    deleteOnly.focus();
    fireEvent.click(deleteOnly);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /添加时间段/ }));
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe("ColorPicker active selection indicator", () => {
  it("separates active swatch state from focus ring styles", () => {
    const activePreset = PRESETS[0]!;
    const inactivePreset = PRESETS[1]!;

    render(
      <ColorPicker code="CSC3050" bg={activePreset.bg} fg={activePreset.fg} onChange={noop} />,
    );

    const activeSwatch = screen.getByRole("button", {
      name: `CSC3050 配色 ${activePreset.name}`,
    });
    const inactiveSwatch = screen.getByRole("button", {
      name: `CSC3050 配色 ${inactivePreset.name}`,
    });

    expect(activeSwatch).toHaveAttribute("aria-pressed", "true");
    expect(activeSwatch.className).not.toContain("ring-2");
    expect(activeSwatch.className).not.toContain("ring-ring");
    expect(activeSwatch.querySelector("svg")).not.toBeNull();

    expect(inactiveSwatch).toHaveAttribute("aria-pressed", "false");
    expect(inactiveSwatch.textContent).toBe("Aa");
  });
});

describe("shared Button compact size and focus tokens", () => {
  it("enforces 24px minimum target classes on size=xs and preserves outline focus indicator", () => {
    render(
      <Button type="button" variant="link" size="xs">
        编辑时间段
      </Button>,
    );

    const btn = screen.getByRole("button", { name: "编辑时间段" });
    expect(btn.className).toContain("min-h-6");
    expect(btn.className).toContain("min-w-6");
    expect(btn.className).toContain("focus-visible:outline-2");
    expect(btn.className).not.toContain("focus-visible:outline-hidden");
    expect(btn.className).not.toContain("outline-none");
  });
});
