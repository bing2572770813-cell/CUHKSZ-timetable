import {
  Check,
  Coffee,
  Compass,
  Copy,
  Download,
  Headphones,
  MapPin,
  MoonStar,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Users,
  Volume2,
  VolumeX,
  Wand2,
} from "lucide-react";
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/components/ui/sonner";

import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/field";
import { useRovingTablist } from "@/components/ui/use-roving-tablist";
import {
  analyzeSemesterPersona,
  buildRpgWeek,
  clearCompletedQuestIds,
  findFriendSerendipity,
  findSerendipityWindows,
  FRIEND_PRESETS,
  generateTimeTravelPostcard,
  loadCompletedQuestIds,
  parseFriendScheduleInput,
  saveCompletedQuestIds,
} from "@/lib/schedule/daydream";
import { downloadPostcardPng } from "@/lib/schedule/postcard";
import { SOUNDSCAPE_PRESETS, type SoundscapeMood } from "@/lib/schedule/soundscape";
import { useSoundscape } from "@/lib/schedule/useSoundscape";
import { addCourse, blocksForTerm, EMPTY_STATE, resolveBlocks } from "@/lib/schedule/state";
import { dayLabel, formatRange } from "@/lib/schedule/time";
import type { Block, Course, TermFilter } from "@/lib/schedule/types";
import { cn } from "@/lib/utils";

type DaydreamLens = "rpg" | "serendipity" | "postcard";

export interface CampusDaydreamPanelProps {
  blocks: readonly Block[];
  courseByCode: ReadonlyMap<string, Course>;
  credits: number;
  conflictCount: number;
  scheduleId?: string;
  scheduleName: string;
  selectedTerm: TermFilter;
  termLabel?: string | undefined;
  activeMood?: SoundscapeMood | null;
  isSoundscapePlaying?: boolean;
  soundscapeVolume?: number;
  onToggleMood?: (mood: SoundscapeMood, title: string) => void;
  onSoundscapeVolumeChange?: (volume: number) => void;
  onStopSoundscape?: () => void;
  onLoadExample: () => void;
  onReturnToSchedule: () => void;
}

export const CampusDaydreamPanel = memo(function CampusDaydreamPanel({
  blocks,
  courseByCode,
  credits,
  conflictCount,
  scheduleId = "default",
  scheduleName,
  selectedTerm,
  termLabel,
  activeMood: controlledMood,
  isSoundscapePlaying: controlledIsPlaying,
  soundscapeVolume: controlledVolume,
  onToggleMood: controlledToggleMood,
  onSoundscapeVolumeChange: controlledVolumeChange,
  onLoadExample,
  onReturnToSchedule,
}: CampusDaydreamPanelProps) {
  const [lens, setLens] = useState<DaydreamLens>("rpg");
  const { getTabProps, getPanelProps } = useRovingTablist<DaydreamLens>({
    items: ["rpg", "serendipity", "postcard"],
    activeId: lens,
    onSelect: setLens,
  });
  const [completedQuestIds, setCompletedQuestIds] = useState<ReadonlySet<string>>(() =>
    loadCompletedQuestIds(scheduleId, selectedTerm),
  );
  const [friendInput, setFriendInput] = useState("");
  const [activeFriendPresetId, setActiveFriendPresetId] = useState<string | null>(null);
  const [friendError, setFriendError] = useState<string | null>(null);
  const [copiedPostcard, setCopiedPostcard] = useState(false);
  const [downloadingPostcard, setDownloadingPostcard] = useState(false);
  const [savedPostcardPng, setSavedPostcardPng] = useState(false);
  const [liveStatus, setLiveStatus] = useState("");

  const isSoundscapeControlled = controlledToggleMood !== undefined;
  const fallbackSoundscape = useSoundscape({
    enabled: !isSoundscapeControlled,
    onAnnounce: setLiveStatus,
  });

  const activeMood = isSoundscapeControlled
    ? (controlledMood ?? null)
    : fallbackSoundscape.activeMood;
  const isSoundscapePlaying = isSoundscapeControlled
    ? (controlledIsPlaying ?? Boolean(controlledMood))
    : fallbackSoundscape.isPlaying;
  const volume = isSoundscapeControlled ? (controlledVolume ?? 0.45) : fallbackSoundscape.volume;

  const copyTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const deferredFriendInput = useDeferredValue(friendInput);

  useEffect(() => {
    setCompletedQuestIds(loadCompletedQuestIds(scheduleId, selectedTerm));
  }, [scheduleId, selectedTerm]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const persona = useMemo(
    () => analyzeSemesterPersona(blocks, courseByCode, credits, conflictCount),
    [blocks, courseByCode, credits, conflictCount],
  );

  const rpg = useMemo(
    () => buildRpgWeek(blocks, courseByCode, conflictCount),
    [blocks, courseByCode, conflictCount],
  );

  const serendipityWindows = useMemo(() => findSerendipityWindows(blocks), [blocks]);

  const completedActiveCount = useMemo(
    () => rpg.quests.filter((q) => completedQuestIds.has(q.id)).length,
    [rpg.quests, completedQuestIds],
  );
  const earnedXp = useMemo(
    () => rpg.quests.reduce((sum, q) => sum + (completedQuestIds.has(q.id) ? q.xp : 0), 0),
    [rpg.quests, completedQuestIds],
  );
  const xpPercent = rpg.totalXp > 0 ? Math.min(100, Math.round((earnedXp / rpg.totalXp) * 100)) : 0;
  const adventurerLevel = 1 + Math.floor(earnedXp / 400);

  const activeFriendPreset = useMemo(
    () => FRIEND_PRESETS.find((preset) => preset.id === activeFriendPresetId) ?? null,
    [activeFriendPresetId],
  );

  const friendBlocks = useMemo<Block[] | null>(() => {
    if (activeFriendPreset) {
      let state = EMPTY_STATE;
      for (const code of activeFriendPreset.codes) {
        const course = courseByCode.get(code);
        if (course) state = addCourse(state, course);
      }
      return blocksForTerm(resolveBlocks(state, courseByCode), selectedTerm);
    }
    if (!deferredFriendInput.trim()) return null;
    const parsed = parseFriendScheduleInput(deferredFriendInput, courseByCode);
    if (!parsed) return null;
    return blocksForTerm(resolveBlocks(parsed, courseByCode), selectedTerm);
  }, [activeFriendPreset, deferredFriendInput, courseByCode, selectedTerm]);

  const sharedWindows = useMemo(() => {
    if (!friendBlocks) return null;
    return findFriendSerendipity(blocks, friendBlocks);
  }, [blocks, friendBlocks]);

  const postcardText = useMemo(
    () => generateTimeTravelPostcard(persona, rpg, serendipityWindows, scheduleName, termLabel),
    [persona, rpg, serendipityWindows, scheduleName, termLabel],
  );

  const toggleQuest = (questId: string, code: string, xp: number) => {
    const next = new Set(completedQuestIds);
    if (next.has(questId)) {
      next.delete(questId);
      setLiveStatus(`已取消打卡 ${code} 任务`);
    } else {
      next.add(questId);
      setLiveStatus(`已完成 ${code} 任务，获得 ${xp} 经验值`);
    }
    setCompletedQuestIds(next);
    saveCompletedQuestIds(scheduleId, selectedTerm, next);
  };

  const handleResetQuests = () => {
    const empty = new Set<string>();
    setCompletedQuestIds(empty);
    clearCompletedQuestIds(scheduleId, selectedTerm);
    setLiveStatus("已重置本周冒险任务进度");
    toast("已重置本周冒险任务进度", { description: "冒险者经验值已归零，可以开启新一轮打卡！" });
  };

  const handleApplyFriendLink = () => {
    setActiveFriendPresetId(null);
    if (!friendInput.trim()) {
      setFriendError("请先粘贴好友的课表分享链接（支持 ?plan=... 或 ?s=...）");
      return;
    }
    const parsed = parseFriendScheduleInput(friendInput, courseByCode);
    if (!parsed) {
      setFriendError("未识别到有效的课表参数，请确认粘贴的是完整的课表分享链接。");
      return;
    }
    setFriendError(null);
    setLiveStatus(`已匹配好友课表，共 ${parsed.selections.length} 门课程`);
    toast("已连接好友的平行时间线", {
      description: "快看看你们本周有哪些共同的校园咖啡空窗吧！",
    });
  };

  const handleSelectFriendPreset = (presetId: string) => {
    setFriendError(null);
    setFriendInput("");
    setActiveFriendPresetId((curr) => (curr === presetId ? null : presetId));
    const preset = FRIEND_PRESETS.find((p) => p.id === presetId);
    if (preset) {
      setLiveStatus(`已召唤平行宇宙搭子：${preset.name}`);
    }
  };

  const handleToggleMood = (mood: SoundscapeMood, title: string) => {
    if (isSoundscapeControlled) {
      controlledToggleMood(mood, title);
      return;
    }
    fallbackSoundscape.toggleMood(mood, title);
  };

  const handleVolumeChange = (nextVolume: number) => {
    if (isSoundscapeControlled) {
      controlledVolumeChange?.(nextVolume);
      return;
    }
    fallbackSoundscape.setVolume(nextVolume);
  };

  const handleCopyPostcard = async () => {
    try {
      await navigator.clipboard.writeText(postcardText);
      setCopiedPostcard(true);
      setLiveStatus("已复制时间旅行明信片到剪贴板");
      toast("已复制梦境明信片", { description: "可以发给朋友或存进备忘录，16 周后再拆封！" });
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedPostcard(false);
      }, 2000);
    } catch {
      toast("复制失败", { description: "当前环境不支持自动剪贴板写入，可手动选中上方文字复制。" });
    }
  };

  const handleDownloadPostcardPng = async () => {
    if (downloadingPostcard) return;
    setDownloadingPostcard(true);
    try {
      const ok = await downloadPostcardPng({
        persona,
        rpg,
        windows: serendipityWindows,
        scheduleName,
        termLabel,
      });
      if (!ok) {
        toast("导出图片失败", { description: "当前浏览器环境不支持 Canvas 2D 导出。" });
        return;
      }
      setSavedPostcardPng(true);
      setLiveStatus("已保存神仙湖暮色明信片图片");
      toast("已保存明信片图片 (PNG)", {
        description: "高清暮色插画已下载，可以直接发朋友圈或微信好友！",
      });
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        setSavedPostcardPng(false);
      }, 2200);
    } catch {
      toast("导出图片失败", { description: "生成明信片图片时遇到异常，请稍后重试。" });
    } finally {
      setDownloadingPostcard(false);
    }
  };

  return (
    <section
      aria-labelledby="daydream-heading"
      data-testid="daydream-panel"
      className="grid gap-4 sm:gap-5"
    >
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="daydream-live-region"
        className="sr-only"
      >
        {liveStatus}
      </div>

      {/* Hero Parallel Universe Card */}
      <div className="relative overflow-hidden rounded-2xl border border-daydream/30 bg-gradient-to-br from-daydream-soft via-card to-accent/40 p-4 shadow-sm sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 size-48 rounded-full bg-daydream-glow/20 blur-2xl"
        />
        <div className="relative grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-center">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-daydream/30 bg-daydream/10 px-2.5 py-0.5 text-xs font-semibold text-daydream-foreground">
                <Sparkles className="size-3" aria-hidden="true" />
                平行学期 · {persona.badge}
              </span>
              {selectedTerm !== "ALL" && termLabel && (
                <span
                  data-testid="daydream-term-scope"
                  className="inline-flex items-center rounded-full border border-border bg-background/85 px-2 py-0.5 text-[11px] font-medium text-foreground"
                >
                  {termLabel}学期视图
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <MapPin className="size-3" aria-hidden="true" />
                {persona.campusCoordinate}
              </span>
            </div>

            <h2
              id="daydream-heading"
              className="font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
            >
              {persona.title}
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
              {persona.subtitle}
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {blocks.length === 0 ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={onLoadExample}
                  className="gap-1.5 bg-daydream text-primary-foreground hover:bg-daydream/90"
                >
                  <Wand2 className="size-3.5" aria-hidden="true" />
                  载入示例课表，开启梦境
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onReturnToSchedule}
                className="gap-1.5"
              >
                返回排课表
              </Button>
            </div>
          </div>

          {/* Poetic Fortune + Quick Stats */}
          <div className="rounded-xl border border-daydream/25 bg-card/85 p-4 backdrop-blur-xs">
            <p className="text-xs font-medium text-daydream-foreground">本周龙大签诗</p>
            <blockquote className="mt-2 space-y-1 border-l-2 border-daydream/50 pl-3 font-display text-sm leading-relaxed text-foreground sm:text-base">
              <p>{persona.poem[0]}</p>
              <p>{persona.poem[1]}</p>
            </blockquote>
            <dl className="mt-3.5 grid grid-cols-3 gap-2 border-t border-border/70 pt-3 text-center">
              <div>
                <dt className="text-[11px] text-muted-foreground">
                  {selectedTerm !== "ALL" && termLabel ? `${termLabel}课程` : "已选课程"}
                </dt>
                <dd className="font-semibold tabular-nums text-foreground">
                  {persona.stats.courseCount} 门
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">周课时</dt>
                <dd className="font-semibold tabular-nums text-foreground">
                  {persona.stats.weeklyHours} h
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-muted-foreground">神仙空日</dt>
                <dd className="font-semibold tabular-nums text-foreground">
                  {persona.stats.freeDays.length} 天
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      {/* Lens Switcher */}
      <div
        role="tablist"
        aria-label="白日梦境视角切换"
        className="flex flex-wrap items-center gap-2"
      >
        <button
          type="button"
          {...getTabProps("rpg")}
          onClick={() => setLens("rpg")}
          className={cn(
            "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:text-sm",
            lens === "rpg"
              ? "border-daydream bg-daydream text-primary-foreground shadow-xs"
              : "border-input bg-card text-foreground hover:bg-accent",
          )}
        >
          <Swords className="size-4" aria-hidden="true" />
          剑与学分 · <span lang="en">RPG</span> 周历
        </button>
        <button
          type="button"
          {...getTabProps("serendipity")}
          onClick={() => setLens("serendipity")}
          className={cn(
            "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:text-sm",
            lens === "serendipity"
              ? "border-daydream bg-daydream text-primary-foreground shadow-xs"
              : "border-input bg-card text-foreground hover:bg-accent",
          )}
        >
          <Coffee className="size-4" aria-hidden="true" />
          咖啡偶遇 · 时空空窗 ({serendipityWindows.length})
        </button>
        <button
          type="button"
          {...getTabProps("postcard")}
          onClick={() => setLens("postcard")}
          className={cn(
            "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:text-sm",
            lens === "postcard"
              ? "border-daydream bg-daydream text-primary-foreground shadow-xs"
              : "border-input bg-card text-foreground hover:bg-accent",
          )}
        >
          <MoonStar className="size-4" aria-hidden="true" />
          神仙湖夜色 · 声景与明信片
        </button>
      </div>

      {/* Lens 1: RPG Quest Log & Stamina */}
      {lens === "rpg" && (
        <div
          {...getPanelProps("rpg")}
          className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]"
        >
          {/* Stamina Curve + Buffs */}
          <div className="grid content-start gap-4">
            <div className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-semibold">每日精力槽 (HP)</h3>
                <span className="rounded-full bg-daydream-soft px-2.5 py-0.5 text-xs font-semibold tabular-nums text-daydream-foreground">
                  周均精力 {rpg.averageStamina}%
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                根据早八晨雾、连堂密度、午间干饭时间与整日留白动态演算。
              </p>

              <div className="mt-4 grid gap-3">
                {rpg.daily.map((day) => (
                  <div key={day.day} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-foreground">
                        {day.label}
                        <span className="ml-1.5 text-muted-foreground">
                          {day.classCount === 0 ? "无课" : `${day.classCount} 节`}
                        </span>
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {day.status} · {day.stamina}%
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`${day.label}精力值`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={day.stamina}
                      aria-valuetext={`${day.label}精力 ${day.stamina}%，${day.status}`}
                      className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
                    >
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-300",
                          day.stamina >= 75
                            ? "bg-primary"
                            : day.stamina >= 50
                              ? "bg-daydream"
                              : "bg-caution",
                        )}
                        style={{ width: `${day.stamina}%` }}
                      />
                    </div>
                    {day.modifiers.length > 0 && (
                      <p className="text-[11px] text-muted-foreground">
                        {day.modifiers.join(" · ")}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
              <div className="flex items-center gap-1.5">
                <Shield className="size-4 text-daydream" aria-hidden="true" />
                <h3 className="font-display text-base font-semibold">本周状态词条</h3>
              </div>
              {rpg.modifiers.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  加入课程后，这里会为你解锁专属的学期 Buff 与 Debuff 词条。
                </p>
              ) : (
                <ul className="mt-3 grid gap-2">
                  {rpg.modifiers.map((mod) => (
                    <li
                      key={mod.id}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-xs",
                        mod.tone === "buff" &&
                          "border-primary/25 bg-accent/60 text-accent-foreground",
                        mod.tone === "debuff" &&
                          "border-caution/30 bg-caution-soft text-caution-foreground",
                        mod.tone === "neutral" &&
                          "border-daydream/25 bg-daydream-soft text-daydream-foreground",
                      )}
                    >
                      <p className="font-semibold">{mod.name}</p>
                      <p className="mt-0.5 opacity-90">{mod.effect}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Interactive Quest Log */}
          <div className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div>
                <h3 className="font-display text-base font-semibold">本周冒险任务日志</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  勾选已征服的课程副本，实时累积本周冒险者经验值（自动本地保存）。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="text-right">
                  <p className="text-xs font-semibold text-daydream-foreground">
                    Lv.{adventurerLevel} 龙大旅人
                  </p>
                  <p className="text-[11px] tabular-nums text-muted-foreground">
                    {earnedXp} / {rpg.totalXp} XP
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={completedActiveCount === 0}
                  onClick={handleResetQuests}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <RotateCcw className="size-3" aria-hidden="true" />
                  重置进度
                </Button>
              </div>
            </div>

            <div
              role="progressbar"
              aria-label="本周任务经验值进度"
              aria-valuemin={0}
              aria-valuemax={Math.max(1, rpg.totalXp)}
              aria-valuenow={earnedXp}
              aria-valuetext={`已获得 ${earnedXp} / ${rpg.totalXp} 经验值`}
              className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-daydream transition-all duration-300"
                style={{ width: `${xpPercent}%` }}
              />
            </div>

            {rpg.quests.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-border bg-muted/30 p-6 text-center">
                <p className="text-sm text-muted-foreground">
                  任务面板空空如也——先载入示例课表或在排课表里添加课程吧。
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onLoadExample}
                  className="mt-3 gap-1.5"
                >
                  <Wand2 className="size-3.5" aria-hidden="true" />
                  载入示例课表
                </Button>
              </div>
            ) : (
              <ul className="mt-4 grid gap-2.5">
                {rpg.quests.map((quest) => {
                  const done = completedQuestIds.has(quest.id);
                  return (
                    <li
                      key={quest.id}
                      className={cn(
                        "rounded-xl border p-3.5 transition-colors",
                        done
                          ? "border-daydream/40 bg-daydream-soft/60"
                          : "border-border bg-background/60",
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-daydream/15 px-1.5 py-0.5 text-[10px] font-semibold text-daydream-foreground">
                              {quest.questType}
                            </span>
                            <h4 className="font-semibold tabular-nums text-foreground">
                              {quest.code}
                            </h4>
                            <span className="text-xs text-muted-foreground">
                              {"★".repeat(quest.difficulty)}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-xs font-medium text-foreground/90">
                            {quest.courseName}
                          </p>
                          <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                            {quest.scheduleSummary}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">{quest.flavor}</p>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <span className="text-xs font-semibold tabular-nums text-daydream-foreground">
                            +{quest.xp} XP
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant={done ? "default" : "outline"}
                            aria-pressed={done}
                            onClick={() => toggleQuest(quest.id, quest.code, quest.xp)}
                            className="h-7 gap-1 px-2.5 text-xs"
                          >
                            {done && <Check className="size-3" aria-hidden="true" />}
                            {done ? "已打卡" : "完成打卡"}
                          </Button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Lens 2: Serendipity & Friend Coffee Finder */}
      {lens === "serendipity" && (
        <div
          {...getPanelProps("serendipity")}
          className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"
        >
          {/* Personal Campus Pocket-Time Windows */}
          <div className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
            <div className="flex items-center gap-1.5">
              <Compass className="size-4 text-daydream" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold">你的校园留白雷达</h3>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              自动扫描课间 30 分钟以上的空窗与神仙空日，把空白格子变成值得期待的校园小确幸。
            </p>

            <ul className="mt-4 grid gap-2.5">
              {serendipityWindows.map((win) => (
                <li key={win.id} className="rounded-xl border border-border bg-background/60 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-daydream-soft px-2 py-0.5 text-xs font-semibold text-daydream-foreground">
                        {dayLabel(win.day)}
                      </span>
                      <span className="text-xs font-semibold tabular-nums text-foreground">
                        {win.isFullDay ? "全天留白" : formatRange(win.start, win.end)}
                      </span>
                    </div>
                    <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {win.vibeTag}
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-medium text-foreground">推荐坐标：{win.spot}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {win.activity}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          {/* Friend Serendipity Matcher */}
          <div className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
            <div className="flex items-center gap-1.5">
              <Users className="size-4 text-daydream" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold">好友课表偶遇雷达</h3>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              粘贴朋友的课表分享链接（或召唤一位平行宇宙搭子），一键找出你们在校园里同时有空的咖啡与干饭窗口！
            </p>

            <div className="mt-3.5 space-y-2.5">
              <FormField label="好友的分享链接" error={friendError}>
                {(controlProps) => (
                  <div className="flex gap-2">
                    <input
                      {...controlProps}
                      type="text"
                      value={friendInput}
                      onChange={(e) => {
                        setFriendInput(e.target.value);
                        if (activeFriendPresetId !== null) setActiveFriendPresetId(null);
                        if (friendError) setFriendError(null);
                      }}
                      placeholder="粘贴好友的分享链接（支持 ?plan=... 或 ?s=...）"
                      className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <Button type="button" size="sm" onClick={handleApplyFriendLink}>
                      比对空窗
                    </Button>
                  </div>
                )}
              </FormField>

              <div className="space-y-1.5 pt-1">
                <p className="text-xs text-muted-foreground">或者试试召唤一位平行宇宙搭子：</p>
                <div className="grid gap-2">
                  {FRIEND_PRESETS.map((preset) => {
                    const active = activeFriendPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleSelectFriendPreset(preset.id)}
                        className={cn(
                          "cursor-pointer rounded-lg border p-2.5 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "border-daydream bg-daydream-soft text-daydream-foreground"
                            : "border-input bg-background/60 text-foreground hover:bg-accent/50",
                        )}
                      >
                        <p className="text-xs font-semibold">{preset.name}</p>
                        <p className="mt-0.5 text-[11px] opacity-80">{preset.tagline}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {sharedWindows && (
              <div className="mt-4 border-t border-border pt-4">
                <p className="text-xs font-semibold text-foreground">
                  共同偶遇窗口：共找到 {sharedWindows.length} 个（≥45 分钟）
                </p>
                {sharedWindows.length === 0 ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    你们的时间线完美错开，只能相约周末神仙湖见啦！
                  </p>
                ) : (
                  <ul className="mt-2.5 grid max-h-72 gap-2 overflow-y-auto pr-1">
                    {sharedWindows.slice(0, 8).map((win) => (
                      <li
                        key={win.id}
                        className="rounded-lg border border-daydream/25 bg-daydream-soft/50 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-daydream-foreground">
                            {dayLabel(win.day)}{" "}
                            {win.isFullDay ? "全天同空" : formatRange(win.start, win.end)}
                          </span>
                          <span className="text-[11px] text-muted-foreground">{win.vibeTag}</span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{win.spot}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Lens 3: Late-Night Soundscape & Time-Traveler's Postcard */}
      {lens === "postcard" && (
        <div
          {...getPanelProps("postcard")}
          className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]"
        >
          {/* Campus Ambient Soundscape */}
          <div className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Headphones className="size-4 text-daydream" aria-hidden="true" />
                <h3 className="font-display text-base font-semibold">神仙湖校园声景台</h3>
              </div>
              {activeMood && isSoundscapePlaying ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-daydream-soft px-2 py-0.5 text-[11px] font-medium text-daydream-foreground">
                  <Volume2 className="size-3" aria-hidden="true" />
                  播放中
                </span>
              ) : activeMood ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-daydream/30 bg-background px-2 py-0.5 text-[11px] font-medium text-daydream-foreground">
                  <VolumeX className="size-3" aria-hidden="true" />
                  已暂停
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                  <VolumeX className="size-3" aria-hidden="true" />
                  已静音
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              使用浏览器原生 <span lang="en">Web Audio</span>{" "}
              实时合成柔和白噪音，零外链流量消耗，边排课边听大运晚风。
            </p>

            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {SOUNDSCAPE_PRESETS.map((preset) => {
                const playing = activeMood === preset.id && isSoundscapePlaying;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={playing}
                    onClick={() => handleToggleMood(preset.id, preset.title)}
                    className={cn(
                      "cursor-pointer rounded-xl border p-3 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      playing
                        ? "border-daydream bg-daydream-soft text-daydream-foreground shadow-xs"
                        : "border-input bg-background/60 text-foreground hover:bg-accent/50",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{preset.title}</span>
                      <span className="text-[10px] opacity-75">
                        {playing ? "点击暂停" : preset.spot}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed opacity-85">{preset.subtitle}</p>
                  </button>
                );
              })}
            </div>

            <label className="mt-4 flex items-center gap-3 text-xs text-muted-foreground">
              <span className="shrink-0 font-medium text-foreground">声景音量</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(volume * 100)}
                onChange={(e) => handleVolumeChange(Number(e.target.value) / 100)}
                aria-label="声景音量"
                className="h-2 flex-1 cursor-pointer accent-daydream"
              />
              <span className="w-9 text-right tabular-nums">{Math.round(volume * 100)}%</span>
            </label>
          </div>

          {/* Time-Traveler's Postcard */}
          <div className="rounded-xl border border-daydream/30 bg-card p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div>
                <h3 className="font-display text-base font-semibold">时间旅行明信片</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  把此刻的平行学期封存成一封信，或保存为神仙湖暮色插画明信片分享给朋友。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={downloadingPostcard}
                  onClick={() => void handleDownloadPostcardPng()}
                  className="gap-1.5 bg-daydream text-primary-foreground hover:bg-daydream/90"
                >
                  {savedPostcardPng ? (
                    <Check className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Download className="size-3.5" aria-hidden="true" />
                  )}
                  {savedPostcardPng ? "已保存图片" : "保存明信片图片 (PNG)"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleCopyPostcard()}
                  className="gap-1.5"
                >
                  {copiedPostcard ? (
                    <Check className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3.5" aria-hidden="true" />
                  )}
                  {copiedPostcard ? "已复制明信片" : "复制明信片"}
                </Button>
              </div>
            </div>

            <pre
              data-testid="daydream-postcard"
              className="mt-4 whitespace-pre-wrap break-words rounded-xl border border-daydream/20 bg-daydream-soft/45 p-3.5 font-sans text-xs leading-relaxed text-foreground sm:p-4 sm:text-sm"
            >
              {postcardText}
            </pre>
          </div>
        </div>
      )}
    </section>
  );
});
