import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DegreeProgressPanel } from "@/components/DegreeProgressPanel";
import { calculateCreditProgress } from "@/lib/degreeProgress";
import { MAJOR_PLANS, MINOR_PLANS, type CourseRequirementItem } from "@/lib/degreeRequirements";

const SAMPLE_COURSES: CourseRequirementItem[] = [
  {
    code: "CSC1001",
    nameEn: "Intro to CS",
    nameZh: "计算机导论",
    credits: 3,
    category: "school-package",
  },
  {
    code: "CSC1002",
    nameEn: "Lab",
    nameZh: "实验",
    credits: 1,
    category: "school-package",
  },
  {
    code: "CSC3060",
    nameEn: "Computer Systems",
    nameZh: "计算机系统",
    credits: 4,
    category: "major-core",
  },
  {
    code: "CSC3150",
    nameEn: "Operating System",
    nameZh: "操作系统",
    credits: 3,
    category: "major-core",
  },
];

describe("calculateCreditProgress", () => {
  it("computes completed, planned, remaining credits and percentages", () => {
    const result = calculateCreditProgress(
      SAMPLE_COURSES,
      new Set(["CSC1001", "CSC1002"]),
      new Set(["CSC3060"]),
      10,
    );
    expect(result).toEqual({
      completedCredits: 4,
      plannedCredits: 4,
      targetCredits: 10,
      remainingCredits: 6,
      remainingAfterPlanned: 2,
      estimatedRemainingCourses: 2,
      completedPct: 40,
      plannedPct: 40,
    });
  });

  it("does not double-count a course present in both completed and planned sets", () => {
    const result = calculateCreditProgress(
      SAMPLE_COURSES,
      new Set(["CSC1001"]),
      new Set(["CSC1001", "CSC3150"]),
      9,
    );
    expect(result.completedCredits).toBe(3);
    expect(result.plannedCredits).toBe(3);
    expect(result.remainingCredits).toBe(6);
    expect(result.remainingAfterPlanned).toBe(3);
  });

  it("caps completed and planned percentages at 100% combined and clamps remaining at 0", () => {
    const result = calculateCreditProgress(
      SAMPLE_COURSES,
      new Set(["CSC1001", "CSC3060", "CSC3150"]),
      new Set(["CSC1002"]),
      8,
    );
    expect(result.completedCredits).toBe(10);
    expect(result.plannedCredits).toBe(1);
    expect(result.completedPct).toBe(100);
    expect(result.plannedPct).toBe(0);
    expect(result.remainingCredits).toBe(0);
    expect(result.remainingAfterPlanned).toBe(0);
    expect(result.estimatedRemainingCourses).toBe(0);
  });

  it("respects custom creditsPerCourse and handles zero requiredCredits safely", () => {
    const custom = calculateCreditProgress(SAMPLE_COURSES, new Set(), new Set(), 10, 4);
    expect(custom.estimatedRemainingCourses).toBe(3);

    const zeroReq = calculateCreditProgress(SAMPLE_COURSES, new Set(), new Set(), 0);
    expect(zeroReq.targetCredits).toBe(1);
    expect(zeroReq.remainingCredits).toBe(0);
    expect(zeroReq.completedPct).toBe(0);
    expect(zeroReq.plannedPct).toBe(0);
  });
});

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
    expect(MAJOR_PLANS.every((plan) => plan.placeholder !== true)).toBe(true);
    expect(MINOR_PLANS.every((plan) => plan.placeholder !== true)).toBe(true);
    expect(major!.options.length).toBe(MAJOR_PLANS.length);
    expect(minor!.options.length).toBe(MINOR_PLANS.length);
    expect(major!.options.length).toBeGreaterThan(0);
  });

  it("uses Simplified Chinese UI copy and unified semantic theme tokens", () => {
    const { container } = render(<DegreeProgressPanel plannedCourseCodes={[]} />);
    expect(screen.getByText(/方案修读进度/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "一键载入示例档案" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "清空已修记录" })).toBeTruthy();
    expect(container.textContent).not.toContain("學分");
    expect(container.textContent).not.toContain("一鍵載入");
    expect(container.textContent).not.toContain("学習");
    expect(container.innerHTML).not.toMatch(/\b(slate|indigo|amber|emerald)-\d+\b/);

    // Verify expand/collapse all modules toggle works
    const toggleAll = screen.getByRole("button", { name: /全部收起/ });
    fireEvent.click(toggleAll);
    expect(screen.getByRole("button", { name: /全部展开/ })).toBeTruthy();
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

    expect(within(card).getByText("拟选")).toBeTruthy();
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
