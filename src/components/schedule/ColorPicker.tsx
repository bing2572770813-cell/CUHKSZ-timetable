import { PRESETS } from "@/lib/schedule/palette";
import type { Selection } from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

export function ColorPicker({
  code,
  bg,
  fg,
  onChange,
}: {
  code: string;
  bg: string;
  fg: string;
  onChange: (colors: Partial<Pick<Selection, "bg" | "fg">>) => void;
}) {
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${code} 预设配色`}>
        {PRESETS.map((preset) => {
          const active = preset.bg === bg.toLowerCase() && preset.fg === fg.toLowerCase();
          return (
            <button
              key={preset.name}
              type="button"
              title={preset.name}
              aria-label={`${code} 配色 ${preset.name}`}
              aria-pressed={active}
              onClick={() => onChange({ bg: preset.bg, fg: preset.fg })}
              className={cn(
                "grid size-7 cursor-pointer place-items-center rounded-md border text-[11px] font-semibold transition-transform hover:scale-110 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                active ? "border-foreground ring-2 ring-ring" : "border-foreground/25",
              )}
              style={{ backgroundColor: preset.bg, color: preset.fg }}
            >
              Aa
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <label className="flex items-center gap-1.5">
          背景色
          <input
            type="color"
            aria-label={`${code} 背景色`}
            value={bg}
            onChange={(e) => onChange({ bg: e.target.value })}
            className="h-7 w-10 cursor-pointer rounded border border-input bg-background p-0.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          />
        </label>
        <label className="flex items-center gap-1.5">
          文字色
          <input
            type="color"
            aria-label={`${code} 文字色`}
            value={fg}
            onChange={(e) => onChange({ fg: e.target.value })}
            className="h-7 w-10 cursor-pointer rounded border border-input bg-background p-0.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          />
        </label>
      </div>
    </div>
  );
}
