import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ControlPanel } from "@/components/schedule/ControlPanel";
import { COURSES } from "@/lib/schedule/courses";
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

  it("preserves conflict status when only a selected course color changes", () => {
    const initial = addCourse(
      EMPTY_STATE,
      COURSES.find((c) => c.code === "CSC3050")!,
    );
    const { rerender } = renderPanel(initial);
    search("CSC4120");
    expect(screen.getByTestId("available-CSC4120").textContent).toContain("时间冲突");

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
    expect(screen.getByTestId("available-CSC4120").textContent).toContain("时间冲突");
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
