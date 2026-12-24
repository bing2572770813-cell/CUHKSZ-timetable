import { Download } from "lucide-react";
import { lazy, memo, Suspense, useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import type { Slot } from "@/lib/schedule/conflicts";
import type { Block, CourseLookup, TermFilter } from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

const loadExportStudioDialog = () =>
  import("./ExportStudioDialog").then((m) => ({ default: m.ExportStudioDialog }));

const ExportStudioDialog = lazy(loadExportStudioDialog);

export interface ExportMenuProps {
  scheduleName: string;
  blocks: readonly Block[];
  slots: ReadonlyMap<string, Slot>;
  conflictKeys: ReadonlySet<string>;
  courses: CourseLookup;
  selectedTerm: TermFilter;
  credits: number;
  courseCount: number;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  triggerClassName?: string;
}

export const ExportMenu = memo(function ExportMenu({
  scheduleName,
  blocks,
  slots,
  conflictKeys,
  courses,
  selectedTerm,
  credits,
  courseCount,
  open: controlledOpen,
  onOpenChange,
  triggerClassName,
}: ExportMenuProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = onOpenChange ?? setUncontrolledOpen;

  const prefetchStudio = useCallback(() => {
    void loadExportStudioDialog();
  }, []);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid="export-menu-trigger"
        onMouseEnter={prefetchStudio}
        onFocus={prefetchStudio}
        onClick={() => setOpen(true)}
        className={cn("gap-1.5", triggerClassName)}
      >
        <Download className="size-3.5" aria-hidden="true" />
        导出课表
      </Button>
      {open && (
        <Suspense fallback={null}>
          <ExportStudioDialog
            open={open}
            onOpenChange={setOpen}
            scheduleName={scheduleName}
            blocks={blocks}
            slots={slots}
            conflictKeys={conflictKeys}
            courses={courses}
            selectedTerm={selectedTerm}
            credits={credits}
            courseCount={courseCount}
          />
        </Suspense>
      )}
    </>
  );
});
