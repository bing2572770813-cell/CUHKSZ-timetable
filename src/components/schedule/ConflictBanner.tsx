import { AlertTriangle, Info } from "lucide-react";
import { memo } from "react";

import type { Conflict, ExclusionPair } from "@/lib/schedule/conflicts";
import { dayLabel, formatRange } from "@/lib/schedule/time";
import type { Block } from "@/lib/schedule/types";

function describe(block: Block) {
  return block.kind === "personal" ? block.code : `${block.code} ${block.label}`;
}

interface ConflictGroup {
  a: Block;
  b: Block;
  days: number[];
  start: number;
  end: number;
}

function pairKey(a: Block, b: Block, start: number, end: number) {
  // 用「课程 + 班别」而不是块的实例 key：同一班别周一、周三各有一段，实例 key 的序号不同。
  return `${a.code}:${a.sectionId}|${b.code}:${b.sectionId}|${start}|${end}`;
}

/**
 * 同一对课在同一重叠区间上课多天（周一/周三同一时段）只占一行，
 * 避免横幅里出现两条几乎一样、且各自重复一遍时间段的内容。
 */
function groupConflicts(conflicts: Conflict[]): ConflictGroup[] {
  const groups = new Map<string, ConflictGroup>();
  for (const conflict of conflicts) {
    const key = pairKey(conflict.a, conflict.b, conflict.start, conflict.end);
    const existing = groups.get(key);
    if (existing) {
      if (!existing.days.includes(conflict.day)) existing.days.push(conflict.day);
    } else {
      groups.set(key, {
        a: conflict.a,
        b: conflict.b,
        days: [conflict.day],
        start: conflict.start,
        end: conflict.end,
      });
    }
  }
  for (const group of groups.values()) group.days.sort((x, y) => x - y);
  return [...groups.values()];
}

export const ConflictBanner = memo(function ConflictBanner({
  conflicts,
  exclusions,
}: {
  conflicts: Conflict[];
  exclusions: ExclusionPair[];
}) {
  if (conflicts.length === 0 && exclusions.length === 0) return null;
  const groups = groupConflicts(conflicts);
  return (
    <div className="mb-4 grid w-full gap-2">
      {conflicts.length > 0 && (
        <div
          role="alert"
          data-testid="conflict-banner"
          className="animate-in fade-in slide-in-from-top-2 rounded-lg border-2 border-conflict bg-conflict-soft px-4 py-3 text-conflict-foreground"
        >
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            发现 {conflicts.length} 处时间冲突
          </p>
          <ul className="mt-1.5 grid gap-1 text-sm">
            {groups.map((group) => (
              <li key={pairKey(group.a, group.b, group.start, group.end)}>
                <span className="font-semibold tabular-nums">
                  {group.days.map(dayLabel).join("/")} {formatRange(group.start, group.end)}
                </span>
                ：{describe(group.a)} 与 {describe(group.b)} 重叠
              </li>
            ))}
          </ul>
        </div>
      )}
      {exclusions.length > 0 && (
        <div
          role="status"
          data-testid="exclusion-banner"
          className="animate-in fade-in slide-in-from-top-2 rounded-lg border border-caution bg-caution-soft px-4 py-3 text-caution-foreground"
        >
          <p className="flex items-center gap-2 font-semibold">
            <Info className="size-4 shrink-0" aria-hidden="true" />
            互斥课提示
          </p>
          <ul className="mt-1.5 grid gap-1 text-sm">
            {exclusions.map((pair) => (
              <li key={`${pair.a}|${pair.b}`}>
                {pair.a} 与 {pair.b} 互为互斥课，通常不能同时修读，选课前请再确认一下。
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
});
