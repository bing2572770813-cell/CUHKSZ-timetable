import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { DegreeProgressPanel } from "@/components/DegreeProgressPanel";
import { MAJOR_PLANS, MINOR_PLANS } from "@/lib/degreeRequirements";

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
    expect(major!.options.length).toBe(
      MAJOR_PLANS.filter((plan) => plan.placeholder !== true).length,
    );
    expect(minor!.options.length).toBe(
      MINOR_PLANS.filter((plan) => plan.placeholder !== true).length,
    );
    expect(major!.options.length).toBeLessThan(MAJOR_PLANS.length);
  });

  it("uses Simplified Chinese UI copy and semantic theme classes", () => {
    const { container } = render(<DegreeProgressPanel plannedCourseCodes={["CSC3001"]} />);

    expect(screen.getByText(/副修方案 Minor Programme（可选）/)).toBeInTheDocument();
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
