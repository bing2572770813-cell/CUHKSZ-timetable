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

  it("keeps persistent polite and assertive live regions mounted even when the toast queue is empty", () => {
    render(<Toaster position="bottom-center" />);

    const region = screen.getByTestId("toaster");
    expect(region).toHaveAttribute("role", "region");
    expect(region).toHaveAttribute("aria-label", "通知提示");

    const polite = screen.getByTestId("toaster-live-polite");
    expect(polite).toHaveAttribute("aria-live", "polite");
    expect(polite.childElementCount).toBe(0);

    const assertive = screen.getByTestId("toaster-live-assertive");
    expect(assertive).toHaveAttribute("aria-live", "assertive");
    expect(assertive.childElementCount).toBe(0);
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

  it("keeps action toasts persistent without auto-dismissing after 5 seconds and supports undo + manual close", () => {
    vi.useFakeTimers();
    const onUndo = vi.fn();
    render(<Toaster position="bottom-center" />);

    act(() => {
      toast("已移除 STA2001", {
        action: { label: "撤销", onClick: onUndo },
      });
    });

    expect(screen.getAllByTestId("toast")).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);

    // Must NOT auto-dismiss after 5 seconds or even 60 seconds
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByTestId("toast")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "撤销" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("toast")).toBeNull();

    // Explicit close button dismisses an action toast without invoking undo
    act(() => {
      toast("已移除 CSC3050", {
        action: { label: "撤销", onClick: onUndo },
      });
    });
    fireEvent.click(screen.getByRole("button", { name: "关闭通知" }));
    expect(screen.queryByTestId("toast")).toBeNull();
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("auto-dismisses non-action toasts after 5000 ms while keeping live regions mounted", () => {
    vi.useFakeTimers();
    render(<Toaster position="bottom-center" />);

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
    expect(screen.getByTestId("toaster")).toBeInTheDocument();
    expect(screen.getByTestId("toaster-live-polite")).toBeInTheDocument();
  });

  it("pauses auto-dismiss timer on hover and focus, and resumes on leave/blur", () => {
    vi.useFakeTimers();
    render(<Toaster position="bottom-center" />);

    act(() => {
      toast("已复制分享链接", { duration: 4000 });
    });

    const toastEl = screen.getByTestId("toast");

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    fireEvent.mouseEnter(toastEl);

    // While hovered, advancing far past original duration must not dismiss
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByTestId("toast")).toBeInTheDocument();

    // After mouseLeave, remaining ~2000 ms resumes
    fireEvent.mouseLeave(toastEl);
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(screen.getByTestId("toast")).toBeInTheDocument();

    // Focusing close button pauses again
    const closeBtn = screen.getByRole("button", { name: "关闭通知" });
    fireEvent.focus(closeBtn);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByTestId("toast")).toBeInTheDocument();

    fireEvent.blur(closeBtn);
    act(() => {
      vi.advanceTimersByTime(5);
    });
    expect(screen.queryByTestId("toast")).toBeNull();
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
