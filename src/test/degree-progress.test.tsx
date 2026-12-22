import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DegreeProgressPanel } from "@/components/DegreeProgressPanel";
import { MAJOR_PLANS, MINOR_PLANS } from "@/lib/degreeRequirements";

beforeEach(() => {
  localStorage.clear();
});

describe("study scheme picker", () => {
  it("flags every placeholder plan explicitly", () => {
    for (const plan of [...MAJOR_PLANS, ...MINOR_PLANS]) {
      const hasPlaceholderCourse = plan.courses.some((course) => course.code.startsWith("TODO-"));
      // 有占位课程 ⇔ 被标记为 placeholder；两者不一致就说明生成脚本没跟上。
      expect(hasPlaceholderCourse, plan.id).toBe(plan.placeholder === true);
    }
  });

  it("only offers plans that carry real course data", () => {
    render(<DegreeProgressPanel plannedCourseCodes={[]} />);
    const [major, minor] = screen.getAllByRole("combobox") as HTMLSelectElement[];
    expect(major!.options.length).toBe(
      MAJOR_PLANS.filter((plan) => plan.placeholder !== true).length,
    );
    expect(minor!.options.length).toBe(
      MINOR_PLANS.filter((plan) => plan.placeholder !== true).length,
    );
    expect(major!.options.length).toBeLessThan(MAJOR_PLANS.length);
  });
});

describe("inline timetable actions on progress cards", () => {
  it("renders sibling buttons without nested buttons and adds/removes offered courses", () => {
    const onAddCourse = vi.fn();
    const onRemoveCourse = vi.fn();

    const { rerender } = render(
      <DegreeProgressPanel
        plannedCourseCodes={[]}
        availableCourseCodes={new Set(["CSC1001"])}
        onAddCourse={onAddCourse}
        onRemoveCourse={onRemoveCourse}
      />,
    );

    const card = screen.getByTestId("course-card-CSC1001");
    expect(card.tagName).toBe("DIV");
    expect(card.querySelector("button button")).toBeNull();

    const buttons = within(card).getAllByRole("button");
    expect(buttons).toHaveLength(2);

    const addButton = within(card).getByRole("button", { name: /加入课表/ });
    expect(addButton).toBeEnabled();
    fireEvent.click(addButton);
    expect(onAddCourse).toHaveBeenCalledWith("CSC1001");

    rerender(
      <DegreeProgressPanel
        plannedCourseCodes={["CSC1001"]}
        availableCourseCodes={new Set(["CSC1001"])}
        onAddCourse={onAddCourse}
        onRemoveCourse={onRemoveCourse}
      />,
    );

    expect(within(card).getByText("擬選")).toBeTruthy();
    const removeButton = within(card).getByRole("button", { name: /移出课表/ });
    expect(removeButton).toBeEnabled();
    fireEvent.click(removeButton);
    expect(onRemoveCourse).toHaveBeenCalledWith("CSC1001");
  });

  it("disables timetable action for unoffered courses while keeping completion toggle active", () => {
    const onAddCourse = vi.fn();
    const onRemoveCourse = vi.fn();

    render(
      <DegreeProgressPanel
        plannedCourseCodes={[]}
        availableCourseCodes={new Set(["CSC1001"])}
        onAddCourse={onAddCourse}
        onRemoveCourse={onRemoveCourse}
      />,
    );

    const unofferedCard = screen.getByTestId("course-card-CSC1002");
    const timetableButton = within(unofferedCard).getByRole("button", { name: /未开课/ });
    expect(timetableButton).toBeDisabled();

    const completionButton = within(unofferedCard).getByRole("button", { name: /未修/ });
    expect(completionButton).toBeEnabled();
    fireEvent.click(completionButton);
    expect(within(unofferedCard).getByRole("button", { name: /已修/ })).toBeEnabled();
  });

  it("disables timetable action once a course is marked completed", () => {
    const onAddCourse = vi.fn();
    const onRemoveCourse = vi.fn();

    render(
      <DegreeProgressPanel
        plannedCourseCodes={[]}
        availableCourseCodes={new Set(["CSC1001"])}
        onAddCourse={onAddCourse}
        onRemoveCourse={onRemoveCourse}
      />,
    );

    const card = screen.getByTestId("course-card-CSC1001");
    fireEvent.click(within(card).getByRole("button", { name: /未修/ }));

    const disabledButton = within(card).getByRole("button", { name: /无需排课/ });
    expect(disabledButton).toBeDisabled();
    fireEvent.click(disabledButton);
    expect(onAddCourse).not.toHaveBeenCalled();
  });
});
