import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CampusDaydreamPanel } from "@/components/schedule/CampusDaydreamPanel";
import { buildCourseIndex } from "@/lib/schedule/catalog";
import { COURSES } from "@/lib/schedule/courses";
import { DAYDREAM_QUESTS_STORAGE_KEY } from "@/lib/schedule/daydream";
import * as postcardModule from "@/lib/schedule/postcard";
import type { Block } from "@/lib/schedule/types";
import { routeTree } from "@/routeTree.gen";

const courseByCode = buildCourseIndex(COURSES);

const sampleBlocks: Block[] = [
  {
    key: "STA2001:FALL_L01:0",
    code: "STA2001",
    sectionId: "FALL_L01",
    term: "FALL",
    label: "LEC 01",
    day: 1,
    start: 510,
    end: 600,
    location: "Teaching B 201",
    instructor: "Prof. Zhang",
    bg: "#2f6f5e",
    fg: "#ffffff",
  },
  {
    key: "MAT2040:FALL_L01:0",
    code: "MAT2040",
    sectionId: "FALL_L01",
    term: "FALL",
    label: "LEC 01",
    day: 1,
    start: 720,
    end: 810,
    location: "Teaching A 102",
    instructor: "Prof. Li",
    bg: "#3b5b92",
    fg: "#ffffff",
  },
];

describe("CampusDaydreamPanel", () => {
  beforeEach(() => {
    window.localStorage.removeItem(DAYDREAM_QUESTS_STORAGE_KEY);
  });

  it("renders RPG stamina progressbars, persists quest XP across remounts, and resets cleanly", () => {
    const { unmount } = render(
      <CampusDaydreamPanel
        blocks={sampleBlocks}
        courseByCode={courseByCode}
        credits={6}
        conflictCount={0}
        scheduleId="plan-persist-test"
        scheduleName="默认方案"
        selectedTerm="ALL"
        onLoadExample={vi.fn()}
        onReturnToSchedule={vi.fn()}
      />,
    );

    expect(screen.getByRole("heading", { level: 2 })).toBeTruthy();
    const progressbars = screen.getAllByRole("progressbar");
    expect(progressbars.length).toBeGreaterThanOrEqual(7); // 6 days + 1 XP bar

    const resetBtn = screen.getByRole("button", { name: "重置进度" }) as HTMLButtonElement;
    expect(resetBtn.disabled).toBe(true);

    const completeButtons = screen.getAllByRole("button", { name: "完成打卡" });
    expect(completeButtons.length).toBe(2);

    fireEvent.click(completeButtons[0]!);
    expect(screen.getByRole("button", { name: "已打卡" })).toBeTruthy();
    expect(screen.getByTestId("daydream-live-region").textContent).toContain("已完成");
    expect(resetBtn.disabled).toBe(false);

    // Remount to simulate page reload and verify quest progress persisted
    unmount();
    render(
      <CampusDaydreamPanel
        blocks={sampleBlocks}
        courseByCode={courseByCode}
        credits={6}
        conflictCount={0}
        scheduleId="plan-persist-test"
        scheduleName="默认方案"
        selectedTerm="ALL"
        onLoadExample={vi.fn()}
        onReturnToSchedule={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "已打卡" })).toBeTruthy();
    const resetAfterReload = screen.getByRole("button", { name: "重置进度" }) as HTMLButtonElement;
    expect(resetAfterReload.disabled).toBe(false);

    fireEvent.click(resetAfterReload);
    expect(screen.queryByRole("button", { name: "已打卡" })).toBeNull();
    expect(resetAfterReload.disabled).toBe(true);
    expect(screen.getByTestId("daydream-live-region").textContent).toContain("已重置");
  });

  it("supports switching to serendipity tab and summoning a parallel-universe friend preset", () => {
    render(
      <CampusDaydreamPanel
        blocks={sampleBlocks}
        courseByCode={courseByCode}
        credits={6}
        conflictCount={0}
        scheduleName="默认方案"
        selectedTerm="ALL"
        onLoadExample={vi.fn()}
        onReturnToSchedule={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: /咖啡偶遇/ }));
    expect(screen.getByText("你的校园留白雷达")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /神仙湖观星搭子/ }));
    expect(screen.getByText(/共同偶遇窗口/)).toBeTruthy();
  });

  it("supports switching to soundscape & postcard tab, copying text, and saving PNG postcard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const downloadSpy = vi.spyOn(postcardModule, "downloadPostcardPng").mockResolvedValue(true);

    render(
      <CampusDaydreamPanel
        blocks={sampleBlocks}
        courseByCode={courseByCode}
        credits={6}
        conflictCount={0}
        scheduleName="默认方案"
        selectedTerm="ALL"
        onLoadExample={vi.fn()}
        onReturnToSchedule={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: /神仙湖夜色/ }));
    expect(screen.getByTestId("daydream-postcard").textContent).toContain("平行学期明信片");

    fireEvent.click(screen.getByRole("button", { name: /神仙湖微雨/ }));
    expect(screen.getByText("播放中")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "复制明信片" }));
    });
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "保存明信片图片 (PNG)" }));
    });
    await waitFor(() => {
      expect(downloadSpy).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId("daydream-live-region").textContent).toContain("明信片图片");
    downloadSpy.mockRestore();
  });

  it("offers a one-click load example button when the schedule is empty", () => {
    const onLoadExample = vi.fn();
    render(
      <CampusDaydreamPanel
        blocks={[]}
        courseByCode={courseByCode}
        credits={0}
        conflictCount={0}
        scheduleName="默认方案"
        selectedTerm="ALL"
        onLoadExample={onLoadExample}
        onReturnToSchedule={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "载入示例课表，开启梦境" }));
    expect(onLoadExample).toHaveBeenCalledTimes(1);
  });
});

describe("Main route integration for 白日梦境", () => {
  it("switches to 白日梦境 from the main nav with zero skipped heading levels", async () => {
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/"] }),
      context: { queryClient: new QueryClient() },
    });
    await router.load();
    const { container } = render(<RouterProvider router={router} />);

    const nav = screen.getByRole("navigation", { name: "主视图切换" });
    const daydreamBtn = within(nav).getByRole("button", { name: "白日梦境" });
    expect(daydreamBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(daydreamBtn);
    expect(daydreamBtn.getAttribute("aria-pressed")).toBe("true");

    await waitFor(() => {
      expect(screen.getByTestId("daydream-panel")).toBeTruthy();
    });

    // Verify heading sequence h1 -> h2 -> h3 -> h4 has no skipped levels
    const headings = Array.from(container.querySelectorAll("h1, h2, h3, h4, h5, h6"));
    let prevLevel = 0;
    for (const heading of headings) {
      const level = Number(heading.tagName[1]);
      if (prevLevel > 0) {
        expect(level).toBeLessThanOrEqual(prevLevel + 1);
      } else {
        expect(level).toBe(1);
      }
      prevLevel = level;
    }
  });
});
