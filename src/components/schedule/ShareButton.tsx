import { Check, Link2 } from "lucide-react";
import { useState } from "react";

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

  const copy = async () => {
    const params = new URLSearchParams();
    if (search.s) params.set("s", search.s);
    if (search.o) params.set("o", search.o);
    const query = params.toString();
    const url = `${window.location.origin}${window.location.pathname}${query ? `?${query}` : ""}`;
    setStatus((await copyText(url)) ? "copied" : "failed");
    window.setTimeout(() => setStatus("idle"), 2000);
  };

  const statusAnnouncement =
    status === "copied"
      ? "已复制当前课表链接"
      : status === "failed"
        ? "复制失败，请复制地址栏"
        : "";

  return (
    <>
      <Button onClick={() => void copy()} size="sm">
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
