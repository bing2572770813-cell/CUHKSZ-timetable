import { Check, Link2 } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { buildShareUrl } from "@/lib/schedule/shareLink";
import { hasPlanContent } from "@/lib/schedule/state";
import type { PlanState } from "@/lib/schedule/types";
import type { PlanSearch } from "@/lib/schedule/url-state";

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

export interface ShareButtonProps {
  search: PlanSearch;
  state?: PlanState;
  planName?: string;
  disabled?: boolean;
}

export const ShareButton = memo(function ShareButton({
  search,
  state,
  planName,
  disabled = false,
}: ShareButtonProps) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const resetTimerRef = useRef<number | null>(null);
  const isEmpty = state !== undefined && !hasPlanContent(state);
  const isDisabled = disabled || isEmpty;

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const copy = async () => {
    if (isDisabled) return;
    let url: string;
    if (state && hasPlanContent(state)) {
      url = buildShareUrl(window.location.origin, window.location.pathname, state, planName);
    } else {
      const params = new URLSearchParams();
      if (search.s) params.set("s", search.s);
      if (search.o) params.set("o", search.o);
      if (search.p) params.set("p", search.p);
      const query = params.toString();
      url = `${window.location.origin}${window.location.pathname}${query ? `?${query}` : ""}`;
    }
    setStatus((await copyText(url)) ? "copied" : "failed");
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => {
      resetTimerRef.current = null;
      setStatus("idle");
    }, 2000);
  };

  const statusAnnouncement =
    status === "copied"
      ? "已复制当前课表链接"
      : status === "failed"
        ? "复制失败，请复制地址栏"
        : "";

  return (
    <>
      <Button
        onClick={() => void copy()}
        size="sm"
        disabled={isDisabled}
        title={isEmpty ? "请先添加课程或个人时间后再分享" : undefined}
        data-testid="share-link-button"
        variant={status === "copied" ? "secondary" : "default"}
      >
        {status === "copied" ? <Check aria-hidden="true" /> : <Link2 aria-hidden="true" />}
        {status === "copied"
          ? "已复制!"
          : status === "failed"
            ? "复制失败，请复制地址栏"
            : "复制当前课表链接"}
      </Button>
      <span
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="share-live-region"
        className="sr-only"
      >
        {statusAnnouncement}
      </span>
    </>
  );
});
