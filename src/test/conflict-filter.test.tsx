import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ControlPanel } from "@/components/schedule/ControlPanel";
import { COURSES } from "@/lib/schedule/courses";
import { addCourse, EMPTY_STATE } from "@/lib/schedule/state";
import type { Course } from "@/lib/schedule/types";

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

describe("term-aware fit previews", () => {
  const occupiedCourse: Course = {
    code: "OCC1000",
    name: "已选占位课",
    credits: 3,
    language: "English",
    quota: 50,
    school: "SDS",
    level: "UG",
    terms: ["SPRING"],
    prerequisites: [],
    exclusions: [],
    note: "",
    sections: [
      {
        id: "SPRING_L01",
        term: "SPRING",
        type: "LEC",
        label: "LEC 01",
        instructor: "Prof A",
        meetings: [{ day: 2, start: 630, end: 710, location: "TB 101" }],
      },
    ],
  };

  const dualTermCourse: Course = {
    code: "DUAL2000",
    name: "双学期测试课",
    credits: 3,
    language: "English",
    quota: 50,
    school: "SDS",
    level: "UG",
    terms: ["FALL", "SPRING"],
    prerequisites: [],
    exclusions: [],
    note: "",
    sections: [
      {
        id: "FALL_L01",
        term: "FALL",
        type: "LEC",
        label: "LEC 01",
        instructor: "Prof Fall",
        meetings: [{ day: 1, start: 540, end: 620, location: "TA 101" }],
      },
      {
        id: "SPRING_L01",
        term: "SPRING",
        type: "LEC",
        label: "LEC 01",
        instructor: "Prof Spring",
        meetings: [{ day: 3, start: 840, end: 920, location: "TC 202" }],
      },
    ],
  };

  const courses = [occupiedCourse, dualTermCourse];

  it("prefers SPRING sections for lecture summaries and fit badges when SPRING is active", () => {
    const state = addCourse(EMPTY_STATE, occupiedCourse);
    render(
      <ControlPanel
        courses={courses}
        allCourses={courses}
        selectedTerm="SPRING"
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

    const row = screen.getByTestId("available-DUAL2000");
    expect(row.textContent).toContain("可无冲突加入");
    expect(row.textContent).toContain("周三 14:00–15:20");
    expect(row.textContent).not.toContain("周一 9:00–10:20");
  });

  it("prefers FALL sections for lecture summaries when FALL is active", () => {
    const state = addCourse(EMPTY_STATE, occupiedCourse);
    render(
      <ControlPanel
        courses={courses}
        allCourses={courses}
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

    const row = screen.getByTestId("available-DUAL2000");
    expect(row.textContent).toContain("可无冲突加入");
    expect(row.textContent).toContain("周一 9:00–10:20");
    expect(row.textContent).not.toContain("周三 14:00–15:20");
  });
});
