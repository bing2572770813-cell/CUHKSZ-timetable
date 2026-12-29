import { describe, expect, it } from "vitest";
import { COURSES } from "@/lib/schedule/courses";
import { PRESETS, isHexColor, presetAt } from "@/lib/schedule/palette";
import { CURATED_EXCLUSIONS, applyCuratedRelations } from "@/lib/schedule/relations";
import type { Course } from "@/lib/schedule/types";

function makeCourse(
  code: string,
  overrides: Partial<Pick<Course, "exclusions" | "prerequisites">> = {},
): Course {
  return {
    code,
    name: `${code} Course`,
    credits: 3,
    language: "English",
    quota: 60,
    school: "SDS",
    level: "UG",
    terms: ["FALL"],
    prerequisites: overrides.prerequisites ? [...overrides.prerequisites] : [],
    exclusions: overrides.exclusions ? [...overrides.exclusions] : [],
    note: "",
    sections: [],
  };
}

function relativeLuminance(hex: string): number {
  const linearize = (channel255: number): number => {
    const srgb = channel255 / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("schedule/relations", () => {
  it("applies curated exclusions symmetrically, idempotently, and skips missing courses", () => {
    const fixtures = [
      makeCourse("CSC1001"),
      makeCourse("CSC1003"),
      makeCourse("STA2001"), // partner STA2001H intentionally absent
    ];

    applyCuratedRelations(fixtures);
    applyCuratedRelations(fixtures); // idempotent second call

    expect(fixtures[0]?.exclusions).toEqual(["CSC1003"]);
    expect(fixtures[1]?.exclusions).toEqual(["CSC1001"]);
    expect(fixtures[2]?.exclusions).toEqual([]);
  });

  it("normalizes, deduplicates, and strips self-references when applying curated exclusions", () => {
    const fixtures = [
      makeCourse(" csc1001 ", { exclusions: ["csc1001", "  ", "CSC1003", "csc1003"] }),
      makeCourse("csc1003"),
    ];

    applyCuratedRelations(fixtures);

    expect(fixtures[0]?.exclusions).toEqual(["CSC1003"]);
    expect(fixtures[1]?.exclusions).toEqual(["CSC1001"]);
  });

  it("applies every curated exclusion pair to the real COURSES catalog", () => {
    const byCode = new Map(COURSES.map((course) => [course.code, course]));
    for (const [left, right] of CURATED_EXCLUSIONS) {
      expect(byCode.get(left)?.exclusions).toContain(right);
      expect(byCode.get(right)?.exclusions).toContain(left);
    }
  });
});

describe("schedule/palette", () => {
  it("preserves palette integrity and ensures every preset satisfies WCAG 2.2 AA contrast", () => {
    expect(PRESETS.length).toBeGreaterThanOrEqual(8);

    const names = new Set<string>();
    const backgrounds = new Set<string>();

    for (const preset of PRESETS) {
      expect(preset.name.trim().length).toBeGreaterThan(0);
      expect(isHexColor(preset.bg)).toBe(true);
      expect(isHexColor(preset.fg)).toBe(true);
      names.add(preset.name);
      backgrounds.add(preset.bg.toLowerCase());

      expect(contrastRatio(preset.fg, preset.bg)).toBeGreaterThanOrEqual(4.5);
    }

    expect(names.size).toBe(PRESETS.length);
    expect(backgrounds.size).toBe(PRESETS.length);
  });

  it("handles presetAt wrap-around deterministically for positive, negative, and invalid indices", () => {
    expect(presetAt(0)).toEqual(PRESETS[0]);
    expect(presetAt(PRESETS.length)).toEqual(PRESETS[0]);
    expect(presetAt(PRESETS.length + 3)).toEqual(PRESETS[3]);
    expect(presetAt(-1)).toEqual(PRESETS[PRESETS.length - 1]);
    expect(presetAt(-PRESETS.length)).toEqual(PRESETS[0]);
    expect(presetAt(2.9)).toEqual(PRESETS[2]);
    expect(presetAt(Number.NaN)).toEqual(PRESETS[0]);
    expect(presetAt(Number.POSITIVE_INFINITY)).toEqual(PRESETS[0]);
    expect(presetAt(Number.NEGATIVE_INFINITY)).toEqual(PRESETS[0]);
  });

  it("validates 6-digit hex colors safely", () => {
    expect(isHexColor("#2f6f5e")).toBe(true);
    expect(isHexColor("#ABCDEF")).toBe(true);
    expect(isHexColor("#fff")).toBe(false);
    expect(isHexColor("2f6f5e")).toBe(false);
    expect(isHexColor("#gggggg")).toBe(false);
    expect(isHexColor("")).toBe(false);
    expect(isHexColor(null as unknown as string)).toBe(false);
  });
});
