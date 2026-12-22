import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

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

describe("study scheme picker", () => {
  beforeEach(() => {
    localStorage.clear();
  });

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

  it("uses Simplified Chinese UI copy and semantic theme classes", () => {
    const { container } = render(<DegreeProgressPanel plannedCourseCodes={["CSC3001"]} />);

    expect(screen.getByLabelText(/副修方案/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "一键载入示例档案" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "清空已修记录" })).toBeInTheDocument();
    expect(screen.getByText(/方案修读进度：/)).toBeInTheDocument();
    expect(screen.getByText(/已修完成（点击课程切换）/)).toBeInTheDocument();
    expect(screen.getByText(/本学期拟选（联动当前排课表）/)).toBeInTheDocument();
    expect(screen.getByText(/并非学校官方学位审核结果/)).toBeInTheDocument();
    expect(screen.getByText("拟选")).toBeInTheDocument();

    // Complete courses in the first module until satisfied to verify badge & success tokens
    const firstPlan = MAJOR_PLANS.find((plan) => plan.placeholder !== true)!;
    const firstModule = firstPlan.modules[0]!;
    for (const course of firstPlan.courses.filter((c) => c.category === firstModule.id)) {
      if (screen.queryByText("已达学分要求")) break;
      fireEvent.click(screen.getByText(course.code));
    }
    const satisfiedBadge = screen.getByText("已达学分要求");
    expect(satisfiedBadge).toBeInTheDocument();
    expect(satisfiedBadge).toHaveClass("bg-success-soft", "text-success-foreground");

    // Load demo preset and verify completed pills render, then clear
    fireEvent.click(screen.getByText("一键载入示例档案"));
    expect(screen.getAllByText("已修").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText("清空已修记录"));
    expect(screen.queryByText("已修")).not.toBeInTheDocument();

    // Verify no hardcoded palette utility classes remain in rendered DOM
    const html = container.innerHTML;
    expect(html).not.toMatch(/\b(bg-white|slate-|indigo-|amber-|emerald-)/);
  });
});
