import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useAnnounce } from "@/components/a11y/live-announcer-context";
import { LiveAnnouncerProvider } from "@/components/a11y/LiveAnnouncerProvider";
import { SkipLink } from "@/components/a11y/SkipLink";
import { DegreeProgressPanel } from "@/components/DegreeProgressPanel";
import { ControlPanel } from "@/components/schedule/ControlPanel";
import { ShareButton } from "@/components/schedule/ShareButton";
import { renderErrorPage } from "@/lib/error-page";
import { COURSES } from "@/lib/schedule/courses";
import { EMPTY_STATE } from "@/lib/schedule/state";

const noop = () => undefined;

function AnnouncerHarness() {
  const announce = useAnnounce();
  return (
    <div>
      <button type="button" onClick={() => announce("已加入 CSC3050")}>
        immediate
      </button>
      <button type="button" onClick={() => announce("找到 1 门", { debounceMs: 300 })}>
        debounced-1
      </button>
      <button type="button" onClick={() => announce("找到 2 门", { debounceMs: 300 })}>
        debounced-2
      </button>
    </div>
  );
}

describe("SkipLink", () => {
  it("targets #main-content and moves focus to main on activation", () => {
    render(
      <div>
        <SkipLink />
        <header>
          <button type="button">Header Button</button>
        </header>
        <main id="main-content" tabIndex={-1}>
          Main Area
        </main>
      </div>,
    );

    const link = screen.getByRole("link", { name: "跳到主内容" });
    expect(link.getAttribute("href")).toBe("#main-content");
    expect(link.className).toContain("sr-only");
    expect(link.className).toContain("focus:not-sr-only");

    fireEvent.click(link);
    expect(document.activeElement).toBe(document.getElementById("main-content"));
  });
});

describe("LiveAnnouncerProvider and useAnnounce", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders a single polite atomic status region", () => {
    render(
      <LiveAnnouncerProvider>
        <AnnouncerHarness />
      </LiveAnnouncerProvider>,
    );

    const region = screen.getByRole("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.getAttribute("aria-atomic")).toBe("true");
    expect(region.textContent).toBe("");
  });

  it("re-announces identical consecutive messages on the next animation frame", () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });

    render(
      <LiveAnnouncerProvider>
        <AnnouncerHarness />
      </LiveAnnouncerProvider>,
    );

    const region = screen.getByTestId("live-announcer");
    fireEvent.click(screen.getByRole("button", { name: "immediate" }));
    expect(region.textContent).toBe("已加入 CSC3050");

    fireEvent.click(screen.getByRole("button", { name: "immediate" }));
    expect(region.textContent).toBe("");
    expect(rafCallbacks).toHaveLength(1);

    act(() => {
      rafCallbacks[0]?.(16);
    });
    expect(region.textContent).toBe("已加入 CSC3050");
  });

  it("debounces rapid announcements so only the final settled message is spoken", () => {
    vi.useFakeTimers();

    render(
      <LiveAnnouncerProvider>
        <AnnouncerHarness />
      </LiveAnnouncerProvider>,
    );

    const region = screen.getByTestId("live-announcer");
    fireEvent.click(screen.getByRole("button", { name: "debounced-1" }));
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(region.textContent).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "debounced-2" }));
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(region.textContent).toBe("");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(region.textContent).toBe("找到 2 门");
  });

  it("safely no-ops when useAnnounce is called outside LiveAnnouncerProvider", () => {
    render(<AnnouncerHarness />);
    expect(() => {
      fireEvent.click(screen.getByRole("button", { name: "immediate" }));
    }).not.toThrow();
  });
});

describe("ShareButton accessibility", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("omits aria-live on the button, keeps its accessible name stable, and announces copy success", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });

    render(
      <LiveAnnouncerProvider>
        <ShareButton search={{ s: "CSC3050" }} />
      </LiveAnnouncerProvider>,
    );

    const button = screen.getByRole("button", { name: "复制当前课表链接" });
    expect(button.getAttribute("aria-live")).toBeNull();

    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByTestId("live-announcer").textContent).toBe("已复制当前课表链接");
    });
    expect(button.getAttribute("aria-label")).toBe("复制当前课表链接");
  });

  it("announces copy failure when clipboard and execCommand fail", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    document.execCommand = vi.fn().mockReturnValue(false);

    render(
      <LiveAnnouncerProvider>
        <ShareButton search={{}} />
      </LiveAnnouncerProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "复制当前课表链接" }));

    await waitFor(() => {
      expect(screen.getByTestId("live-announcer").textContent).toBe(
        "复制失败，请手动复制地址栏链接",
      );
    });
  });
});

describe("ControlPanel live announcements", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("announces matching course counts and empty filter state after debounce without moving focus", () => {
    vi.useFakeTimers();

    render(
      <LiveAnnouncerProvider>
        <ControlPanel
          courses={COURSES}
          allCourses={COURSES}
          selectedTerm="ALL"
          onSelectTerm={noop}
          selectedLevel="ALL"
          onSelectLevel={noop}
          state={EMPTY_STATE}
          conflictCodes={new Set()}
          exclusionCodes={new Set()}
          onAdd={noop}
          onRemove={noop}
          onPick={noop}
          onColors={noop}
          onMeetings={noop}
          onResetMeetings={noop}
          onLoadExample={noop}
        />
      </LiveAnnouncerProvider>,
    );

    const announcer = screen.getByTestId("live-announcer");
    expect(announcer.textContent).toBe("");

    const searchInput = screen.getByLabelText("搜索课程");
    searchInput.focus();
    fireEvent.change(searchInput, { target: { value: "CSC3050" } });

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(announcer.textContent).toContain("找到");
    expect(announcer.textContent).toContain("门符合条件的课程");
    expect(document.activeElement).toBe(searchInput);

    fireEvent.change(searchInput, { target: { value: "ZZZZ9999" } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(announcer.textContent).toBe("没有符合当前筛选条件的课程");
    expect(document.activeElement).toBe(searchInput);
  });
});

describe("DegreeProgressPanel heading hierarchy and live announcements", () => {
  afterEach(() => {
    localStorage.clear();
  });

  it("renders h2 for summary title before h3 module headings and announces credit updates", () => {
    localStorage.clear();

    render(
      <LiveAnnouncerProvider>
        <DegreeProgressPanel plannedCourseCodes={[]} />
      </LiveAnnouncerProvider>,
    );

    const summaryHeading = screen.getByRole("heading", { level: 2, name: /方案修讀進度/ });
    expect(summaryHeading.tagName).toBe("H2");
    const moduleHeadings = screen.getAllByRole("heading", { level: 3 });
    expect(moduleHeadings.length).toBeGreaterThan(0);

    const announcer = screen.getByTestId("live-announcer");
    expect(announcer.textContent).toBe("");

    const presetButton = screen.getByRole("button", { name: "一鍵載入示例檔案" });
    presetButton.focus();
    fireEvent.click(presetButton);
    expect(announcer.textContent).toContain("已載入示例檔案");
    expect(announcer.textContent).toContain("學分");
    expect(announcer.textContent).toContain("還差");
    expect(document.activeElement).toBe(presetButton);

    const clearButton = screen.getByRole("button", { name: "清空已修記錄" });
    clearButton.focus();
    fireEvent.click(clearButton);
    expect(announcer.textContent).toContain("已清空已修記錄");
    expect(announcer.textContent).toContain("當前已修 0");
    expect(document.activeElement).toBe(clearButton);

    const courseButtons = screen
      .getAllByRole("button")
      .filter((btn) => btn.textContent?.includes("未修"));
    expect(courseButtons.length).toBeGreaterThan(0);
    const firstCourseBtn = courseButtons[0]!;
    firstCourseBtn.focus();
    fireEvent.click(firstCourseBtn);
    expect(announcer.textContent).toContain("已標記");
    expect(announcer.textContent).toContain("已修");
    expect(announcer.textContent).toContain("還差");
    expect(document.activeElement).toBe(firstCourseBtn);
  });
});

describe("renderErrorPage semantic landmark", () => {
  it("renders standalone HTML with lang='en' and a single main landmark", () => {
    const html = renderErrorPage();
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.documentElement.getAttribute("lang")).toBe("en");
    const mains = doc.querySelectorAll("main");
    expect(mains).toHaveLength(1);
    expect(mains[0]?.classList.contains("card")).toBe(true);
    expect(mains[0]?.querySelector("h1")?.textContent).toBe("This page didn't load");
  });
});
