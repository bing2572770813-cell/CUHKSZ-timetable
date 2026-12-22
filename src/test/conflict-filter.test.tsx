import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ControlPanel } from "@/components/schedule/ControlPanel";
import { COURSES } from "@/lib/schedule/courses";
import { addCourse, EMPTY_STATE } from "@/lib/schedule/state";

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
    search("CSC4120");
    expect(screen.getByTestId("available-CSC4120").textContent).toContain("时间冲突");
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

    expect(screen.queryByTestId("available-CSC4120")).toBeNull();
    expect(screen.getAllByTestId(/^available-/).length).toBeLessThan(before);
  });
});

describe("advanced filter drawer layout", () => {
  it("keeps a single-column drawer and nests the term helper inside the term row", () => {
    renderPanel();

    const toggleButton = screen.getByRole("button", { name: /筛选/ });
    expect(toggleButton).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggleButton);
    expect(toggleButton).toHaveAttribute("aria-expanded", "true");

    const termHelper = screen.getByText(/周历只画该学期的班别/);
    expect(termHelper).toHaveClass("col-start-2");

    const termRow = termHelper.parentElement;
    expect(termRow).not.toBeNull();
    expect(termRow).toHaveClass("grid-cols-[2.75rem_minmax(0,1fr)]", "items-start");

    const termLabel = screen.getByText("学期");
    expect(termLabel.parentElement).toBe(termRow);
    expect(termLabel).toHaveClass("pt-1");

    const drawer = termRow?.parentElement;
    expect(drawer).not.toBeNull();
    expect(drawer).toHaveClass("grid", "grid-cols-1");
    expect(termHelper.parentElement).not.toBe(drawer);
  });
});
