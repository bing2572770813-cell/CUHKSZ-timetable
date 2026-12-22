import { CalendarArrowDown, Download, ImageDown, Printer } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Slot } from "@/lib/schedule/conflicts";
import { downloadIcs, downloadTimetablePng } from "@/lib/schedule/export";
import type { Block, Course, TermFilter } from "@/lib/schedule/types";

export interface ExportMenuProps {
  scheduleName: string;
  blocks: readonly Block[];
  slots: ReadonlyMap<string, Slot>;
  conflictKeys: ReadonlySet<string>;
  courses: readonly Course[];
  selectedTerm: TermFilter;
  credits: number;
  courseCount: number;
  /** Optional callback before printing; return true if view switched and print should wait a tick. */
  onBeforePrint?: () => boolean;
}

export function ExportMenu({
  scheduleName,
  blocks,
  slots,
  conflictKeys,
  courses,
  selectedTerm,
  credits,
  courseCount,
  onBeforePrint,
}: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const disabled = blocks.length === 0 || exporting;

  const termSuffix =
    selectedTerm === "FALL" ? " · 秋季" : selectedTerm === "SPRING" ? " · 春季" : "";

  const handleExportIcs = () => {
    setOpen(false);
    downloadIcs(blocks, courses, {
      calendarName: `${scheduleName}${termSuffix}`,
      term: selectedTerm,
    });
    toast.success("已导出 iCalendar (.ics)", {
      description: "可直接导入 Apple 日历、Google Calendar 或 Outlook。",
    });
  };

  const handleExportPng = async () => {
    setOpen(false);
    setExporting(true);
    try {
      const ok = await downloadTimetablePng(blocks, slots, conflictKeys, {
        title: `${scheduleName}${termSuffix}`,
        subtitle: `已选 ${courseCount} 门 · ${credits} 学分`,
        courses,
      });
      if (ok) {
        toast.success("已导出课表图片 (.png)");
      } else {
        toast.error("导出图片失败", { description: "当前浏览器不支持 Canvas 图片导出。" });
      }
    } finally {
      setExporting(false);
    }
  };

  const handlePrint = () => {
    setOpen(false);
    if (blocks.length === 0) return;
    const needsDelay = onBeforePrint?.() ?? false;
    if (needsDelay) {
      window.setTimeout(() => window.print(), 100);
    } else {
      window.print();
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          data-testid="export-menu-trigger"
          className="gap-1.5"
        >
          <Download className="size-3.5" aria-hidden="true" />
          导出课表
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-1" role="menu" aria-label="导出课表选项">
        <button
          type="button"
          role="menuitem"
          onClick={handleExportIcs}
          className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <CalendarArrowDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="grid">
            <span className="text-xs font-medium">导出日历 (.ics)</span>
            <span className="text-[11px] text-muted-foreground">14 周重复日程 · Asia/Shanghai</span>
          </div>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            void handleExportPng();
          }}
          className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ImageDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="grid">
            <span className="text-xs font-medium">导出图片 (.png)</span>
            <span className="text-[11px] text-muted-foreground">
              2x 高清周课表图片，含课名与教室
            </span>
          </div>
        </button>
        <div role="separator" className="my-1 h-px bg-border" />
        <button
          type="button"
          role="menuitem"
          onClick={handlePrint}
          className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Printer className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="grid">
            <span className="text-xs font-medium">打印 / 导出 PDF</span>
            <span className="text-[11px] text-muted-foreground">横向排版，自动隐藏侧边栏</span>
          </div>
        </button>
      </PopoverContent>
    </Popover>
  );
}
