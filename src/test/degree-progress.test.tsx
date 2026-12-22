import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { computeCreditProgress, DegreeProgressPanel } from "@/components/DegreeProgressPanel";
import { MAJOR_PLANS, MINOR_PLANS } from "@/lib/degreeRequirements";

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

describe("computeCreditProgress", () => {
  const sampleCourses = [
    { code: "csc1001", credits: 3 },
    { code: "CSC1002", credits: 1 },
    { code: "MAT1001", credits: 3 },
    { code: "STA2001", credits: 3 },
  ];

  it("computes credit totals, percentages, and remaining courses", () => {
    const result = computeCreditProgress(
      sampleCourses,
      new Set(["CSC1001", "CSC1002"]),
      new Set(["MAT1001"]),
      10,
    );

    expect(result).toEqual({
      completedCredits: 4,
      plannedCredits: 3,
      completedPct: 40,
      plannedPct: 30,
      remainingCredits: 6,
      remainingAfterPlanned: 3,
      estimatedRemainingCourses: 2,
    });
  });

  it("clamps completedPct to 100 and plannedPct to 100 - completedPct", () => {
    const overflowCompleted = computeCreditProgress(
      sampleCourses,
      new Set(["CSC1001", "CSC1002", "MAT1001"]),
      new Set(["STA2001"]),
      6,
    );
    expect(overflowCompleted.completedCredits).toBe(7);
    expect(overflowCompleted.completedPct).toBe(100);
    expect(overflowCompleted.plannedPct).toBe(0);
    expect(overflowCompleted.remainingCredits).toBe(0);
    expect(overflowCompleted.remainingAfterPlanned).toBe(0);
    expect(overflowCompleted.estimatedRemainingCourses).toBe(0);

    const overflowPlanned = computeCreditProgress(
      sampleCourses,
      new Set(["CSC1001"]),
      new Set(["MAT1001", "STA2001"]),
      5,
    );
    expect(overflowPlanned.completedPct).toBe(60);
    expect(overflowPlanned.plannedPct).toBe(40);
    expect(overflowPlanned.remainingCredits).toBe(2);
    expect(overflowPlanned.remainingAfterPlanned).toBe(0);
    expect(overflowPlanned.estimatedRemainingCourses).toBe(1);
  });

  it("excludes courses already completed from plannedCredits", () => {
    const result = computeCreditProgress(
      sampleCourses,
      new Set(["CSC1001"]),
      new Set(["CSC1001", "MAT1001"]),
      10,
    );

    expect(result.completedCredits).toBe(3);
    expect(result.plannedCredits).toBe(3);
    expect(result.remainingAfterPlanned).toBe(4);
  });

  it("handles zero required credits without division by zero", () => {
    const emptyProgress = computeCreditProgress(sampleCourses, new Set(), new Set(), 0);
    expect(emptyProgress).toEqual({
      completedCredits: 0,
      plannedCredits: 0,
      completedPct: 0,
      plannedPct: 0,
      remainingCredits: 0,
      remainingAfterPlanned: 0,
      estimatedRemainingCourses: 0,
    });

    const withCredits = computeCreditProgress(
      sampleCourses,
      new Set(["CSC1002"]),
      new Set(["MAT1001"]),
      0,
    );
    expect(withCredits.completedPct).toBe(100);
    expect(withCredits.plannedPct).toBe(0);
    expect(withCredits.remainingCredits).toBe(0);
    expect(withCredits.estimatedRemainingCourses).toBe(0);
  });

  it("uses custom creditsPerCourse and falls back to 3 when 0 or undefined", () => {
    const custom = computeCreditProgress(sampleCourses, new Set(), new Set(), 10, 4);
    expect(custom.estimatedRemainingCourses).toBe(3);

    const zeroFallback = computeCreditProgress(sampleCourses, new Set(), new Set(), 10, 0);
    expect(zeroFallback.estimatedRemainingCourses).toBe(4);

    const undefinedFallback = computeCreditProgress(
      sampleCourses,
      new Set(),
      new Set(),
      10,
      undefined,
    );
    expect(undefinedFallback.estimatedRemainingCourses).toBe(4);
  });
});
