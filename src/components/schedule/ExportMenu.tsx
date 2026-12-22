import { Download } from "lucide-react";
import { lazy, Suspense, useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import type { Slot } from "@/lib/schedule/conflicts";
import type { Block, Course, TermFilter } from "@/lib/schedule/types";

const loadExportStudioDialog = () =>
  import("./ExportStudioDialog").then((m) => ({ default: m.ExportStudioDialog }));

const ExportStudioDialog = lazy(loadExportStudioDialog);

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
  const [open, setOpen] = useState(false);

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
        className="gap-1.5"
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
}
