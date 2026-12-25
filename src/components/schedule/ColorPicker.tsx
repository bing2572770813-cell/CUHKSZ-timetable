import { Check } from "lucide-react";
import { type KeyboardEvent, useRef } from "react";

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
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const normalizedBg = bg.toLowerCase();
  const normalizedFg = fg.toLowerCase();
  const activeIndex = PRESETS.findIndex(
    (preset) => preset.bg === normalizedBg && preset.fg === normalizedFg,
  );
  const tabStopIndex = activeIndex >= 0 ? activeIndex : 0;

  const selectAt = (index: number) => {
    const preset = PRESETS[index];
    if (!preset) return;
    radioRefs.current[index]?.focus();
    onChange({ bg: preset.bg, fg: preset.fg });
  };

  const handleRadioKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    const count = PRESETS.length;
    if (count === 0) return;

    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % count;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = count - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    selectAt(nextIndex);
  };

  return (
    <div className="grid gap-2.5">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={`${code} 预设配色`}>
        {PRESETS.map((preset, index) => {
          const active = index === activeIndex;
          return (
            <button
              key={preset.name}
              ref={(node) => {
                radioRefs.current[index] = node;
              }}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={index === tabStopIndex ? 0 : -1}
              title={preset.name}
              aria-label={`${code} 配色 ${preset.name}`}
              onClick={() => onChange({ bg: preset.bg, fg: preset.fg })}
              onKeyDown={(e) => handleRadioKeyDown(index, e)}
              className={cn(
                "relative grid size-8 cursor-pointer place-items-center rounded-md border text-[11px] font-semibold transition-transform hover:scale-105 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                active
                  ? "border-foreground ring-2 ring-foreground ring-offset-2 ring-offset-background"
                  : "border-foreground/20",
              )}
              style={{ backgroundColor: preset.bg, color: preset.fg }}
            >
              {active ? (
                <Check className="size-4 stroke-[2.75]" aria-hidden="true" />
              ) : (
                <span aria-hidden="true">Aa</span>
              )}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        <label className="flex items-center gap-1.5 font-medium text-foreground/85">
          背景色
          <input
            type="color"
            aria-label={`${code} 背景色`}
            value={bg}
            onChange={(e) => onChange({ bg: e.target.value })}
            className="h-7 w-10 cursor-pointer rounded border border-input bg-background p-0.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          />
          <span className="font-mono text-[11px] uppercase text-muted-foreground tabular-nums">
            {bg}
          </span>
        </label>
        <label className="flex items-center gap-1.5 font-medium text-foreground/85">
          文字色
          <input
            type="color"
            aria-label={`${code} 文字色`}
            value={fg}
            onChange={(e) => onChange({ fg: e.target.value })}
            className="h-7 w-10 cursor-pointer rounded border border-input bg-background p-0.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          />
          <span className="font-mono text-[11px] uppercase text-muted-foreground tabular-nums">
            {fg}
          </span>
        </label>
      </div>
    </div>
  );
}
