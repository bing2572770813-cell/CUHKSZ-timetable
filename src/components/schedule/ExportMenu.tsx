import { CalendarArrowDown, Download, ImageDown } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
}: ExportMenuProps) {
  const [exporting, setExporting] = useState(false);
  const disabled = blocks.length === 0 || exporting;

  const termSuffix =
    selectedTerm === "FALL" ? " · 秋季" : selectedTerm === "SPRING" ? " · 春季" : "";

  const handleExportIcs = () => {
    downloadIcs(blocks, courses, {
      calendarName: `${scheduleName}${termSuffix}`,
      term: selectedTerm,
    });
    toast.success("已导出 iCalendar (.ics)", {
      description: "可直接导入 Apple 日历、Google Calendar 或 Outlook。",
    });
  };

  const handleExportPng = async () => {
    setExporting(true);
    try {
      const ok = await downloadTimetablePng(blocks, slots, conflictKeys, {
        title: `${scheduleName}${termSuffix}`,
        subtitle: `已选 ${courseCount} 门 · ${credits} 学分`,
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

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          data-testid="export-menu-trigger"
          className="gap-1.5"
        >
          <Download className="size-3.5" />
          导出课表
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={handleExportIcs} className="cursor-pointer gap-2">
          <CalendarArrowDown className="size-4 text-muted-foreground" />
          <div className="grid">
            <span className="text-xs font-medium">导出日历 (.ics)</span>
            <span className="text-[11px] text-muted-foreground">每周重复日程，支持导入日历</span>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            void handleExportPng();
          }}
          className="cursor-pointer gap-2"
        >
          <ImageDown className="size-4 text-muted-foreground" />
          <div className="grid">
            <span className="text-xs font-medium">导出图片 (.png)</span>
            <span className="text-[11px] text-muted-foreground">高清周课表图片，便于保存分享</span>
          </div>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
