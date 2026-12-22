import fs from "node:fs";
import path from "node:path";

import { render, screen } from "@testing-library/react";
import { lazy, Suspense } from "react";
import { describe, expect, it } from "vitest";

import { DegreeProgressPanel } from "@/components/DegreeProgressPanel";
import {
  isCompletePlan,
  MAJOR_PLANS,
  MINOR_PLANS,
  type ProgramPlan,
} from "@/lib/degreeRequirements";

describe("study scheme picker", () => {
  it("excludes placeholder plans and TODO courses from runtime exports", () => {
    expect(MAJOR_PLANS.length).toBeGreaterThan(0);
    expect(MINOR_PLANS.length).toBeGreaterThan(0);

    for (const plan of [...MAJOR_PLANS, ...MINOR_PLANS]) {
      expect(plan.placeholder, plan.id).not.toBe(true);
      expect(
        plan.courses.some((course) => course.code.startsWith("TODO-")),
        plan.id,
      ).toBe(false);
    }
  });

  it("rejects placeholder and TODO plans via isCompletePlan", () => {
    const flaggedPlaceholder: ProgramPlan = {
      id: "placeholder-flag",
      name: "Flagged Placeholder",
      type: "major",
      placeholder: true,
      schemeCreditsRequired: 70,
      modules: [],
      courses: [
        {
          code: "CSC1001",
          nameEn: "Intro",
          nameZh: "導論",
          credits: 3,
          category: "major-core",
        },
      ],
    };

    const todoCoursePlan: ProgramPlan = {
      id: "todo-course",
      name: "Todo Course Plan",
      type: "minor",
      schemeCreditsRequired: 18,
      modules: [],
      courses: [
        {
          code: "TODO-1",
          nameEn: "Pending",
          nameZh: "待補充",
          credits: 3,
          category: "minor-elective",
        },
      ],
    };

    expect(isCompletePlan(flaggedPlaceholder)).toBe(false);
    expect(isCompletePlan(todoCoursePlan)).toBe(false);
    expect(isCompletePlan(MAJOR_PLANS[0]!)).toBe(true);
    expect(isCompletePlan(MINOR_PLANS[0]!)).toBe(true);
  });

  it("only offers plans that carry real course data", () => {
    render(<DegreeProgressPanel plannedCourseCodes={[]} />);
    const [major, minor] = screen.getAllByRole("combobox") as HTMLSelectElement[];
    expect(major!.options.length).toBe(MAJOR_PLANS.length);
    expect(minor!.options.length).toBe(MINOR_PLANS.length);
  });

  it("lazy-loads DegreeProgressPanel on the / route without static imports", async () => {
    const indexRouteSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/routes/index.tsx"),
      "utf-8",
    );
    expect(indexRouteSource).not.toMatch(
      /^import\s+.*from\s+["']@\/components\/DegreeProgressPanel["']/m,
    );
    expect(indexRouteSource).not.toMatch(/^import\s+.*from\s+["']@\/lib\/degreeRequirements["']/m);
    expect(indexRouteSource).toContain('import("@/components/DegreeProgressPanel")');
    expect(indexRouteSource).toContain("<Suspense");

    const LazyPanel = lazy(() =>
      import("@/components/DegreeProgressPanel").then((module) => ({
        default: module.DegreeProgressPanel,
      })),
    );

    render(
      <Suspense fallback={<div role="status">Loading degree progress</div>}>
        <LazyPanel plannedCourseCodes={[]} />
      </Suspense>,
    );

    const comboboxes = await screen.findAllByRole("combobox");
    expect(comboboxes).toHaveLength(2);
  });

  it("excludes placeholder plan data from built client route chunks when present", () => {
    const assetsDir = path.resolve(process.cwd(), ".output/public/assets");
    if (!fs.existsSync(assetsDir)) {
      return;
    }

    const assetFiles = fs.readdirSync(assetsDir);
    const routeChunks = assetFiles.filter((file) => /^routes-.*\.js$/.test(file));
    const panelChunks = assetFiles.filter((file) => /^DegreeProgressPanel-.*\.js$/.test(file));

    expect(routeChunks.length).toBeGreaterThan(0);
    expect(panelChunks.length).toBeGreaterThan(0);

    for (const file of routeChunks) {
      const content = fs.readFileSync(path.join(assetsDir, file), "utf-8");
      expect(content).not.toContain("cuhksz_timetable_degree_progress_v2");
      expect(content).not.toContain("TODO-");
      expect(content).not.toContain("placeholder:!0");
    }

    for (const file of panelChunks) {
      const content = fs.readFileSync(path.join(assetsDir, file), "utf-8");
      expect(content).not.toMatch(/TODO-\d+/);
      expect(content).not.toContain("placeholder:!0");
      expect(content).not.toContain("待補充課程模組");
    }
  });
});
