import { AlertTriangle, ArrowLeftRight, EyeOff, Focus, Info, Pencil } from "lucide-react";
import { memo } from "react";

import type { Conflict, ExclusionPair } from "@/lib/schedule/conflicts";
import { dayLabel, formatRange } from "@/lib/schedule/time";
import type { Block, SectionType } from "@/lib/schedule/types";

import { useCourseHighlightStore } from "./highlightStore";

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

export interface ConflictBannerProps {
  conflicts: Conflict[];
  exclusions: ExclusionPair[];
  /** Disable direct edit actions (e.g. during read-only shared plan preview). */
  readOnly?: boolean;
  onFocusCourse?: (code: string) => void;
  onSwitchSection?: (code: string, type: SectionType) => void;
  onHideCourse?: (code: string) => void;
  onEditPersonalBlock?: (personalBlockId: string) => void;
  /** Returns the switchable SectionType for a conflicting course block if >=2 sections exist. */
  resolveSwitchableType?: (block: Block) => SectionType | null;
}

const ACTION_BTN_CONFLICT =
  "inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-conflict/35 bg-card/85 px-2 py-0.5 text-xs font-medium text-conflict-foreground transition-colors hover:bg-card focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

const ACTION_BTN_CAUTION =
  "inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-caution/40 bg-card/85 px-2 py-0.5 text-xs font-medium text-caution-foreground transition-colors hover:bg-card focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

export const ConflictBanner = memo(function ConflictBanner({
  conflicts,
  exclusions,
  readOnly = false,
  onFocusCourse,
  onSwitchSection,
  onHideCourse,
  onEditPersonalBlock,
  resolveSwitchableType,
}: ConflictBannerProps) {
  const highlightStore = useCourseHighlightStore();

  if (conflicts.length === 0 && exclusions.length === 0) return null;
  const groups = groupConflicts(conflicts);

  const renderBlockActions = (block: Block) => {
    if (readOnly) return null;
    if (block.kind === "personal") {
      if (!onEditPersonalBlock) return null;
      const personalId = block.personalBlockId ?? block.sectionId;
      const highlightKey = `personal:${personalId}`;
      return (
        <button
          key={`edit-${personalId}`}
          type="button"
          data-testid={`conflict-edit-personal-${personalId}`}
          onMouseEnter={() => highlightStore?.setHovered(highlightKey)}
          onMouseLeave={() => highlightStore?.clearHovered(highlightKey)}
          onFocus={() => highlightStore?.setFocused(highlightKey)}
          onBlur={() => highlightStore?.clearFocused(highlightKey)}
          onClick={() => onEditPersonalBlock(personalId)}
          className={ACTION_BTN_CONFLICT}
        >
          <Pencil className="size-3 shrink-0" aria-hidden="true" />
          编辑「{block.code}」
        </button>
      );
    }

    const switchType =
      onSwitchSection && resolveSwitchableType ? resolveSwitchableType(block) : null;

    return (
      <span
        key={`actions-${block.code}-${block.sectionId}`}
        className="inline-flex flex-wrap items-center gap-1"
      >
        {onFocusCourse && (
          <button
            type="button"
            data-testid={`conflict-focus-${block.code}`}
            onMouseEnter={() => highlightStore?.setHovered(block.code)}
            onMouseLeave={() => highlightStore?.clearHovered(block.code)}
            onFocus={() => highlightStore?.setFocused(block.code)}
            onBlur={() => highlightStore?.clearFocused(block.code)}
            onClick={() => onFocusCourse(block.code)}
            className={ACTION_BTN_CONFLICT}
          >
            <Focus className="size-3 shrink-0" aria-hidden="true" />
            定位 {block.code}
          </button>
        )}
        {switchType && onSwitchSection && (
          <button
            type="button"
            data-testid={`conflict-switch-${block.code}-${switchType}`}
            onMouseEnter={() => highlightStore?.setHovered(block.code)}
            onMouseLeave={() => highlightStore?.clearHovered(block.code)}
            onFocus={() => highlightStore?.setFocused(block.code)}
            onBlur={() => highlightStore?.clearFocused(block.code)}
            onClick={() => onSwitchSection(block.code, switchType)}
            className={ACTION_BTN_CONFLICT}
          >
            <ArrowLeftRight className="size-3 shrink-0" aria-hidden="true" />
            换班 {block.code}
          </button>
        )}
        {onHideCourse && (
          <button
            type="button"
            data-testid={`conflict-hide-${block.code}`}
            onMouseEnter={() => highlightStore?.setHovered(block.code)}
            onMouseLeave={() => highlightStore?.clearHovered(block.code)}
            onFocus={() => highlightStore?.setFocused(block.code)}
            onBlur={() => highlightStore?.clearFocused(block.code)}
            onClick={() => onHideCourse(block.code)}
            className={ACTION_BTN_CONFLICT}
          >
            <EyeOff className="size-3 shrink-0" aria-hidden="true" />
            隐藏 {block.code}
          </button>
        )}
      </span>
    );
  };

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
          <ul className="mt-1.5 grid gap-2 text-sm">
            {groups.map((group) => {
              const sameCode =
                group.a.kind !== "personal" &&
                group.b.kind !== "personal" &&
                group.a.code === group.b.code;
              const hasActions =
                !readOnly &&
                Boolean(onFocusCourse || onSwitchSection || onHideCourse || onEditPersonalBlock);
              return (
                <li
                  key={pairKey(group.a, group.b, group.start, group.end)}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    <span className="font-semibold tabular-nums">
                      {group.days.map(dayLabel).join("/")} {formatRange(group.start, group.end)}
                    </span>
                    ：{describe(group.a)} 与 {describe(group.b)} 重叠
                  </span>
                  {hasActions && (
                    <span className="flex flex-wrap items-center gap-1.5">
                      {renderBlockActions(group.a)}
                      {!sameCode && renderBlockActions(group.b)}
                    </span>
                  )}
                </li>
              );
            })}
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
          <ul className="mt-1.5 grid gap-2 text-sm">
            {exclusions.map((pair) => {
              const hasActions = !readOnly && Boolean(onFocusCourse || onHideCourse);
              return (
                <li
                  key={`${pair.a}|${pair.b}`}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    {pair.a} 与 {pair.b} 互为互斥课，通常不能同时修读，选课前请再确认一下。
                  </span>
                  {hasActions && (
                    <span className="flex flex-wrap items-center gap-1.5">
                      {[pair.a, pair.b].map((code) => (
                        <span key={code} className="inline-flex items-center gap-1">
                          {onFocusCourse && (
                            <button
                              type="button"
                              data-testid={`exclusion-focus-${code}`}
                              onMouseEnter={() => highlightStore?.setHovered(code)}
                              onMouseLeave={() => highlightStore?.clearHovered(code)}
                              onFocus={() => highlightStore?.setFocused(code)}
                              onBlur={() => highlightStore?.clearFocused(code)}
                              onClick={() => onFocusCourse(code)}
                              className={ACTION_BTN_CAUTION}
                            >
                              <Focus className="size-3 shrink-0" aria-hidden="true" />
                              定位 {code}
                            </button>
                          )}
                          {onHideCourse && (
                            <button
                              type="button"
                              data-testid={`exclusion-hide-${code}`}
                              onMouseEnter={() => highlightStore?.setHovered(code)}
                              onMouseLeave={() => highlightStore?.clearHovered(code)}
                              onFocus={() => highlightStore?.setFocused(code)}
                              onBlur={() => highlightStore?.clearFocused(code)}
                              onClick={() => onHideCourse(code)}
                              className={ACTION_BTN_CAUTION}
                            >
                              <EyeOff className="size-3 shrink-0" aria-hidden="true" />
                              隐藏 {code}
                            </button>
                          )}
                        </span>
                      ))}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
});
