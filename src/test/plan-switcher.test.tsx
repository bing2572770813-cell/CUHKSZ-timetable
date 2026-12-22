import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PlanSwitcher } from "@/components/schedule/PlanSwitcher";
import { MAX_PLANS } from "@/lib/schedule/plans";
import { EMPTY_STATE } from "@/lib/schedule/state";
import type { SavedPlan } from "@/lib/schedule/types";

function makePlan(id: string, name: string, courseCount = 0): SavedPlan {
  return {
    id,
    name,
    state: {
      selections: Array.from({ length: courseCount }, (_, i) => ({
        code: `CSC${1000 + i}`,
        picks: {},
        bg: "#2f6f5e",
        fg: "#ffffff",
      })),
      overrides: {},
    },
  };
}

describe("PlanSwitcher", () => {
  it("renders tabs, switches plans on click, and hides delete when only one plan exists", () => {
    const onSelect = vi.fn();
    render(
      <PlanSwitcher
        plans={[makePlan("plan-1", "方案 A", 2)]}
        activePlanId="plan-1"
        onSelect={onSelect}
        onCreate={vi.fn()}
        onDuplicate={vi.fn()}
        onRename={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    const tab = screen.getByRole("tab", { name: /方案 A/ });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("button", { name: /删除 方案 A/ })).toBeNull();

    fireEvent.click(tab);
    expect(onSelect).toHaveBeenCalledWith("plan-1");
  });

  it("supports creating, duplicating, switching, and deleting plans", () => {
    const onSelect = vi.fn();
    const onCreate = vi.fn();
    const onDuplicate = vi.fn();
    const onDelete = vi.fn();

    render(
      <PlanSwitcher
        plans={[makePlan("plan-1", "方案 A", 3), makePlan("plan-2", "方案 B", 1)]}
        activePlanId="plan-1"
        onSelect={onSelect}
        onCreate={onCreate}
        onDuplicate={onDuplicate}
        onRename={vi.fn()}
        onDelete={onDelete}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: /方案 B/ }));
    expect(onSelect).toHaveBeenCalledWith("plan-2");

    fireEvent.click(screen.getByRole("button", { name: "新建" }));
    expect(onCreate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "复制" }));
    expect(onDuplicate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "删除 方案 B" }));
    expect(onDelete).toHaveBeenCalledWith("plan-2");
  });

  it("supports inline renaming with Enter to commit and Escape to cancel", () => {
    const onRename = vi.fn();
    render(
      <PlanSwitcher
        plans={[makePlan("plan-1", "方案 A"), makePlan("plan-2", "方案 B")]}
        activePlanId="plan-1"
        onSelect={vi.fn()}
        onCreate={vi.fn()}
        onDuplicate={vi.fn()}
        onRename={onRename}
        onDelete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "重命名 方案 A" }));
    const input = screen.getByRole("textbox", { name: "编辑方案名称 方案 A" });
    fireEvent.change(input, { target: { value: "主选方案" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("plan-1", "主选方案");

    // Double-click and cancel with Escape
    fireEvent.doubleClick(screen.getByRole("tab", { name: /方案 B/ }));
    const inputB = screen.getByRole("textbox", { name: "编辑方案名称 方案 B" });
    fireEvent.change(inputB, { target: { value: "不会保存" } });
    fireEvent.keyDown(inputB, { key: "Escape" });
    expect(onRename).toHaveBeenCalledTimes(1);
  });

  it("disables create and duplicate buttons at MAX_PLANS", () => {
    const plans: SavedPlan[] = Array.from({ length: MAX_PLANS }, (_, i) => ({
      id: `plan-${i + 1}`,
      name: `方案 ${i + 1}`,
      state: EMPTY_STATE,
    }));

    render(
      <PlanSwitcher
        plans={plans}
        activePlanId="plan-1"
        onSelect={vi.fn()}
        onCreate={vi.fn()}
        onDuplicate={vi.fn()}
        onRename={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(screen.getByTestId("plan-count").textContent).toBe(`${MAX_PLANS}/${MAX_PLANS}`);
    expect((screen.getByRole("button", { name: "新建" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "复制" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
