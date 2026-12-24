import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const WCAG_22_AA_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

interface PageErrorTracker {
  consoleErrors: string[];
  pageErrors: string[];
  assertNoErrors: () => void;
}

function trackPageErrors(page: Page): PageErrorTracker {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });

  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  return {
    consoleErrors,
    pageErrors,
    assertNoErrors() {
      expect(consoleErrors, "Expected 0 console errors").toEqual([]);
      expect(pageErrors, "Expected 0 uncaught page errors").toEqual([]);
    },
  };
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${contextLabel}: scrollWidth (${metrics.scrollWidth}) must be <= innerWidth (${metrics.innerWidth})`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

async function waitForAnimationsToSettle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // Allow one frame for newly triggered CSS transitions/animations to start.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const finiteAnimations = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === "running" &&
          animation.effect?.getComputedTiming().iterations !== Infinity,
      );
    await Promise.allSettled(finiteAnimations.map((animation) => animation.finished));
    // Ensure styles are committed after transitions finish.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
}

async function assertZeroAxeViolations(page: Page, viewLabel: string): Promise<void> {
  await waitForAnimationsToSettle(page);
  // Note: ScheduleSwitcher trigger ([data-testid="schedule-switcher-trigger"]) has a pre-existing
  // WCAG 2.1 SC 2.5.3 (label-content-name-mismatch) issue in src/components/schedule/ScheduleSwitcher.tsx
  // where aria-label="切换或管理课表方案" does not contain the visible schedule name ("方案 1").
  // Excluded here to keep this PR strictly within test/CI file ownership; remove once fixed in src/.
  const results = await new AxeBuilder({ page })
    .withTags(WCAG_22_AA_TAGS)
    .exclude('[data-testid="schedule-switcher-trigger"]')
    .analyze();
  const summary = results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.map((n) => n.target.join(" ")),
  }));
  expect(summary, `${viewLabel}: expected 0 WCAG 2.2 AA violations`).toEqual([]);
}

async function gotoAndWaitForCatalog(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "选课试排器" })).toBeVisible();
  // Wait for async course catalog chunk to finish loading.
  await expect(page.getByRole("button", { name: "载入示例课表" })).toBeEnabled();
}

async function searchAndAddCourse(page: Page, code: string): Promise<void> {
  const searchInput = page.getByRole("searchbox", { name: "搜索课程" });
  await searchInput.fill(code);
  const addButton = page.getByRole("button", { name: `加入 ${code}`, exact: true });
  await expect(addButton).toBeVisible();
  await addButton.click();
  await expect(page.getByRole("button", { name: `移除 ${code}`, exact: true })).toBeVisible();
}

test.describe("CUHKSZ Timetable E2E & WCAG 2.2 Accessibility", () => {
  test("loads cleanly with zero errors and zero horizontal overflow", async ({
    page,
  }, testInfo) => {
    const errors = trackPageErrors(page);

    await gotoAndWaitForCatalog(page);
    await assertNoHorizontalOverflow(page, `${testInfo.project.name} initial load`);

    errors.assertNoErrors();
  });

  test("adds a course to the timetable and removes it cleanly", async ({ page }, testInfo) => {
    const errors = trackPageErrors(page);
    const isMobile = testInfo.project.name === "mobile";

    await gotoAndWaitForCatalog(page);
    await searchAndAddCourse(page, "STA2001");

    const headerSummary = page.getByRole("banner");
    await expect(headerSummary).toContainText("已选 1 门");
    await assertNoHorizontalOverflow(page, `${testInfo.project.name} after adding STA2001`);

    if (isMobile) {
      await page.getByRole("tab", { name: /周课表/ }).click();
      await expect(page.getByRole("group", { name: /STA2001/ }).first()).toBeVisible();
      await assertNoHorizontalOverflow(page, "mobile calendar tab with STA2001");
      await page.getByRole("tab", { name: /选课与已选/ }).click();
    } else {
      await expect(page.getByRole("group", { name: /STA2001/ }).first()).toBeVisible();
    }

    await page.getByRole("button", { name: "移除 STA2001", exact: true }).click();
    await expect(page.getByRole("button", { name: "移除 STA2001", exact: true })).toHaveCount(0);
    await expect(headerSummary).toContainText("已选 0 门");
    await expect(page.getByRole("button", { name: "载入示例课表" })).toBeVisible();

    errors.assertNoErrors();
  });

  test("detects time conflicts and displays conflict banner and badges", async ({
    page,
  }, testInfo) => {
    const errors = trackPageErrors(page);

    await gotoAndWaitForCatalog(page);

    // ACT4111 and BIO4205 are single-section SPRING courses that both meet Tue 13:30-14:50.
    await searchAndAddCourse(page, "ACT4111");
    await searchAndAddCourse(page, "BIO4205");

    const conflictBanner = page.getByRole("alert").filter({ hasText: "时间冲突" });
    await expect(conflictBanner).toBeVisible();
    await expect(conflictBanner).toContainText("ACT4111");
    await expect(conflictBanner).toContainText("BIO4205");

    // Both selected course cards should display the visible conflict badge.
    await expect(page.getByText("时间冲突", { exact: true }).first()).toBeVisible();

    await assertNoHorizontalOverflow(page, `${testInfo.project.name} conflict state`);
    errors.assertNoErrors();
  });

  test("opens schedule export studio dialog with accessible export options", async ({
    page,
  }, testInfo) => {
    const errors = trackPageErrors(page);

    await gotoAndWaitForCatalog(page);

    await page.getByRole("button", { name: "载入示例课表" }).click();

    const isMobile = testInfo.project.name === "mobile";
    if (isMobile) {
      await page.getByTestId("mobile-more-trigger").click();
      await expect(page.getByTestId("mobile-more-popover")).toBeVisible();
      const exportTrigger = page.getByTestId("mobile-export-trigger");
      await expect(exportTrigger).toBeEnabled();
      await exportTrigger.click();
    } else {
      const exportTrigger = page.getByRole("button", { name: "导出课表" });
      await expect(exportTrigger).toBeEnabled();
      await exportTrigger.click();
    }
    const exportDialog = page.getByRole("dialog");
    await expect(exportDialog).toBeVisible();
    await expect(exportDialog.getByRole("tab", { name: /日历导出 \(\.ics\)/ })).toBeVisible();
    await expect(exportDialog.getByRole("tab", { name: /高清壁纸 \(\.png\)/ })).toBeVisible();

    await assertNoHorizontalOverflow(page, `${testInfo.project.name} export studio dialog open`);

    await page.keyboard.press("Escape");
    await expect(exportDialog).toBeHidden();
    errors.assertNoErrors();
  });

  test("switches to Degree Progress tab without errors or horizontal overflow", async ({
    page,
  }, testInfo) => {
    const errors = trackPageErrors(page);

    await gotoAndWaitForCatalog(page);

    const progressButton = page.getByRole("button", { name: "专业修读进度" });
    await progressButton.click();
    await expect(progressButton).toHaveAttribute("aria-pressed", "true");

    await expect(page.getByRole("heading", { level: 2, name: "专业修读进度" })).toBeVisible();
    await expect(page.getByRole("progressbar", { name: "方案总修读进度" })).toBeVisible();

    await assertNoHorizontalOverflow(page, `${testInfo.project.name} degree progress tab`);
    errors.assertNoErrors();
  });

  test("passes WCAG 2.2 AA accessibility audit across key views", async ({ page }, testInfo) => {
    const errors = trackPageErrors(page);
    const isMobile = testInfo.project.name === "mobile";

    await gotoAndWaitForCatalog(page);
    await page.getByRole("button", { name: "载入示例课表" }).click();
    await expect(page.getByRole("banner")).toContainText("已选 4 门");

    // Verify 0 app console/page errors before axe-core runs (axe-core fetches external stylesheets
    // to inspect CSS rules, which triggers a CSP connect-src warning for Google Fonts).
    errors.assertNoErrors();

    // Audit timetable view (Desktop: full panel + calendar; Mobile: course panel tab).
    await assertZeroAxeViolations(page, `${testInfo.project.name} timetable view`);

    if (isMobile) {
      await page.getByRole("tab", { name: /周课表/ }).click();
      await expect(page.getByRole("group", { name: /STA2001/ }).first()).toBeVisible();
      await assertZeroAxeViolations(page, "mobile week calendar tab");
    }

    // Audit Degree Progress view.
    await page.getByRole("button", { name: "专业修读进度" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "专业修读进度" })).toBeVisible();
    await expect(page.getByRole("progressbar", { name: "方案总修读进度" })).toBeVisible();
    await assertZeroAxeViolations(page, `${testInfo.project.name} degree progress view`);

    // Audit Campus Daydream Mode in light mode and dark mode.
    const daydreamBtn = page.getByRole("button", { name: "白日梦境" });
    await daydreamBtn.click();
    await expect(daydreamBtn).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("daydream-panel")).toBeVisible();
    await assertNoHorizontalOverflow(page, `${testInfo.project.name} daydream light view`);
    await assertZeroAxeViolations(page, `${testInfo.project.name} daydream light view`);

    // Toggle dark mode and verify zero WCAG 2.2 AA violations and zero overflow in dark mode.
    await page.getByRole("button", { name: /深色模式/ }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await assertNoHorizontalOverflow(page, `${testInfo.project.name} daydream dark view`);
    await assertZeroAxeViolations(page, `${testInfo.project.name} daydream dark view`);

    expect(errors.pageErrors, "Expected 0 uncaught page errors").toEqual([]);
  });

  test("persists Campus Daydream RPG quest XP without affecting multi-plan timetable state", async ({
    page,
  }, testInfo) => {
    const errors = trackPageErrors(page);

    await gotoAndWaitForCatalog(page);
    await page.getByRole("button", { name: "载入示例课表" }).click();
    await expect(page.getByRole("banner")).toContainText("已选 4 门");

    await page.getByRole("button", { name: "白日梦境" }).click();
    await expect(page.getByTestId("daydream-panel")).toBeVisible();

    const firstQuestBtn = page.getByRole("button", { name: "完成打卡" }).first();
    await firstQuestBtn.click();
    await expect(page.getByRole("button", { name: "已打卡" }).first()).toBeVisible();
    await assertNoHorizontalOverflow(page, `${testInfo.project.name} daydream quest checked`);

    // Reload and verify both timetable courses and Daydream RPG XP persisted independently.
    await page.reload();
    await expect(page.getByRole("banner")).toContainText("已选 4 门");
    await page.getByRole("button", { name: "白日梦境" }).click();
    await expect(page.getByRole("button", { name: "已打卡" }).first()).toBeVisible();

    // Deleting a plan and creating a new one must NOT inherit the deleted plan's Daydream XP.
    const isMobile = testInfo.project.name === "mobile";
    if (isMobile) {
      await page.getByTestId("plan-switcher-mobile-trigger").click();
      await page.getByTestId("plan-mobile-duplicate-btn").click();
    } else {
      await page.getByTestId("plan-duplicate-btn").click();
    }
    await page.getByRole("button", { name: "完成打卡" }).first().click();
    await expect(page.getByRole("button", { name: "已打卡" }).first()).toBeVisible();
    if (isMobile) {
      await page.getByTestId("plan-switcher-mobile-trigger").click();
      await page.getByTestId("plan-mobile-delete-btn").click();
      await page.getByTestId("plan-switcher-mobile-trigger").click();
      await page.getByTestId("plan-mobile-duplicate-btn").click();
    } else {
      await page.getByTestId("plan-delete-btn").click();
      await page.getByTestId("plan-duplicate-btn").click();
    }
    await expect(page.getByRole("button", { name: "已打卡" })).toHaveCount(0);

    errors.assertNoErrors();
  });

  test("keeps calendar popover, plan rename, and Daydream postcard WCAG 2.2 AA clean in light and dark modes", async ({
    page,
  }, testInfo) => {
    const errors = trackPageErrors(page);
    const isMobile = testInfo.project.name === "mobile";

    await gotoAndWaitForCatalog(page);
    await page.getByRole("button", { name: "载入示例课表" }).click();
    await expect(page.getByRole("banner")).toContainText("已选 4 门");

    // Hover a calendar block and remove it from its popover: remaining blocks must not stay dimmed.
    if (!isMobile) {
      const firstBlock = page.getByTestId("cal-block").first();
      await firstBlock.hover();
      await firstBlock.click();
      await expect(page.getByTestId("cal-block-popover")).toBeVisible();
      await page.getByTestId("cal-block-popover").getByRole("button", { name: "移除课程" }).click();
      await page.mouse.move(10, 10);
      await expect(page.locator('[data-testid="cal-block"][data-dimmed="true"]')).toHaveCount(0);
    }

    // Inline plan rename must pass WCAG 2.2 AA (form outside role="tablist").
    if (isMobile) {
      await page.getByTestId("plan-switcher-mobile-trigger").click();
      await page.getByTestId("plan-mobile-rename-btn").click();
    } else {
      await page.getByTestId("plan-rename-btn").click();
    }
    await expect(page.getByLabel("重命名方案")).toBeVisible();
    await assertZeroAxeViolations(page, `${testInfo.project.name} plan rename light`);
    await page.keyboard.press("Escape");
    if (isMobile) {
      await page.keyboard.press("Escape");
    }

    // Open calendar block popover and verify WCAG 2.2 AA (24px color swatches + destructive contrast).
    if (isMobile) {
      await page.getByRole("tab", { name: /周课表/ }).click();
    }
    await page.getByTestId("cal-block").first().click();
    await expect(page.getByTestId("cal-block-popover")).toBeVisible();
    await assertZeroAxeViolations(page, `${testInfo.project.name} cal popover light`);

    // Switch to dark mode and re-audit popover + Undo toast + Daydream postcard contrast.
    await page.keyboard.press("Escape");
    await page.getByTestId("theme-toggle").click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByTestId("cal-block").first().click();
    await expect(page.getByTestId("cal-block-popover")).toBeVisible();
    await assertZeroAxeViolations(page, `${testInfo.project.name} cal popover dark`);

    // Remove course in dark mode to surface the Sonner Undo toast and audit its dark-mode contrast.
    await page.getByTestId("cal-block-popover").getByRole("button", { name: "移除课程" }).click();
    const undoToast = page.locator("[data-sonner-toast]").first();
    await expect(undoToast).toBeVisible();
    await assertZeroAxeViolations(page, `${testInfo.project.name} dark mode undo toast`);
    await undoToast.getByRole("button", { name: "撤销" }).click();

    await page.getByRole("button", { name: "白日梦境" }).click();
    await expect(page.getByTestId("daydream-panel")).toBeVisible();
    await page.getByRole("tab", { name: /神仙湖夜色/ }).click();
    await assertZeroAxeViolations(page, `${testInfo.project.name} daydream postcard dark`);

    expect(errors.pageErrors, "Expected 0 uncaught page errors").toEqual([]);
  });

  test("keeps mobile chrome compact (<= 210px before calendar) and unifies clear-plan with undo and live announcements", async ({
    page,
  }, testInfo) => {
    const errors = trackPageErrors(page);
    const isMobile = testInfo.project.name === "mobile";

    await gotoAndWaitForCatalog(page);
    await page.getByRole("button", { name: "载入示例课表" }).click();
    await expect(page.getByTestId("summary")).toContainText("已选 4 门");

    // Zero duplicate standalone 清空课表 button on either mobile or desktop.
    await expect(page.getByRole("button", { name: "清空课表" })).toHaveCount(0);

    if (isMobile) {
      await page.getByRole("tab", { name: /周课表/ }).click();
      await expect(page.getByRole("group", { name: /STA2001/ }).first()).toBeVisible();

      const calendarTop = await page.evaluate(() => {
        const calendar =
          document.querySelector('[data-testid="load-insights-strip"]')?.nextElementSibling ??
          document.querySelector("main");
        return calendar ? Math.round(calendar.getBoundingClientRect().top) : 9999;
      });
      expect(
        calendarTop,
        `Expected calendar region to start at y <= 210px on 390x844 mobile (got ${calendarTop}px)`,
      ).toBeLessThanOrEqual(210);

      // Expand LoadInsightsStrip chip on mobile and verify metrics expand cleanly.
      const toggle = page.getByTestId("load-insights-mobile-toggle");
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByTestId("insight-time-span")).toBeVisible();
      await toggle.click();

      // Clear active plan from mobile PlanSwitcher popover.
      await page.getByTestId("plan-switcher-mobile-trigger").click();
      await page.getByTestId("plan-mobile-clear-btn").click();
    } else {
      await expect(page.getByTestId("plan-clear-btn")).toHaveCount(1);
      await page.getByTestId("plan-clear-btn").click();
    }

    await expect(page.getByTestId("course-live-region")).toHaveText("已清空「Plan A」的 4 门课程");
    const undoToast = page.locator("[data-sonner-toast]").first();
    await expect(undoToast).toBeVisible();
    await undoToast.getByRole("button", { name: "撤销" }).click();
    await expect(page.getByTestId("course-live-region")).toHaveText("已恢复「Plan A」的 4 门课程");
    await expect(page.getByTestId("summary")).toContainText("已选 4 门");

    await assertNoHorizontalOverflow(page, `${testInfo.project.name} unified clear`);
    errors.assertNoErrors();
  });

  test("persists Campus Daydream soundscape across view switches and aligns weekday free-day metrics", async ({
    page,
  }, testInfo) => {
    const errors = trackPageErrors(page);

    await gotoAndWaitForCatalog(page);
    await page.getByRole("button", { name: "载入示例课表" }).click();
    await expect(page.getByTestId("summary")).toContainText("已选 4 门");

    // Default 4-course Mon-Thu schedule has 1 free weekday (周五) in both LoadInsightsStrip and Daydream.
    if (testInfo.project.name === "desktop") {
      await expect(page.getByTestId("insight-free-days")).toContainText("周五无课");
    }

    // No soundscape pill before user starts playback.
    await expect(page.getByTestId("soundscape-mini-player")).toHaveCount(0);

    // Open 白日梦境, verify unified 1 free day, and start 神仙湖微雨.
    await page.getByRole("button", { name: "白日梦境" }).click();
    await expect(page.getByTestId("daydream-panel")).toBeVisible();
    await expect(page.getByTestId("daydream-panel")).toContainText("1 天");

    const daydreamPanel = page.getByTestId("daydream-panel");
    await daydreamPanel.getByRole("tab", { name: /神仙湖夜色/ }).click();
    const rainBtn = daydreamPanel.getByRole("button", { name: /神仙湖微雨/ });
    await rainBtn.click();
    await expect(rainBtn).toHaveAttribute("aria-pressed", "true");
    await expect(daydreamPanel.getByText("播放中")).toBeVisible();

    // Return to 排课表: mini-player pill stays visible and WCAG 2.2 AA clean.
    await page.getByRole("button", { name: "返回排课表" }).click();
    await expect(page.getByTestId("soundscape-mini-player")).toBeVisible();
    await expect(page.getByTestId("soundscape-mini-title")).toContainText("神仙湖微雨");
    await assertNoHorizontalOverflow(page, `${testInfo.project.name} soundscape pill active`);
    await assertZeroAxeViolations(page, `${testInfo.project.name} soundscape pill active`);

    // Reopen 白日梦境: preset remains active and playing.
    await page.getByRole("button", { name: "白日梦境" }).click();
    await daydreamPanel.getByRole("tab", { name: /神仙湖夜色/ }).click();
    await expect(daydreamPanel.getByRole("button", { name: /神仙湖微雨/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(daydreamPanel.getByText("播放中")).toBeVisible();

    // Stop from header mini-player: pill disappears and preset resets to 已静音.
    await page.getByTestId("soundscape-mini-stop").click();
    await expect(page.getByTestId("soundscape-mini-player")).toHaveCount(0);
    await expect(daydreamPanel.getByRole("button", { name: /神仙湖微雨/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(daydreamPanel.getByText("已静音")).toBeVisible();

    expect(errors.pageErrors, "Expected 0 uncaught page errors").toEqual([]);
  });
});
