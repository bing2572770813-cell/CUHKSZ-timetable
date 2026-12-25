import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { toast, Toaster } from "@/components/ui/sonner";

describe("in-repo accessible toast module", () => {
  afterEach(() => {
    act(() => {
      toast.dismiss();
    });
    vi.useRealTimers();
  });

  it("mounts zero DOM nodes when the toast queue is empty", () => {
    const { container } = render(<Toaster position="bottom-center" />);
    expect(container.firstChild).toBeNull();
  });

  it("renders default, success, and error toasts with proper ARIA roles and descriptions", () => {
    render(<Toaster position="bottom-center" />);

    act(() => {
      toast("已新建空白备选方案", { description: "默认提示" });
      toast.success("已导出日历文件 (.ics)", { description: "共 16 周" });
      toast.error("导出壁纸失败", { description: "浏览器不支持" });
    });

    const items = screen.getAllByTestId("toast");
    expect(items).toHaveLength(3);

    expect(items[0]).toHaveAttribute("role", "status");
    expect(items[0]).toHaveAttribute("aria-live", "polite");
    expect(items[0]).toHaveTextContent("已新建空白备选方案");
    expect(items[0]).toHaveTextContent("默认提示");

    expect(items[1]).toHaveAttribute("role", "status");
    expect(items[1]).toHaveAttribute("data-variant", "success");
    expect(items[1]).toHaveTextContent("已导出日历文件 (.ics)");

    expect(items[2]).toHaveAttribute("role", "alert");
    expect(items[2]).toHaveAttribute("aria-live", "assertive");
    expect(items[2]).toHaveAttribute("data-variant", "error");
    expect(items[2]).toHaveTextContent("导出壁纸失败");
  });

  it("invokes undo action, dismisses immediately, and clears the auto-dismiss timer", () => {
    vi.useFakeTimers();
    const onUndo = vi.fn();
    render(<Toaster position="bottom-center" />);

    act(() => {
      toast("已移除 STA2001", {
        action: { label: "撤销", onClick: onUndo },
      });
    });

    expect(screen.getAllByTestId("toast")).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: "撤销" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("toast")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("auto-dismisses toasts after 5000 ms and unmounts the container when empty", () => {
    vi.useFakeTimers();
    const { container } = render(<Toaster position="bottom-center" />);

    act(() => {
      toast("已重命名为「Plan B」");
    });
    expect(screen.getByTestId("toast")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(screen.getByTestId("toast")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("toast")).toBeNull();
    expect(container.firstChild).toBeNull();
  });

  it("caps visible toasts to 3, evicting oldest toast and cleaning up its timer", () => {
    vi.useFakeTimers();
    render(<Toaster position="bottom-center" />);

    act(() => {
      toast("Toast 1");
      toast("Toast 2");
      toast("Toast 3");
      toast("Toast 4");
    });

    const items = screen.getAllByTestId("toast");
    expect(items).toHaveLength(3);
    expect(items.map((el) => el.textContent)).toEqual(["Toast 2", "Toast 3", "Toast 4"]);
    expect(vi.getTimerCount()).toBe(3);

    act(() => {
      toast.dismiss();
    });
    expect(vi.getTimerCount()).toBe(0);
    expect(screen.queryByTestId("toast")).toBeNull();
  });
});
