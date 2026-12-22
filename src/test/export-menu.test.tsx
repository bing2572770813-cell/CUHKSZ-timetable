import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ExportMenu } from "@/components/schedule/ExportMenu";
import type { Slot } from "@/lib/schedule/conflicts";
import type { Block, Course } from "@/lib/schedule/types";

const toastSuccess = vi.fn();
const toastError = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}));

const sampleCourse: Course = {
  code: "CSC3050",
  name: "Computer Architecture",
  credits: 3,
  language: "English",
  quota: 100,
  school: "SDS",
  level: "UG",
  terms: ["FALL"],
  prerequisites: [],
  exclusions: [],
  note: "",
  sections: [],
};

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
  fireEvent.click(trigger);
}

describe("ExportMenu", () => {
  beforeEach(() => {
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  it("disables the export trigger when blocks is empty", () => {
    render(
      <ExportMenu
        scheduleName="默认方案"
        blocks={[]}
        slots={new Map()}
        conflictKeys={new Set()}
        courses={[]}
        selectedTerm="ALL"
        credits={0}
        courseCount={0}
      />,
    );

    const trigger = screen.getByTestId("export-menu-trigger");
    expect(trigger).toBeDisabled();
  });

  it("shows iCal, PNG, and Print/PDF options and downloads an .ics file when clicked", async () => {
    const createObjectURL = vi.fn(() => "blob:mock-ics-url");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, writable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, writable: true });

    render(
      <ExportMenu
        scheduleName="秋季方案"
        blocks={[sampleBlock]}
        slots={sampleSlots}
        conflictKeys={new Set()}
        courses={[sampleCourse]}
        selectedTerm="FALL"
        credits={3}
        courseCount={1}
      />,
    );

    openMenu();

    const icalItem = await screen.findByRole("menuitem", { name: /导出日历/ });
    expect(screen.getByRole("menuitem", { name: /导出图片/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /打印 \/ 导出 PDF/ })).toBeInTheDocument();

    fireEvent.click(icalItem);

    await waitFor(() => {
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(toastSuccess).toHaveBeenCalledWith(
        "已导出 iCalendar (.ics)",
        expect.objectContaining({
          description: expect.stringContaining("Apple"),
        }),
      );
    });
  });

  it("invokes window.print() when Print / PDF is selected", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);
    const onBeforePrint = vi.fn(() => false);

    render(
      <ExportMenu
        scheduleName="默认方案"
        blocks={[sampleBlock]}
        slots={sampleSlots}
        conflictKeys={new Set()}
        courses={[sampleCourse]}
        selectedTerm="ALL"
        credits={3}
        courseCount={1}
        onBeforePrint={onBeforePrint}
      />,
    );

    openMenu();

    const printItem = await screen.findByRole("menuitem", { name: /打印 \/ 导出 PDF/ });
    fireEvent.click(printItem);

    await waitFor(() => {
      expect(onBeforePrint).toHaveBeenCalledTimes(1);
      expect(printSpy).toHaveBeenCalledTimes(1);
    });
    printSpy.mockRestore();
  });
});
