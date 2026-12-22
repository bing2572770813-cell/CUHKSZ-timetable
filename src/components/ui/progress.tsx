"use client";

import * as React from "react";
import * as ProgressPrimitive from "@radix-ui/react-progress";

import { cn } from "@/lib/utils";

export interface ProgressProps extends React.ComponentPropsWithoutRef<
  typeof ProgressPrimitive.Root
> {
  secondaryValue?: number;
  indicatorClassName?: string;
  secondaryIndicatorClassName?: string;
}

const Progress = React.forwardRef<React.ElementRef<typeof ProgressPrimitive.Root>, ProgressProps>(
  (
    {
      className,
      value,
      max = 100,
      secondaryValue,
      indicatorClassName,
      secondaryIndicatorClassName,
      ...props
    },
    ref,
  ) => {
    const safeMax = typeof max === "number" && Number.isFinite(max) && max > 0 ? max : 100;
    const clampedValue =
      typeof value === "number" && Number.isFinite(value)
        ? Math.min(safeMax, Math.max(0, value))
        : null;
    const primaryPct = clampedValue === null ? 0 : (clampedValue / safeMax) * 100;
    const safeSecondary =
      typeof secondaryValue === "number" && Number.isFinite(secondaryValue)
        ? Math.max(0, secondaryValue)
        : 0;
    const secondaryPct = Math.min(100 - primaryPct, (safeSecondary / safeMax) * 100);

    return (
      <ProgressPrimitive.Root
        ref={ref}
        value={clampedValue}
        max={safeMax}
        className={cn(
          "relative flex h-2 w-full overflow-hidden rounded-full bg-primary/20",
          className,
        )}
        {...props}
      >
        <ProgressPrimitive.Indicator
          className={cn("h-full bg-primary transition-all", indicatorClassName)}
          style={{ width: `${primaryPct}%` }}
        />
        {secondaryValue !== undefined && (
          <div
            aria-hidden="true"
            className={cn("h-full bg-primary/40 transition-all", secondaryIndicatorClassName)}
            style={{ width: `${secondaryPct}%` }}
          />
        )}
      </ProgressPrimitive.Root>
    );
  },
);
Progress.displayName = ProgressPrimitive.Root.displayName;

export { Progress };
