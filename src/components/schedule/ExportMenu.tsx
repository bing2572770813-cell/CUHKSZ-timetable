import { CalendarPlus, ChevronDown, Download, ImageDown, Printer } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Slot } from "@/lib/schedule/conflicts";
import { generateIcal, icalFilename } from "@/lib/schedule/export-ical";
import { exportTimetablePng, pngFilename } from "@/lib/schedule/export-png";
import type { Block, TermFilter } from "@/lib/schedule/types";

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportMenu({
  blocks,
  slots,
  conflictKeys,
  selectedTerm,
  termLabel,
  onBeforePrint,
}: {
  blocks: Block[];
  slots: Map<string, Slot>;
  conflictKeys: Set<string>;
  selectedTerm: TermFilter;
  termLabel?: string | undefined;
  /** Optional callback before printing; return true if view switched and print should wait a tick. */
  onBeforePrint?: () => boolean;
}) {
  const [exportingPng, setExportingPng] = useState(false);
  const isEmpty = blocks.length === 0;

  const handleExportIcal = () => {
    if (isEmpty) return;
    try {
      const content = generateIcal(blocks, { term: selectedTerm });
      if (!content) {
        toast.error("导出日历失败", { description: "当前视图下没有可导出的课程时段。" });
        return;
      }
      const filename = icalFilename(selectedTerm);
      const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
      triggerBlobDownload(blob, filename);
      toast.success("已导出日历文件 (.ics)", {
        description: `已下载 ${filename}，包含 ${blocks.length} 个课程时段`,
      });
    } catch (error) {
      toast.error("导出日历失败", {
        description: error instanceof Error ? error.message : "生成 .ics 文件时出现错误",
      });
    }
  };

  const handleExportPng = async () => {
    if (isEmpty || exportingPng) return;
    setExportingPng(true);
    try {
      const blob = await exportTimetablePng(blocks, slots, conflictKeys, {
        term: selectedTerm,
        ...(termLabel ? { termLabel } : {}),
      });
      const filename = pngFilename(selectedTerm);
      triggerBlobDownload(blob, filename);
      toast.success("已导出课表图片 (.png)", {
        description: `已保存高清课表 ${filename}`,
      });
    } catch (error) {
      toast.error("导出图片失败", {
        description: error instanceof Error ? error.message : "生成 PNG 图片时出现错误",
      });
    } finally {
      setExportingPng(false);
    }
  };

  const handlePrint = () => {
    if (isEmpty) return;
    const needsDelay = onBeforePrint?.() ?? false;
    if (needsDelay) {
      window.setTimeout(() => window.print(), 100);
    } else {
      window.print();
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          data-testid="export-menu-trigger"
        >
          <Download className="size-3.5" />
          导出课表
          <ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
          {isEmpty
            ? "暂无可导出的课程时段"
            : termLabel
              ? `导出当前${termLabel}课表`
              : "导出当前周课表"}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={isEmpty} onSelect={handleExportIcal}>
          <CalendarPlus className="size-4" />
          <span>导出日历 (.ics)</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={isEmpty || exportingPng}
          onSelect={() => void handleExportPng()}
        >
          <ImageDown className="size-4" />
          <span>{exportingPng ? "正在生成图片..." : "导出课表图片 (.png)"}</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={isEmpty} onSelect={handlePrint}>
          <Printer className="size-4" />
          <span>打印 / 导出 PDF</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
