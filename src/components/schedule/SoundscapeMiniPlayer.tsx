import { Pause, Play, Sparkles, Volume2, VolumeX, X } from "lucide-react";
import { memo, useState, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SOUNDSCAPE_PRESETS, type SoundscapeMood } from "@/lib/schedule/soundscape";
import { cn } from "@/lib/utils";

export interface SoundscapeMiniPlayerProps {
  activeMood: SoundscapeMood | null;
  isPlaying: boolean;
  volume: number;
  onTogglePlayPause: () => void;
  onVolumeChange: (volume: number) => void;
  onStop: () => void;
  onOpenDaydream?: () => void;
  /** Surviving control to receive focus when stopping unmounts the mini-player. */
  returnFocusRef?: RefObject<HTMLElement | null>;
}

export const SoundscapeMiniPlayer = memo(function SoundscapeMiniPlayer({
  activeMood,
  isPlaying,
  volume,
  onTogglePlayPause,
  onVolumeChange,
  onStop,
  onOpenDaydream,
  returnFocusRef,
}: SoundscapeMiniPlayerProps) {
  const [popoverOpen, setPopoverOpen] = useState(false);

  if (!activeMood) return null;

  const preset = SOUNDSCAPE_PRESETS.find((item) => item.id === activeMood);
  const title = preset?.title ?? activeMood;

  const handleStop = () => {
    setPopoverOpen(false);
    onStop();
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        const target = returnFocusRef?.current;
        if (target && target.isConnected) {
          target.focus();
        }
      });
    }
  };

  return (
    <div
      data-testid="soundscape-mini-player"
      role="group"
      aria-label={`校园声景控制：${title}`}
      className={cn(
        "inline-flex min-h-9 items-center gap-0.5 rounded-full border border-daydream/40 bg-daydream-soft px-1.5 text-xs text-daydream-foreground shadow-2xs md:min-h-8",
      )}
    >
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger
          data-testid="soundscape-mini-title"
          aria-label={`${title}，调节声景音量或前往声景台`}
          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-1.5 text-xs font-medium text-daydream-foreground transition-colors hover:bg-daydream/15 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:min-h-7"
        >
          {isPlaying ? (
            <Volume2 className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <VolumeX className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
          )}
          <span className="max-w-[96px] truncate sm:max-w-[120px]">{title}</span>
        </PopoverTrigger>
        <PopoverContent align="start" aria-label={`${title} 声景设置`} className="w-64 p-3">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground">{title}</p>
                <p className="text-[11px] text-muted-foreground">
                  {isPlaying ? "校园声景播放中" : "已暂停播放"}
                </p>
              </div>
              {onOpenDaydream && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setPopoverOpen(false);
                    onOpenDaydream();
                  }}
                  className="h-7 shrink-0 gap-1 px-2 text-xs"
                >
                  <Sparkles className="size-3" aria-hidden="true" />
                  声景台
                </Button>
              )}
            </div>
            <label className="flex items-center gap-2.5 text-xs text-muted-foreground">
              <span className="shrink-0 font-medium text-foreground">音量</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(volume * 100)}
                onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
                aria-label="调节声景音量"
                className="h-2 flex-1 cursor-pointer accent-daydream"
              />
              <span className="w-8 text-right tabular-nums">{Math.round(volume * 100)}%</span>
            </label>
          </div>
        </PopoverContent>
      </Popover>

      <button
        type="button"
        data-testid="soundscape-mini-toggle"
        onClick={onTogglePlayPause}
        aria-label={isPlaying ? `暂停${title}` : `继续播放${title}`}
        title={isPlaying ? `暂停${title}` : `继续播放${title}`}
        className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full text-daydream-foreground transition-colors hover:bg-daydream/15 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:size-7"
      >
        {isPlaying ? (
          <Pause className="size-3.5" aria-hidden="true" />
        ) : (
          <Play className="size-3.5" aria-hidden="true" />
        )}
      </button>

      <button
        type="button"
        data-testid="soundscape-mini-stop"
        onClick={handleStop}
        aria-label={`停止并关闭${title}`}
        title={`停止并关闭${title}`}
        className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full text-daydream-foreground transition-colors hover:bg-daydream/15 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:size-7"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
});
