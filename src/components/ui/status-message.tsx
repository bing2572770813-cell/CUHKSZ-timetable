import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

export interface StatusMessageProps extends ComponentProps<"div"> {
  variant?: "status" | "alert";
}

/**
 * Text-only live region for status updates (`role="status" aria-live="polite"`)
 * or urgent error announcements (`role="alert"`). Keep interactive buttons
 * outside this wrapper so screen readers announce only the message text.
 */
export function StatusMessage({
  variant = "status",
  className,
  children,
  ...props
}: StatusMessageProps) {
  if (variant === "alert") {
    return (
      <div role="alert" className={cn(className)} {...props}>
        {children}
      </div>
    );
  }

  return (
    <div role="status" aria-live="polite" aria-atomic="true" className={cn(className)} {...props}>
      {children}
    </div>
  );
}
