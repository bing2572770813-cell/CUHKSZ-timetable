import * as React from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

export type PopoverSide = "top" | "right" | "bottom" | "left";
export type PopoverAlign = "start" | "center" | "end";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

interface PositionResult {
  top: number;
  left: number;
  side: PopoverSide;
}

function computePopoverPosition(
  anchorRect: DOMRect,
  contentWidth: number,
  contentHeight: number,
  side: PopoverSide,
  align: PopoverAlign,
  sideOffset: number,
  collisionPadding: number,
  viewportWidth: number,
  viewportHeight: number,
): PositionResult {
  const pad = Math.max(0, collisionPadding);
  const clampedWidth = Math.min(contentWidth, Math.max(0, viewportWidth - pad * 2));
  const clampedHeight = Math.min(contentHeight, Math.max(0, viewportHeight - pad * 2));
  let resolvedSide = side;

  if (side === "right") {
    const rightSpace = viewportWidth - pad - (anchorRect.right + sideOffset);
    const leftSpace = anchorRect.left - sideOffset - pad;
    if (rightSpace < clampedWidth && leftSpace > rightSpace) {
      resolvedSide = "left";
    }
  } else if (side === "left") {
    const leftSpace = anchorRect.left - sideOffset - pad;
    const rightSpace = viewportWidth - pad - (anchorRect.right + sideOffset);
    if (leftSpace < clampedWidth && rightSpace > leftSpace) {
      resolvedSide = "right";
    }
  } else if (side === "bottom") {
    const bottomSpace = viewportHeight - pad - (anchorRect.bottom + sideOffset);
    const topSpace = anchorRect.top - sideOffset - pad;
    if (bottomSpace < clampedHeight && topSpace > bottomSpace) {
      resolvedSide = "top";
    }
  } else if (side === "top") {
    const topSpace = anchorRect.top - sideOffset - pad;
    const bottomSpace = viewportHeight - pad - (anchorRect.bottom + sideOffset);
    if (topSpace < clampedHeight && bottomSpace > topSpace) {
      resolvedSide = "bottom";
    }
  }

  let left = 0;
  let top = 0;

  if (resolvedSide === "right") {
    left = anchorRect.right + sideOffset;
  } else if (resolvedSide === "left") {
    left = anchorRect.left - sideOffset - clampedWidth;
  } else if (resolvedSide === "bottom") {
    top = anchorRect.bottom + sideOffset;
  } else {
    top = anchorRect.top - sideOffset - clampedHeight;
  }

  if (resolvedSide === "left" || resolvedSide === "right") {
    if (align === "start") {
      top = anchorRect.top;
    } else if (align === "end") {
      top = anchorRect.bottom - clampedHeight;
    } else {
      top = anchorRect.top + (anchorRect.height - clampedHeight) / 2;
    }
  } else {
    if (align === "start") {
      left = anchorRect.left;
    } else if (align === "end") {
      left = anchorRect.right - clampedWidth;
    } else {
      left = anchorRect.left + (anchorRect.width - clampedWidth) / 2;
    }
  }

  const maxLeft = Math.max(pad, viewportWidth - clampedWidth - pad);
  const maxTop = Math.max(pad, viewportHeight - clampedHeight - pad);

  return {
    left: Math.round(Math.min(Math.max(left, pad), maxLeft)),
    top: Math.round(Math.min(Math.max(top, pad), maxTop)),
    side: resolvedSide,
  };
}

export interface AnchoredPopoverProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "role"> {
  open: boolean;
  anchorEl: HTMLElement | null;
  onOpenChange: (open: boolean) => void;
  side?: PopoverSide;
  align?: PopoverAlign;
  sideOffset?: number;
  collisionPadding?: number;
  role?: React.AriaRole;
}

export function AnchoredPopover({
  open,
  anchorEl,
  onOpenChange,
  side = "bottom",
  align = "center",
  sideOffset = 4,
  collisionPadding = 12,
  role = "dialog",
  className,
  style,
  children,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  ...props
}: AnchoredPopoverProps) {
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = React.useState<PositionResult | null>(null);

  const updatePosition = React.useCallback(() => {
    if (!anchorEl || !contentRef.current || typeof window === "undefined") return;
    const anchorRect = anchorEl.getBoundingClientRect();
    const contentRect = contentRef.current.getBoundingClientRect();
    const contentWidth = contentRect.width || contentRef.current.offsetWidth || 320;
    const contentHeight = contentRect.height || contentRef.current.offsetHeight || 200;
    const next = computePopoverPosition(
      anchorRect,
      contentWidth,
      contentHeight,
      side,
      align,
      sideOffset,
      collisionPadding,
      window.innerWidth,
      window.innerHeight,
    );
    setPosition((prev) =>
      prev && prev.top === next.top && prev.left === next.left && prev.side === next.side
        ? prev
        : next,
    );
  }, [anchorEl, side, align, sideOffset, collisionPadding]);

  useIsomorphicLayoutEffect(() => {
    if (!open || !anchorEl) {
      setPosition(null);
      return;
    }
    updatePosition();
  }, [open, anchorEl, updatePosition]);

  // Focus the popover container when opened so keyboard users and Escape work immediately.
  React.useEffect(() => {
    if (!open || !anchorEl) return;
    const el = contentRef.current;
    if (!el) return;
    if (!el.contains(document.activeElement)) {
      el.focus({ preventScroll: true });
    }
  }, [open, anchorEl]);

  // Reposition on window resize, scroll (including nested scroll containers), and content resize.
  React.useEffect(() => {
    if (!open || !anchorEl || typeof window === "undefined") return;
    const handleReposition = () => updatePosition();
    window.addEventListener("resize", handleReposition, { passive: true });
    window.addEventListener("scroll", handleReposition, { capture: true, passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && contentRef.current) {
      resizeObserver = new ResizeObserver(handleReposition);
      resizeObserver.observe(contentRef.current);
    }

    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
      resizeObserver?.disconnect();
    };
  }, [open, anchorEl, updatePosition]);

  // Escape dismissal (with focus restoration) and outside-pointer dismissal.
  React.useEffect(() => {
    if (!open || !anchorEl || typeof document === "undefined") return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onOpenChange(false);
      if (anchorEl.isConnected) {
        anchorEl.focus({ preventScroll: true });
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (contentRef.current?.contains(target)) return;
      if (anchorEl.contains(target)) return;
      onOpenChange(false);
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open, anchorEl, onOpenChange]);

  if (!open || !anchorEl || typeof document === "undefined") {
    return null;
  }

  const anchorLabel =
    anchorEl.getAttribute("aria-label")?.trim() ||
    anchorEl.textContent?.trim().replace(/\s+/g, " ").slice(0, 60) ||
    "";
  const resolvedAriaLabel =
    ariaLabel ?? (ariaLabelledBy || role !== "dialog" ? undefined : anchorLabel || "弹出菜单");
  const safePad = Math.max(0, collisionPadding);

  return createPortal(
    <div
      ref={contentRef}
      role={role}
      aria-label={resolvedAriaLabel}
      aria-labelledby={ariaLabelledBy}
      tabIndex={-1}
      data-state="open"
      data-side={position?.side ?? side}
      className={cn(
        "fixed z-50 max-h-[calc(100dvh-1.5rem)] w-72 max-w-[calc(100vw-1.5rem)] overflow-x-hidden overflow-y-auto overscroll-contain rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none",
        className,
      )}
      style={{
        top: position?.top ?? safePad,
        left: position?.left ?? safePad,
        maxHeight: `calc(100dvh - ${safePad * 2}px)`,
        maxWidth: `calc(100vw - ${safePad * 2}px)`,
        ...style,
      }}
      {...props}
    >
      {children}
    </div>,
    document.body,
  );
}

/* -------------------------------------------------------------------------- */
/* Compound Popover API (zero-dependency replacement for Radix Popover)       */
/* -------------------------------------------------------------------------- */

interface PopoverContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
  anchorEl: HTMLElement | null;
  setAnchorEl: (el: HTMLElement | null) => void;
}

const PopoverContext = React.createContext<PopoverContextValue | null>(null);

export interface PopoverProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: React.ReactNode;
}

function Popover({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  children,
}: PopoverProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null);
  const open = controlledOpen ?? uncontrolledOpen;

  const setOpen = React.useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) {
        setUncontrolledOpen(next);
      }
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange],
  );

  const value = React.useMemo(
    () => ({ open, setOpen, anchorEl, setAnchorEl }),
    [open, setOpen, anchorEl],
  );

  return <PopoverContext.Provider value={value}>{children}</PopoverContext.Provider>;
}

export interface PopoverTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  asChild?: boolean;
}

function mergeRefs<T>(...refs: Array<React.Ref<T> | undefined>): React.RefCallback<T> {
  return (node) => {
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === "function") {
        ref(node);
      } else {
        (ref as React.MutableRefObject<T | null>).current = node;
      }
    }
  };
}

function PopoverTrigger({ asChild, onClick, children, ...props }: PopoverTriggerProps) {
  const ctx = React.useContext(PopoverContext);

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (!event.defaultPrevented && ctx) {
      ctx.setAnchorEl(event.currentTarget);
      ctx.setOpen(!ctx.open);
    }
  };

  if (asChild && React.isValidElement<Record<string, unknown>>(children)) {
    const childOnClick = children.props["onClick"] as
      ((event: React.MouseEvent<HTMLElement>) => void) | undefined;
    const childRef = (children as unknown as { ref?: React.Ref<HTMLElement> }).ref;
    return React.cloneElement(children, {
      ...props,
      ref: mergeRefs<HTMLElement>(childRef, (node) => ctx?.setAnchorEl(node)),
      "aria-haspopup": "dialog",
      "aria-expanded": ctx?.open ?? false,
      onClick: (event: React.MouseEvent<HTMLElement>) => {
        childOnClick?.(event);
        if (!event.defaultPrevented && ctx) {
          ctx.setAnchorEl(event.currentTarget);
          ctx.setOpen(!ctx.open);
        }
      },
    });
  }

  return (
    <button
      type="button"
      ref={(node) => ctx?.setAnchorEl(node)}
      aria-haspopup="dialog"
      aria-expanded={ctx?.open ?? false}
      onClick={handleClick}
      {...props}
    >
      {children}
    </button>
  );
}

function PopoverAnchor({ children }: { children?: React.ReactNode }) {
  const ctx = React.useContext(PopoverContext);
  return (
    <span ref={(node) => ctx?.setAnchorEl(node)} className="contents">
      {children}
    </span>
  );
}

export interface PopoverContentProps extends Omit<
  AnchoredPopoverProps,
  "open" | "anchorEl" | "onOpenChange"
> {
  side?: PopoverSide;
  align?: PopoverAlign;
  sideOffset?: number;
  collisionPadding?: number;
}

function PopoverContent({
  className,
  align = "center",
  side = "bottom",
  sideOffset = 4,
  collisionPadding = 12,
  ...props
}: PopoverContentProps) {
  const ctx = React.useContext(PopoverContext);
  if (!ctx) return null;

  return (
    <AnchoredPopover
      open={ctx.open}
      anchorEl={ctx.anchorEl}
      onOpenChange={ctx.setOpen}
      side={side}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      className={className}
      {...props}
    />
  );
}

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor };
