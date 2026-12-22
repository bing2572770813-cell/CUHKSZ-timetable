import { Check, Link2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useAnnounce } from "@/components/a11y/live-announcer-context";
import { Button } from "@/components/ui/button";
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

export function ShareButton({ search }: { search: PlanSearch }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const announce = useAnnounce();
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const copy = async () => {
    const params = new URLSearchParams();
    if (search.s) params.set("s", search.s);
    if (search.o) params.set("o", search.o);
    const query = params.toString();
    const url = `${window.location.origin}${window.location.pathname}${query ? `?${query}` : ""}`;
    const ok = await copyText(url);
    setStatus(ok ? "copied" : "failed");
    announce(ok ? "已复制当前课表链接" : "复制失败，请手动复制地址栏链接");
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
      <Button onClick={() => void copy()} size="sm" aria-label="复制当前课表链接">
        {status === "copied" ? <Check aria-hidden="true" /> : <Link2 aria-hidden="true" />}
        {status === "copied"
          ? "已复制"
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
}
