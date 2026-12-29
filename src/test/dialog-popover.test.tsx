import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Dialog } from "@/components/ui/dialog";
import { AnchoredPopover, Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

describe("Dialog & Popover accessibility and reflow invariants", () => {
  it("renders Dialog with vertical overflow scrolling and a fallback accessible name", () => {
    render(
      <Dialog open onOpenChange={vi.fn()} dialogTestId="test-dialog">
        <div>内容</div>
      </Dialog>,
    );

    const dialog = screen.getByTestId("test-dialog");
    expect(dialog).toHaveAttribute("role", "dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-label", "对话框");
    expect(dialog.className).toContain("overflow-y-auto");
    expect(dialog.className).not.toContain("overflow-hidden");
    expect(dialog.className).toContain("max-h-[calc(100dvh-1.5rem)]");
  });

  it("derives fallback aria-label for PopoverContent from trigger when role='dialog' and enforces safe max-h + overflow-y-auto", () => {
    render(
      <Popover>
        <PopoverTrigger aria-label="更多课表操作">更多</PopoverTrigger>
        <PopoverContent data-testid="test-popover">
          <button type="button">导出课表</button>
        </PopoverContent>
      </Popover>,
    );

    fireEvent.click(screen.getByRole("button", { name: "更多课表操作" }));
    const popover = screen.getByTestId("test-popover");
    expect(popover).toHaveAttribute("role", "dialog");
    expect(popover).toHaveAttribute("aria-label", "更多课表操作");
    expect(popover.className).toContain("overflow-y-auto");
    expect(popover.className).toContain("max-h-[calc(100dvh-1.5rem)]");
    expect(popover.style.maxHeight).toBe("calc(100dvh - 24px)");
  });

  it("forwards explicit aria-label and aria-labelledby on PopoverContent without overriding", () => {
    render(
      <Popover>
        <PopoverTrigger>打开菜单</PopoverTrigger>
        <PopoverContent data-testid="labelled-popover" aria-labelledby="custom-pop-title">
          <h3 id="custom-pop-title">自定义标题</h3>
        </PopoverContent>
      </Popover>,
    );

    fireEvent.click(screen.getByRole("button", { name: "打开菜单" }));
    const popover = screen.getByTestId("labelled-popover");
    expect(popover).toHaveAttribute("aria-labelledby", "custom-pop-title");
    expect(popover.getAttribute("aria-label")).toBeNull();
  });

  it("falls back to generic localized label when anchor has neither aria-label nor text", () => {
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    try {
      render(
        <AnchoredPopover open anchorEl={anchor} onOpenChange={vi.fn()} data-testid="icon-popover">
          <span>图标菜单内容</span>
        </AnchoredPopover>,
      );

      const popover = screen.getByTestId("icon-popover");
      expect(popover).toHaveAttribute("aria-label", "弹出菜单");
    } finally {
      anchor.remove();
    }
  });
});
