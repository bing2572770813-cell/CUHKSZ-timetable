import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ColorPicker } from "@/components/schedule/ColorPicker";
import { SectionEditor } from "@/components/schedule/SectionEditor";
import { PRESETS } from "@/lib/schedule/palette";
import type { Meeting } from "@/lib/schedule/types";

afterEach(cleanup);

describe("SectionEditor quick-fill presets and inline validation", () => {
  const initialMeetings: Meeting[] = [
    { day: 1, start: 10 * 60 + 30, end: 11 * 60 + 50, location: "TB 201" },
  ];

  it("populates CUHKSZ standard class periods via one-click quick-fill chips", () => {
    const onChange = vi.fn();
    render(
      <SectionEditor
        name="CSC3050 LEC 01"
        title="LEC 01"
        meetings={initialMeetings}
        overridden={false}
        onChange={onChange}
      />,
    );

    const presetGroup = screen.getByRole("group", { name: "CSC3050 LEC 01 时间段 1 快捷节次" });
    expect(presetGroup).toBeInTheDocument();

    const activePreset = screen.getByRole("button", { name: "上午2 10:30–11:50" });
    expect(activePreset).toHaveAttribute("aria-pressed", "true");

    const afternoonPreset = screen.getByRole("button", { name: "下午1 13:30–14:50" });
    expect(afternoonPreset).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(afternoonPreset);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith([
      { day: 1, start: 13 * 60 + 30, end: 14 * 60 + 50, location: "TB 201" },
    ]);

    fireEvent.click(screen.getByRole("button", { name: "晚间 18:00–20:50" }));
    expect(onChange).toHaveBeenLastCalledWith([
      { day: 1, start: 18 * 60, end: 20 * 60 + 50, location: "TB 201" },
    ]);
  });

  it("shows accessible inline validation and blocks saving on reversed or equal times", () => {
    const onChange = vi.fn();
    render(
      <SectionEditor
        name="CSC3050 LEC 01"
        title="LEC 01"
        meetings={initialMeetings}
        overridden={false}
        onChange={onChange}
      />,
    );

    const startInput = screen.getByLabelText("CSC3050 LEC 01 时间段 1 开始时间");
    const endInput = screen.getByLabelText("CSC3050 LEC 01 时间段 1 结束时间");

    fireEvent.change(startInput, { target: { value: "12:30" } });
    expect(onChange).not.toHaveBeenCalled();
    expect(startInput).toHaveAttribute("aria-invalid", "true");
    expect(endInput).toHaveAttribute("aria-invalid", "true");

    const errorId = startInput.getAttribute("aria-describedby");
    expect(errorId).toBeTruthy();
    expect(endInput).toHaveAttribute("aria-describedby", errorId);

    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("id", errorId);
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveTextContent("开始时间必须早于结束时间");

    // Equal start and end time is also rejected.
    fireEvent.change(startInput, { target: { value: "11:50" } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("开始时间必须早于结束时间");

    // Correcting via quick-fill clears validation and saves.
    fireEvent.click(screen.getByRole("button", { name: "上午1 08:30–09:50" }));
    expect(onChange).toHaveBeenCalledWith([
      { day: 1, start: 8 * 60 + 30, end: 9 * 60 + 50, location: "TB 201" },
    ]);
    expect(startInput).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("shows inline validation and blocks saving on out-of-range times", () => {
    const onChange = vi.fn();
    render(
      <SectionEditor
        name="STA2001 TUT 01"
        title="TUT 01"
        meetings={initialMeetings}
        overridden={false}
        onChange={onChange}
      />,
    );

    const startInput = screen.getByLabelText("STA2001 TUT 01 时间段 1 开始时间");
    const endInput = screen.getByLabelText("STA2001 TUT 01 时间段 1 结束时间");

    fireEvent.change(startInput, { target: { value: "07:30" } });
    expect(onChange).not.toHaveBeenCalled();
    expect(startInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("status")).toHaveTextContent("时间需在课表范围 08:30–21:30 内");

    fireEvent.change(startInput, { target: { value: "10:30" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    fireEvent.change(endInput, { target: { value: "22:00" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(endInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("status")).toHaveTextContent("时间需在课表范围 08:30–21:30 内");
  });

  it("clears inline errors on reset and invokes onReset", () => {
    const onChange = vi.fn();
    const onReset = vi.fn();
    render(
      <SectionEditor
        name="CSC3050 LEC 01"
        title="LEC 01"
        meetings={initialMeetings}
        overridden={true}
        onChange={onChange}
        onReset={onReset}
      />,
    );

    const startInput = screen.getByLabelText("CSC3050 LEC 01 时间段 1 开始时间");
    fireEvent.change(startInput, { target: { value: "14:00" } });
    expect(screen.getByRole("status")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "恢复默认" }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("ColorPicker radiogroup accessibility and keyboard navigation", () => {
  function StatefulColorPicker({ initialBg, initialFg }: { initialBg: string; initialFg: string }) {
    const [colors, setColors] = useState({ bg: initialBg, fg: initialFg });
    return (
      <ColorPicker
        code="CSC3050"
        bg={colors.bg}
        fg={colors.fg}
        onChange={(patch) => setColors((prev) => ({ ...prev, ...patch }))}
      />
    );
  }

  it("exposes radiogroup/radio ARIA attributes, accessible names, and roving tabIndex", () => {
    const secondPreset = PRESETS[1]!;
    render(
      <ColorPicker code="CSC3050" bg={secondPreset.bg} fg={secondPreset.fg} onChange={vi.fn()} />,
    );

    const group = screen.getByRole("radiogroup", { name: "CSC3050 预设配色" });
    expect(group).toBeInTheDocument();

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(PRESETS.length);

    radios.forEach((radio, index) => {
      const preset = PRESETS[index]!;
      expect(radio).toHaveAttribute("aria-label", `CSC3050 配色 ${preset.name}`);
      expect(radio).toHaveAttribute("title", preset.name);
      expect(radio).toHaveAttribute("aria-checked", index === 1 ? "true" : "false");
      expect(radio).toHaveAttribute("tabindex", index === 1 ? "0" : "-1");
    });
  });

  it("keeps the first preset tabbable when a custom non-preset color is active", () => {
    render(<ColorPicker code="CSC3050" bg="#123456" fg="#fafafa" onChange={vi.fn()} />);

    const radios = screen.getAllByRole("radio");
    expect(radios[0]).toHaveAttribute("tabindex", "0");
    expect(radios[0]).toHaveAttribute("aria-checked", "false");
    for (let i = 1; i < radios.length; i++) {
      expect(radios[i]).toHaveAttribute("tabindex", "-1");
      expect(radios[i]).toHaveAttribute("aria-checked", "false");
    }
  });

  it("supports ArrowRight, ArrowLeft, ArrowDown, ArrowUp, Home, and End navigation", () => {
    const first = PRESETS[0]!;
    render(<StatefulColorPicker initialBg={first.bg} initialFg={first.fg} />);

    const radios = screen.getAllByRole("radio");
    const lastIndex = radios.length - 1;

    radios[0]!.focus();
    fireEvent.keyDown(radios[0]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(radios[1]);
    expect(radios[1]).toHaveAttribute("aria-checked", "true");
    expect(radios[1]).toHaveAttribute("tabindex", "0");
    expect(radios[0]).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(radios[1]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(radios[2]);
    expect(radios[2]).toHaveAttribute("aria-checked", "true");

    fireEvent.keyDown(radios[2]!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(radios[1]);
    expect(radios[1]).toHaveAttribute("aria-checked", "true");

    fireEvent.keyDown(radios[1]!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(radios[0]);
    expect(radios[0]).toHaveAttribute("aria-checked", "true");

    // Wrap backward from first to last.
    fireEvent.keyDown(radios[0]!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(radios[lastIndex]);
    expect(radios[lastIndex]).toHaveAttribute("aria-checked", "true");

    // Wrap forward from last to first.
    fireEvent.keyDown(radios[lastIndex]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(radios[0]);
    expect(radios[0]).toHaveAttribute("aria-checked", "true");

    // End and Home jump to boundaries.
    fireEvent.keyDown(radios[0]!, { key: "End" });
    expect(document.activeElement).toBe(radios[lastIndex]);
    expect(radios[lastIndex]).toHaveAttribute("aria-checked", "true");

    fireEvent.keyDown(radios[lastIndex]!, { key: "Home" });
    expect(document.activeElement).toBe(radios[0]);
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
  });

  it("invokes onChange for preset clicks and custom color inputs", () => {
    const onChange = vi.fn();
    const first = PRESETS[0]!;
    const third = PRESETS[2]!;
    render(<ColorPicker code="MAT3007" bg={first.bg} fg={first.fg} onChange={onChange} />);

    fireEvent.click(screen.getByRole("radio", { name: `MAT3007 配色 ${third.name}` }));
    expect(onChange).toHaveBeenCalledWith({ bg: third.bg, fg: third.fg });

    fireEvent.change(screen.getByLabelText("MAT3007 背景色"), { target: { value: "#334455" } });
    expect(onChange).toHaveBeenCalledWith({ bg: "#334455" });

    fireEvent.change(screen.getByLabelText("MAT3007 文字色"), { target: { value: "#eeeeee" } });
    expect(onChange).toHaveBeenCalledWith({ fg: "#eeeeee" });
  });
});
