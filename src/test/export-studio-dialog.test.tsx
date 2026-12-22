import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ExportMenu } from "@/components/schedule/ExportMenu";
import { ExportStudioDialog } from "@/components/schedule/ExportStudioDialog";
import type { Slot } from "@/lib/schedule/conflicts";
import * as exportIcs from "@/lib/schedule/exportIcs";
import * as exportWallpaper from "@/lib/schedule/exportWallpaper";
import type { Block, Course } from "@/lib/schedule/types";

const COURSE: Course = {
  code: "CSC3050",
  name: "Computer Architecture",
  credits: 3,
  language: "English",
  quota: 60,
  school: "SDS",
  level: "UG",
  terms: ["FALL"],
  prerequisites: [],
  exclusions: [],
  note: "",
  sections: [
    {
      id: "FALL_L01",
      term: "FALL",
      type: "LEC",
      label: "LEC 01",
      instructor: "Prof. Chen",
      meetings: [{ day: 1, start: 540, end: 620, location: "TB 201" }],
    },
  ],
};

const BLOCK: Block = {
  key: "CSC3050:FALL_L01:0",
  code: "CSC3050",
  sectionId: "FALL_L01",
  term: "FALL",
  label: "LEC 01",
  day: 1,
  start: 540,
  end: 620,
  location: "TB 201",
  instructor: "Prof. Chen",
  bg: "#2f6f5e",
  fg: "#ffffff",
};

const SLOTS = new Map<string, Slot>([[BLOCK.key, { col: 0, cols: 1 }]]);

describe("ExportStudioDialog & ExportMenu", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("opens from ExportMenu trigger and closes via Escape key and close button", async () => {
    render(
      <ExportMenu
        scheduleName="默认方案"
        blocks={[BLOCK]}
        slots={SLOTS}
        conflictKeys={new Set()}
        courses={[COURSE]}
        selectedTerm="FALL"
        credits={3}
        courseCount={1}
      />,
    );

    const trigger = screen.getByTestId("export-menu-trigger");
    fireEvent.click(trigger);

    const dialog = await screen.findByTestId("export-studio-dialog");
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");

    // Close via Escape
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("export-studio-dialog")).toBeNull();
    });

    // Reopen and close via close button
    fireEvent.click(trigger);
    await screen.findByTestId("export-studio-dialog");
    fireEvent.click(screen.getByRole("button", { name: "关闭导出工作室" }));
    await waitFor(() => {
      expect(screen.queryByTestId("export-studio-dialog")).toBeNull();
    });
  });

  it("triggers .ics download with configured semester start date and week count", () => {
    const icsSpy = vi.spyOn(exportIcs, "downloadScheduleIcs").mockReturnValue("默认方案-秋季.ics");
    const onOpenChange = vi.fn();

    render(
      <ExportStudioDialog
        open
        onOpenChange={onOpenChange}
        scheduleName="默认方案"
        blocks={[BLOCK]}
        slots={SLOTS}
        conflictKeys={new Set()}
        courses={[COURSE]}
        selectedTerm="FALL"
        credits={3}
        courseCount={1}
      />,
    );

    // Select 18 weeks and change start date
    const dateInput = screen.getByLabelText(/第 1 周起始日期/) as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-09-02" } });
    expect(screen.getByText("2026-08-31")).toBeTruthy();

    const week18Btn = screen.getByRole("button", { name: "18" });
    fireEvent.click(week18Btn);
    expect(week18Btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("download-ics-button"));
    expect(icsSpy).toHaveBeenCalledTimes(1);
    const [, , options] = icsSpy.mock.calls[0]!;
    expect(options?.weeks).toBe(18);
    expect(screen.getByTestId("export-studio-status").textContent).toContain("共 18 周");
  });

  it("switches to wallpaper tab, selects Phone Dark preset, and triggers PNG download", async () => {
    const pngSpy = vi.spyOn(exportWallpaper, "downloadWallpaperPng").mockResolvedValue(true);

    render(
      <ExportStudioDialog
        open
        onOpenChange={vi.fn()}
        scheduleName="默认方案"
        blocks={[BLOCK]}
        slots={SLOTS}
        conflictKeys={new Set()}
        courses={[COURSE]}
        selectedTerm="FALL"
        credits={3}
        courseCount={1}
      />,
    );

    const wallpaperTab = screen.getByRole("tab", { name: /高清壁纸/ });
    fireEvent.click(wallpaperTab);
    expect(wallpaperTab.getAttribute("aria-selected")).toBe("true");

    const phoneBtn = screen.getByRole("button", { name: /手机锁屏/ });
    fireEvent.click(phoneBtn);
    expect(phoneBtn.getAttribute("aria-pressed")).toBe("true");

    const darkBtn = screen.getByRole("button", { name: /深色夜幕/ });
    fireEvent.click(darkBtn);
    expect(darkBtn.getAttribute("aria-pressed")).toBe("true");

    expect(screen.getByTestId("wallpaper-preview-canvas")).toBeTruthy();

    fireEvent.click(screen.getByTestId("download-wallpaper-button"));
    await waitFor(() => {
      expect(pngSpy).toHaveBeenCalledTimes(1);
    });
    const [, , , options] = pngSpy.mock.calls[0]!;
    expect(options?.preset).toBe("phone");
    expect(options?.theme).toBe("dark");
    expect(screen.getByTestId("export-studio-status").textContent).toContain("1170×2532");
  });

  it("disables .ics download with a helpful notice when the schedule has no blocks", () => {
    render(
      <ExportStudioDialog
        open
        onOpenChange={vi.fn()}
        scheduleName="空白方案"
        blocks={[]}
        slots={new Map()}
        conflictKeys={new Set()}
        courses={[COURSE]}
        selectedTerm="ALL"
        credits={0}
        courseCount={0}
      />,
    );

    const downloadBtn = screen.getByTestId("download-ics-button") as HTMLButtonElement;
    expect(downloadBtn.disabled).toBe(true);
    expect(screen.getByText(/当前课表暂无有效上课时间/)).toBeTruthy();
  });
});
