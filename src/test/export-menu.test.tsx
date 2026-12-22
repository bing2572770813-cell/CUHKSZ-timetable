import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ExportMenu } from "@/components/schedule/ExportMenu";
import type { Slot } from "@/lib/schedule/conflicts";
import type { Block } from "@/lib/schedule/types";

const toastSuccess = vi.fn();
const toastError = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}));

const sampleBlock: Block = {
  key: "CSC3050:FALL_L01:0",
  code: "CSC3050",
  sectionId: "FALL_L01",
  term: "FALL",
  label: "LEC 01",
  day: 1,
  start: 540,
  end: 620,
  location: "Teaching B 201",
  instructor: "Rui CHEN",
  bg: "#2f6f5e",
  fg: "#ffffff",
};

const sampleSlots = new Map<string, Slot>([[sampleBlock.key, { col: 0, cols: 1 }]]);

function openMenu() {
  const trigger = screen.getByTestId("export-menu-trigger");
  fireEvent.keyDown(trigger, { key: "Enter" });
}

describe("ExportMenu", () => {
  beforeEach(() => {
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  it("shows iCal, PNG, and Print/PDF options and disables them when blocks is empty", async () => {
    render(
      <ExportMenu blocks={[]} slots={new Map()} conflictKeys={new Set()} selectedTerm="ALL" />,
    );

    openMenu();

    const icalItem = await screen.findByRole("menuitem", { name: /导出日历/ });
    const pngItem = screen.getByRole("menuitem", { name: /导出课表图片/ });
    const printItem = screen.getByRole("menuitem", { name: /打印 \/ 导出 PDF/ });

    expect(icalItem.getAttribute("aria-disabled")).toBe("true");
    expect(pngItem.getAttribute("aria-disabled")).toBe("true");
    expect(printItem.getAttribute("aria-disabled")).toBe("true");
  });

  it("downloads an .ics file and shows a success toast when blocks are present", async () => {
    const createObjectURL = vi.fn(() => "blob:mock-ics-url");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, writable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, writable: true });

    render(
      <ExportMenu
        blocks={[sampleBlock]}
        slots={sampleSlots}
        conflictKeys={new Set()}
        selectedTerm="FALL"
        termLabel="秋季"
      />,
    );

    openMenu();

    const icalItem = await screen.findByRole("menuitem", { name: /导出日历/ });
    expect(icalItem.getAttribute("aria-disabled")).not.toBe("true");
    fireEvent.click(icalItem);

    await waitFor(() => {
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(toastSuccess).toHaveBeenCalledWith(
        "已导出日历文件 (.ics)",
        expect.objectContaining({
          description: expect.stringContaining("cuhksz-timetable-fall.ics"),
        }),
      );
    });
  });

  it("invokes window.print() when Print / PDF is selected", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    render(
      <ExportMenu
        blocks={[sampleBlock]}
        slots={sampleSlots}
        conflictKeys={new Set()}
        selectedTerm="ALL"
      />,
    );

    openMenu();

    const printItem = await screen.findByRole("menuitem", { name: /打印 \/ 导出 PDF/ });
    fireEvent.click(printItem);

    await waitFor(() => {
      expect(printSpy).toHaveBeenCalledTimes(1);
    });
    printSpy.mockRestore();
  });
});
