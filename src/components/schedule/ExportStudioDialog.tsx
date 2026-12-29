import {
  AlertCircle,
  CalendarArrowDown,
  CheckCircle2,
  Download,
  FileJson,
  ImageDown,
  Monitor,
  Moon,
  RefreshCw,
  Smartphone,
  Sun,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from "react";
import { toast } from "@/components/ui/sonner";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { StatusMessage } from "@/components/ui/status-message";
import { useRovingTablist } from "@/components/ui/use-roving-tablist";
import type { Slot } from "@/lib/schedule/conflicts";
import {
  DEFAULT_ICS_WEEKS,
  MAX_ICS_WEEKS,
  MIN_ICS_WEEKS,
  downloadScheduleIcs,
  formatDateInputValue,
  getDefaultSemesterMonday,
  normalizeToMonday,
} from "@/lib/schedule/exportIcs";
import {
  WALLPAPER_PRESETS,
  downloadWallpaperPng,
  drawWallpaperCanvas,
  type WallpaperPresetId,
  type WallpaperTheme,
} from "@/lib/schedule/exportWallpaper";
import {
  buildPlannerBackup,
  downloadPlannerBackupJson,
  restorePlannerBackup,
  summarizePlannerBackup,
  validateAndParsePlannerBackup,
  type BackupSummary,
} from "@/lib/schedule/jsonBackup";
import type { Block, CourseLookup, TermFilter } from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

export type ExportStudioTab = "ics" | "wallpaper" | "backup";

export interface ExportStudioDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: ExportStudioTab;
  scheduleName: string;
  blocks: readonly Block[];
  slots: ReadonlyMap<string, Slot>;
  conflictKeys: ReadonlySet<string>;
  courses: CourseLookup;
  selectedTerm: TermFilter;
  credits: number;
  courseCount: number;
  onBackupRestored?: () => void;
}

const EXPORT_TABS: readonly ExportStudioTab[] = ["ics", "wallpaper", "backup"];

const WEEK_OPTIONS: readonly number[] = Array.from(
  { length: MAX_ICS_WEEKS - MIN_ICS_WEEKS + 1 },
  (_, index) => MIN_ICS_WEEKS + index,
);

function detectDocumentTheme(): WallpaperTheme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function formatTermLabel(term: TermFilter): string {
  if (term === "FALL") return "秋季学期";
  if (term === "SPRING") return "春季学期";
  return "全部学期";
}

export function ExportStudioDialog({
  open,
  onOpenChange,
  initialTab = "ics",
  scheduleName,
  blocks,
  slots,
  conflictKeys,
  courses,
  selectedTerm,
  credits,
  courseCount,
  onBackupRestored,
}: ExportStudioDialogProps) {
  const titleId = useId();
  const descId = useId();
  const dateInputId = useId();
  const backupFileInputId = useId();
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<ExportStudioTab>(initialTab);
  const { getTabProps, getPanelProps } = useRovingTablist({
    items: EXPORT_TABS,
    activeId: activeTab,
    onSelect: setActiveTab,
  });
  const [semesterDateInput, setSemesterDateInput] = useState<string>(() =>
    formatDateInputValue(getDefaultSemesterMonday(selectedTerm)),
  );
  const [weeks, setWeeks] = useState<number>(DEFAULT_ICS_WEEKS);
  const [preset, setPreset] = useState<WallpaperPresetId>("desktop");
  const [theme, setTheme] = useState<WallpaperTheme>(() => detectDocumentTheme());
  const [exportingPng, setExportingPng] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [backupError, setBackupError] = useState<string>("");
  const [restoredSummary, setRestoredSummary] = useState<BackupSummary | null>(null);
  const [backupRevision, setBackupRevision] = useState(0);

  const validBlocks = useMemo(
    () => blocks.filter((b) => b.end > b.start && b.day >= 1 && b.day <= 6),
    [blocks],
  );

  const backupPreviewSummary = useMemo(() => {
    if (!open) return null;
    void backupRevision;
    return summarizePlannerBackup(buildPlannerBackup(courses));
  }, [open, courses, backupRevision]);

  const normalizedMonday = useMemo(() => normalizeToMonday(semesterDateInput), [semesterDateInput]);
  const normalizedMondayLabel = useMemo(
    () => formatDateInputValue(normalizedMonday),
    [normalizedMonday],
  );

  const termLabel = formatTermLabel(selectedTerm);
  const termSuffix =
    selectedTerm === "FALL" ? " · 秋季" : selectedTerm === "SPRING" ? " · 春季" : "";
  const exportTitle = `${scheduleName}${termSuffix}`;
  const presetSpec = WALLPAPER_PRESETS[preset];

  // Sync tab, theme, and status feedback whenever dialog opens.
  useEffect(() => {
    if (!open) return;
    setStatusMessage("");
    setBackupError("");
    setRestoredSummary(null);
    setActiveTab(initialTab);
    setTheme(detectDocumentTheme());
  }, [open, initialTab]);

  useEffect(() => {
    setSemesterDateInput(formatDateInputValue(getDefaultSemesterMonday(selectedTerm)));
  }, [selectedTerm]);

  // Render live Canvas 2D wallpaper preview whenever wallpaper tab is active.
  useEffect(() => {
    if (!open || activeTab !== "wallpaper") return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const previewScale = preset === "phone" ? 2 : 1;
    canvas.width = Math.round(presetSpec.logicalWidth * previewScale);
    canvas.height = Math.round(presetSpec.logicalHeight * previewScale);
    ctx.setTransform(previewScale, 0, 0, previewScale, 0, 0);
    drawWallpaperCanvas(ctx, blocks, slots, conflictKeys, {
      preset,
      theme,
      title: exportTitle,
      semesterLabel: termLabel,
      credits,
      courseCount,
      courses,
    });
  }, [
    open,
    activeTab,
    preset,
    presetSpec.logicalWidth,
    presetSpec.logicalHeight,
    theme,
    blocks,
    slots,
    conflictKeys,
    exportTitle,
    termLabel,
    credits,
    courseCount,
    courses,
  ]);

  if (!open || typeof document === "undefined") return null;

  const handleDownloadIcs = () => {
    if (validBlocks.length === 0) return;
    const filename = downloadScheduleIcs(validBlocks, courses, {
      calendarName: exportTitle,
      term: selectedTerm,
      semesterStart: normalizedMonday,
      weeks,
    });
    const message = `已下载 ${filename}（${validBlocks.length} 条每周日程，共 ${weeks} 周）`;
    setStatusMessage(message);
    toast.success("已导出日历文件 (.ics)", {
      description: `第 1 周起自 ${normalizedMondayLabel}，共 ${weeks} 周 · Asia/Shanghai`,
    });
  };

  const handleDownloadWallpaper = async () => {
    setExportingPng(true);
    try {
      const ok = await downloadWallpaperPng(blocks, slots, conflictKeys, {
        preset,
        theme,
        title: exportTitle,
        semesterLabel: termLabel,
        credits,
        courseCount,
        courses,
      });
      if (ok) {
        const themeName = theme === "dark" ? "深色" : "浅色";
        const message = `已导出 ${presetSpec.label} ${themeName}高清壁纸 (${presetSpec.width}×${presetSpec.height})`;
        setStatusMessage(message);
        toast.success("已导出高清课表壁纸 (.png)", {
          description: `${presetSpec.label} · ${presetSpec.aspectLabel}`,
        });
      } else {
        setStatusMessage("导出失败：当前浏览器不支持 Canvas 图片导出");
        toast.error("导出壁纸失败", { description: "当前浏览器不支持 Canvas 图片导出。" });
      }
    } finally {
      setExportingPng(false);
    }
  };

  const handleDownloadJsonBackup = () => {
    setBackupError("");
    const { filename, summary } = downloadPlannerBackupJson(courses, { scheduleName });
    const progressLabel = summary.hasDegreeProgress
      ? `含 ${summary.completedCourseCount} 门已修记录`
      : "不含修读进度";
    const message = `已导出 ${filename}（${summary.planCount} 套方案，共 ${summary.totalCourses} 门课，${progressLabel}）`;
    setStatusMessage(message);
    toast.success("已导出完整 JSON 备份", {
      description: `${summary.planCount} 套课表方案 · ${progressLabel}`,
    });
  };

  const handleImportJsonFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset input value so re-selecting the same file after fixing it triggers onChange again.
    event.target.value = "";
    if (!file) return;

    setBackupError("");
    setRestoredSummary(null);

    let rawText = "";
    try {
      rawText =
        typeof file.text === "function"
          ? await file.text()
          : await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
              reader.onerror = () => reject(new Error("read failed"));
              reader.readAsText(file);
            });
    } catch {
      const msg = "读取备份文件失败，请确认文件可读后重试。";
      setBackupError(msg);
      toast.error("备份导入失败", { description: msg });
      return;
    }

    const validation = validateAndParsePlannerBackup(rawText, courses);
    if (!validation.ok) {
      setBackupError(validation.error);
      toast.error("备份导入失败", { description: validation.error });
      return;
    }

    const restoreResult = restorePlannerBackup(validation.backup);
    if (!restoreResult.ok) {
      const msg = restoreResult.error ?? "恢复备份失败，请重试。";
      setBackupError(msg);
      toast.error("备份导入失败", { description: msg });
      return;
    }

    const { summary } = validation;
    setRestoredSummary(summary);
    setBackupRevision((rev) => rev + 1);
    const droppedNote =
      summary.droppedUnknownCourses > 0
        ? `（已跳过 ${summary.droppedUnknownCourses} 门不在当前目录中的课程）`
        : "";
    const message = `已恢复 ${summary.planCount} 套课表方案${summary.hasDegreeProgress ? "与修读进度" : ""}${droppedNote}`;
    setStatusMessage(message);
    toast.success("已恢复完整 JSON 备份", {
      description: message,
    });
    onBackupRestored?.();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      ariaLabelledBy={titleId}
      ariaDescribedBy={descId}
      backdropTestId="export-studio-backdrop"
      dialogTestId="export-studio-dialog"
    >
      {/* Header */}
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-muted/35 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2
            id={titleId}
            className="font-display text-lg font-semibold tracking-tight text-foreground"
          >
            课表导出工作室
          </h2>
          <p id={descId} className="mt-0.5 truncate text-xs text-muted-foreground">
            {exportTitle} · 已选 {courseCount} 门 · {credits} 学分
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => onOpenChange(false)}
          aria-label="关闭导出工作室"
          className="size-8 shrink-0"
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>

      {/* Mode Tabs */}
      <div className="shrink-0 border-b border-border/80 bg-background/60 px-4 py-2.5 sm:px-5">
        <div
          role="tablist"
          aria-label="导出格式选择"
          className="grid grid-cols-1 gap-1.5 rounded-lg bg-muted p-1 sm:grid-cols-3"
        >
          <button
            type="button"
            {...getTabProps("ics")}
            onClick={() => setActiveTab("ics")}
            className={cn(
              "flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:text-sm",
              activeTab === "ics"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <CalendarArrowDown className="size-4 shrink-0" aria-hidden="true" />
            <span>日历导出 (.ics)</span>
          </button>
          <button
            type="button"
            {...getTabProps("wallpaper")}
            onClick={() => setActiveTab("wallpaper")}
            className={cn(
              "flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:text-sm",
              activeTab === "wallpaper"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <ImageDown className="size-4 shrink-0" aria-hidden="true" />
            <span>高清壁纸 (.png)</span>
          </button>
          <button
            type="button"
            {...getTabProps("backup")}
            onClick={() => setActiveTab("backup")}
            className={cn(
              "flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:text-sm",
              activeTab === "backup"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <FileJson className="size-4 shrink-0" aria-hidden="true" />
            <span>数据备份 (.json)</span>
          </button>
        </div>
      </div>

      {/* Scrollable Body: scrolls inside Dialog on short viewports (e.g. 320x256 at 400% zoom) without clipping */}
      <div className="shrink-0 overflow-x-hidden px-4 py-4 sm:px-5 [@media(min-height:540px)]:min-h-0 [@media(min-height:540px)]:flex-1 [@media(min-height:540px)]:overflow-y-auto">
        {activeTab === "ics" ? (
          <div {...getPanelProps("ics")} className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {/* Semester Start Monday */}
              <div className="grid gap-1.5">
                <label htmlFor={dateInputId} className="text-xs font-medium text-foreground">
                  第 1 周起始日期（自动对齐至周一）
                </label>
                <Input
                  id={dateInputId}
                  type="date"
                  value={semesterDateInput}
                  onChange={(event) => {
                    if (event.target.value) setSemesterDateInput(event.target.value);
                  }}
                  className="h-9 bg-background text-sm"
                />
                <p className="text-[11px] text-muted-foreground">
                  实际生效第 1 周周一：
                  <span className="font-medium tabular-nums text-foreground">
                    {normalizedMondayLabel}
                  </span>
                </p>
              </div>

              {/* Week Count (12-18) */}
              <div className="grid gap-1.5">
                <span className="text-xs font-medium text-foreground">
                  学期重复周数（默认 16 周）
                </span>
                <div role="group" aria-label="学期重复周数" className="grid grid-cols-7 gap-1">
                  {WEEK_OPTIONS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={weeks === option}
                      onClick={() => setWeeks(option)}
                      className={cn(
                        "h-9 cursor-pointer rounded-md border text-xs font-medium tabular-nums transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                        weeks === option
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-background text-foreground hover:bg-accent",
                      )}
                    >
                      {option}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  支持 12–18 周自定义，导出后自动按周重复
                </p>
              </div>
            </div>

            {/* RFC 5545 Summary Card */}
            <div className="grid gap-2 rounded-lg border border-border bg-muted/35 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-foreground">RFC 5545 标准日历预览</span>
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                  Asia/Shanghai · UTC+8
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] sm:grid-cols-3">
                <div>
                  <dt className="text-muted-foreground">每周课程事件</dt>
                  <dd className="font-semibold tabular-nums text-foreground">
                    {validBlocks.length} 节 / 周
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">重复规则</dt>
                  <dd className="font-semibold tabular-nums text-foreground">
                    共 {weeks} 周 ({validBlocks.length * weeks} 次)
                  </dd>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <dt className="text-muted-foreground">兼容日历客户端</dt>
                  <dd className="font-medium text-foreground">Apple / Google / Outlook</dd>
                </div>
              </dl>
              {validBlocks.length === 0 && (
                <p className="mt-1 rounded-md border border-border bg-card px-2.5 py-2 text-[11px] text-muted-foreground">
                  当前课表暂无有效上课时间，请先添加带时间段的课程再导出 `.ics` 文件。
                </p>
              )}
            </div>
          </div>
        ) : activeTab === "wallpaper" ? (
          <div {...getPanelProps("wallpaper")} className="grid gap-4">
            {/* Controls */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <span className="text-xs font-medium text-foreground">设备尺寸预设</span>
                <div role="group" aria-label="壁纸设备尺寸" className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={preset === "desktop"}
                    onClick={() => setPreset("desktop")}
                    className={cn(
                      "flex cursor-pointer flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      preset === "desktop"
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <Monitor className="size-3.5 shrink-0" aria-hidden="true" />
                      电脑 / iPad
                    </span>
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      16:9 · 2560×1440
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={preset === "phone"}
                    onClick={() => setPreset("phone")}
                    className={cn(
                      "flex cursor-pointer flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      preset === "phone"
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <Smartphone className="size-3.5 shrink-0" aria-hidden="true" />
                      手机锁屏
                    </span>
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      9:19.5 · 1170×2532
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid gap-1.5">
                <span className="text-xs font-medium text-foreground">典藏主题配色</span>
                <div role="group" aria-label="壁纸主题配色" className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={theme === "light"}
                    onClick={() => setTheme("light")}
                    className={cn(
                      "flex cursor-pointer flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      theme === "light"
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <Sun className="size-3.5 shrink-0" aria-hidden="true" />
                      浅色典藏
                    </span>
                    <span className="text-[11px] text-muted-foreground">温润纸感 · 清晰护眼</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={theme === "dark"}
                    onClick={() => setTheme("dark")}
                    className={cn(
                      "flex cursor-pointer flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      theme === "dark"
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <Moon className="size-3.5 shrink-0" aria-hidden="true" />
                      深色夜幕
                    </span>
                    <span className="text-[11px] text-muted-foreground">低眩光 · OLED 友好</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Live Preview Stage */}
            <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-muted/40 p-3 sm:p-4">
              <div
                className={cn(
                  "relative overflow-hidden rounded-lg border border-border/80 shadow-md",
                  preset === "desktop"
                    ? "aspect-video w-full max-w-[min(100%,calc(38dvh*16/9))]"
                    : "aspect-[1170/2532] w-full max-w-[min(190px,calc(40dvh*1170/2532))] rounded-2xl sm:max-w-[min(215px,calc(40dvh*1170/2532))]",
                )}
              >
                <canvas
                  ref={previewCanvasRef}
                  role="img"
                  data-testid="wallpaper-preview-canvas"
                  aria-label={`${presetSpec.label}${theme === "dark" ? "深色" : "浅色"}课表壁纸预览`}
                  className="block size-full"
                />
              </div>
              <p className="mt-2.5 text-center text-[11px] text-muted-foreground">
                {preset === "phone"
                  ? "顶部已为 iOS / Android 锁屏时钟与小组件自动预留安全区"
                  : "2x 高清渲染（2560×1440），适配桌面与 iPad 横屏展示"}
              </p>
            </div>
          </div>
        ) : (
          <div {...getPanelProps("backup")} className="grid gap-4">
            {/* Export Summary Card */}
            <div className="grid gap-2.5 rounded-lg border border-border bg-muted/35 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-foreground">完整 JSON 备份内容</span>
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                  Schema v1 · 本地离线
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                导出当前浏览器中保存的全部备选方案、自定义日程与修读进度，便于跨设备迁移或在清空缓存前留档。
              </p>
              {backupPreviewSummary && (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] sm:grid-cols-3">
                  <div>
                    <dt className="text-muted-foreground">已保存方案</dt>
                    <dd className="font-semibold tabular-nums text-foreground">
                      {backupPreviewSummary.planCount} 套方案
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">累计已选课程</dt>
                    <dd className="font-semibold tabular-nums text-foreground">
                      {backupPreviewSummary.totalCourses} 门课程
                    </dd>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <dt className="text-muted-foreground">修读进度记录</dt>
                    <dd className="font-semibold tabular-nums text-foreground">
                      {backupPreviewSummary.hasDegreeProgress
                        ? `已修 ${backupPreviewSummary.completedCourseCount} 门`
                        : "尚未设置"}
                    </dd>
                  </div>
                </dl>
              )}
            </div>

            {/* Import / Restore Card */}
            <div className="grid gap-2.5 rounded-lg border border-border bg-card p-3.5 text-xs">
              <div className="grid gap-1">
                <span className="font-semibold text-foreground">从 JSON 备份恢复</span>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  选择之前导出的 `.json`
                  备份文件。校验通过后将覆盖本地保存的课表方案与修读进度，建议先下载当前备份。
                </p>
              </div>
              <input
                ref={backupFileInputRef}
                id={backupFileInputId}
                type="file"
                accept=".json,application/json"
                data-testid="json-backup-file-input"
                aria-label="选择 JSON 备份文件"
                onChange={(event) => {
                  void handleImportJsonFile(event);
                }}
                className="sr-only"
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="import-json-backup-button"
                  onClick={() => backupFileInputRef.current?.click()}
                  className="gap-1.5"
                >
                  <Upload className="size-4" aria-hidden="true" />
                  选择 JSON 备份文件导入
                </Button>
              </div>

              {backupError && (
                <div
                  role="alert"
                  data-testid="json-backup-error"
                  className="flex items-start gap-2 rounded-md border border-destructive/60 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{backupError}</span>
                </div>
              )}

              {restoredSummary && (
                <div
                  data-testid="json-backup-restored"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-available-border bg-available-soft px-3 py-2 text-xs text-available-foreground"
                >
                  <span>
                    已写入 {restoredSummary.planCount} 套方案（{restoredSummary.totalCourses} 门课）
                    {restoredSummary.hasDegreeProgress
                      ? `及 ${restoredSummary.completedCourseCount} 门修读进度`
                      : ""}
                    。刷新页面即可立即载入恢复后的课表。
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (typeof window !== "undefined") {
                        window.location.reload();
                      }
                    }}
                    className="gap-1.5"
                  >
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                    刷新页面以应用
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Footer: text-only live status region + primary export CTA */}
      <div className="flex shrink-0 flex-col gap-2 border-t border-border bg-muted/25 px-4 py-2.5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <StatusMessage
          variant="status"
          data-testid="export-studio-status"
          className="min-w-0 flex-1"
        >
          {statusMessage ? (
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <CheckCircle2 className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span>{statusMessage}</span>
            </span>
          ) : (
            <span>纯本地生成，课表数据不会上传至任何服务器</span>
          )}
        </StatusMessage>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            完成
          </Button>
          {activeTab === "ics" ? (
            <Button
              type="button"
              size="sm"
              onClick={handleDownloadIcs}
              disabled={validBlocks.length === 0}
              data-testid="download-ics-button"
              className="gap-1.5"
            >
              <Download className="size-4" aria-hidden="true" />
              下载 .ics 日历文件
            </Button>
          ) : activeTab === "wallpaper" ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                void handleDownloadWallpaper();
              }}
              disabled={exportingPng}
              data-testid="download-wallpaper-button"
              className="h-auto min-h-8 max-w-full whitespace-normal py-1.5 text-left gap-1.5"
            >
              <Download className="size-4 shrink-0" aria-hidden="true" />
              <span>
                {exportingPng
                  ? "正在生成高清壁纸…"
                  : `下载高清 PNG 壁纸 (${presetSpec.width}×${presetSpec.height})`}
              </span>
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              onClick={handleDownloadJsonBackup}
              data-testid="download-json-backup-button"
              className="gap-1.5"
            >
              <Download className="size-4" aria-hidden="true" />
              下载 .json 备份文件
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
