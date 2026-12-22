import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ControlPanel } from "@/components/schedule/ControlPanel";
import { COURSES } from "@/lib/schedule/courses";
import * as stateModule from "@/lib/schedule/state";
import {
  addCourse,
  blocksForTerm,
  EMPTY_STATE,
  resolveBlocks,
  setColors,
  setMeetings,
} from "@/lib/schedule/state";

vi.mock("@/lib/schedule/state", { spy: true });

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

describe("lazy fit checks and memo stability", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("skips fittingPicks on initial mount when no filter criteria are active", () => {
    const initialState = addCourse(
      EMPTY_STATE,
      COURSES.find((c) => c.code === "CSC3050")!,
    );
    const blocks = blocksForTerm(resolveBlocks(initialState, COURSES), "ALL");
    vi.mocked(stateModule.resolveBlocks).mockClear();
    vi.mocked(stateModule.fittingPicks).mockClear();

    render(
      <ControlPanel
        courses={COURSES}
        allCourses={COURSES}
        blocks={blocks}
        selectedTerm="ALL"
        onSelectTerm={handler}
        selectedLevel="ALL"
        onSelectLevel={handler}
        state={initialState}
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

    expect(stateModule.fittingPicks).toHaveBeenCalledTimes(0);
    expect(stateModule.resolveBlocks).toHaveBeenCalledTimes(0);
  });

  it("does not recompute fittingPicks or ControlPanel resolveBlocks on setColors or location-only edits", () => {
    const csc3050 = COURSES.find((c) => c.code === "CSC3050")!;
    const initialState = addCourse(EMPTY_STATE, csc3050);
    const initialBlocks = blocksForTerm(resolveBlocks(initialState, COURSES), "ALL");

    const buildPanel = (nextState: typeof initialState, nextBlocks: typeof initialBlocks) => (
      <ControlPanel
        courses={COURSES}
        allCourses={COURSES}
        blocks={nextBlocks}
        selectedTerm="ALL"
        onSelectTerm={handler}
        selectedLevel="ALL"
        onSelectLevel={handler}
        state={nextState}
        conflictCodes={new Set()}
        exclusionCodes={new Set()}
        onAdd={handler}
        onRemove={handler}
        onPick={handler}
        onColors={handler}
        onMeetings={handler}
        onResetMeetings={handler}
        onLoadExample={handler}
      />
    );

    const { rerender } = render(buildPanel(initialState, initialBlocks));
    search("CSC");
    expect(screen.getByTestId("available-CSC4120").textContent).toContain("时间冲突");

    // Simulate a setColors edit (new state and new blocks with updated bg/fg).
    const recolored = setColors(initialState, "CSC3050", { bg: "#123456", fg: "#ffffff" });
    const recoloredBlocks = blocksForTerm(resolveBlocks(recolored, COURSES), "ALL");
    vi.mocked(stateModule.resolveBlocks).mockClear();
    vi.mocked(stateModule.fittingPicks).mockClear();

    rerender(buildPanel(recolored, recoloredBlocks));

    expect(stateModule.fittingPicks).toHaveBeenCalledTimes(0);
    expect(stateModule.resolveBlocks).toHaveBeenCalledTimes(0);
    expect(screen.getByTestId("available-CSC4120").textContent).toContain("时间冲突");

    // Simulate a location-only meeting edit (same day/start/end, different location).
    const firstLec = csc3050.sections.find((s) => s.type === "LEC")!;
    const locationEdited = setMeetings(
      recolored,
      "CSC3050",
      firstLec.id,
      firstLec.meetings.map((m) => ({ ...m, location: "New Room 999" })),
    );
    const locationEditedBlocks = blocksForTerm(resolveBlocks(locationEdited, COURSES), "ALL");
    vi.mocked(stateModule.resolveBlocks).mockClear();
    vi.mocked(stateModule.fittingPicks).mockClear();

    rerender(buildPanel(locationEdited, locationEditedBlocks));

    expect(stateModule.fittingPicks).toHaveBeenCalledTimes(0);
    expect(stateModule.resolveBlocks).toHaveBeenCalledTimes(0);
  });

  it("evaluates only the visible slice when 仅看无冲突可选课 is off and supports load-more pagination", () => {
    renderPanel();
    vi.mocked(stateModule.fittingPicks).mockClear();

    // A broad query matching >60 courses renders only the first 60 rows.
    search("1");

    expect(screen.getAllByTestId(/^available-/)).toHaveLength(60);
    expect(vi.mocked(stateModule.fittingPicks).mock.calls.length).toBeLessThanOrEqual(60);

    fireEvent.click(screen.getByRole("button", { name: /显示更多/ }));
    expect(screen.getAllByTestId(/^available-/).length).toBeGreaterThan(60);
  });
});
