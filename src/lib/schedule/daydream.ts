import { safeJsonParse, sanitizeSearchParam, stripDangerousKeys } from "@/lib/security";

import { decodeSharePlan, extractShareTokenFromUrl } from "./shareLink";
import { DAYS, DAY_END, DAY_START, dayLabel, formatRange } from "./time";
import type { Block, Course, PlanState, SectionType, TermFilter, TimeInterval } from "./types";
import { decodeState, type PlanSearch } from "./url-state";

export const DAYDREAM_QUESTS_STORAGE_KEY = "cuhksz-timetable:daydream-quests:v1";

export interface QuestStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const MAX_QUEST_BUCKETS = 50;
const MAX_QUESTS_PER_BUCKET = 200;

function getBrowserQuestStorage(): QuestStorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Produces a clean storage bucket key scoped to a specific schedule and term filter. */
export function questProgressBucketKey(scheduleId: string, term: TermFilter): string {
  const normalizedId = scheduleId.trim().slice(0, 80) || "default";
  return `${normalizedId}::${term}`;
}

function readQuestStore(storage: QuestStorageLike | null): Record<string, string[]> {
  if (!storage) return {};
  let raw: string | null = null;
  try {
    raw = storage.getItem(DAYDREAM_QUESTS_STORAGE_KEY);
  } catch {
    return {};
  }
  if (!raw) return {};
  const parsed = safeJsonParse<unknown>(raw, { maxBytes: 128 * 1024 });
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const cleaned = stripDangerousKeys(parsed) as Record<string, unknown>;
  const result: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(cleaned)) {
    if (!Array.isArray(value)) continue;
    const ids = Array.from(
      new Set(
        value
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .slice(0, MAX_QUESTS_PER_BUCKET),
      ),
    );
    if (ids.length > 0) {
      result[key] = ids;
    }
  }
  return result;
}

function writeQuestStore(
  store: Record<string, string[]>,
  storage: QuestStorageLike | null,
): boolean {
  if (!storage) return false;
  const entries = Object.entries(store).slice(-MAX_QUEST_BUCKETS);
  const bounded = Object.fromEntries(entries);
  try {
    storage.setItem(DAYDREAM_QUESTS_STORAGE_KEY, JSON.stringify(bounded));
    return true;
  } catch {
    return false;
  }
}

/** Loads persisted completed RPG quest IDs for a given schedule and term, with safe fallback. */
export function loadCompletedQuestIds(
  scheduleId: string,
  term: TermFilter,
  storage: QuestStorageLike | null = getBrowserQuestStorage(),
): ReadonlySet<string> {
  const store = readQuestStore(storage);
  const bucket = store[questProgressBucketKey(scheduleId, term)];
  return new Set(bucket ?? []);
}

/** Saves completed RPG quest IDs for a given schedule and term into localStorage safely. */
export function saveCompletedQuestIds(
  scheduleId: string,
  term: TermFilter,
  questIds: ReadonlySet<string>,
  storage: QuestStorageLike | null = getBrowserQuestStorage(),
): boolean {
  if (!storage) return false;
  const store = readQuestStore(storage);
  const key = questProgressBucketKey(scheduleId, term);
  const validIds = Array.from(questIds)
    .filter((id) => typeof id === "string" && id.trim().length > 0)
    .slice(0, MAX_QUESTS_PER_BUCKET);
  if (validIds.length === 0) {
    delete store[key];
  } else {
    store[key] = validIds;
  }
  return writeQuestStore(store, storage);
}

/** Clears completed RPG quest IDs for a given schedule and term. */
export function clearCompletedQuestIds(
  scheduleId: string,
  term: TermFilter,
  storage: QuestStorageLike | null = getBrowserQuestStorage(),
): boolean {
  return saveCompletedQuestIds(scheduleId, term, new Set(), storage);
}

/** Clears completed RPG quest IDs across all terms for a schedule ID (e.g. when creating a new plan). */
export function clearAllCompletedQuestIdsForSchedule(
  scheduleId: string,
  storage: QuestStorageLike | null = getBrowserQuestStorage(),
): boolean {
  if (!storage) return false;
  const store = readQuestStore(storage);
  const prefix = `${scheduleId.trim().slice(0, 80) || "default"}::`;
  let changed = false;
  for (const key of Object.keys(store)) {
    if (key.startsWith(prefix)) {
      delete store[key];
      changed = true;
    }
  }
  return changed ? writeQuestStore(store, storage) : true;
}

export type DaydreamTone = "buff" | "debuff" | "neutral";

export interface SemesterPersona {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  poem: readonly [string, string];
  campusCoordinate: string;
  stats: {
    courseCount: number;
    credits: number;
    weeklyHours: number;
    earlyMorningCount: number;
    eveningCount: number;
    freeDays: number[];
    busiestDay: number | null;
    earliestStart: number | null;
    latestEnd: number | null;
    schools: string[];
  };
}

export interface DailyStamina {
  day: number;
  label: string;
  stamina: number;
  classMinutes: number;
  classCount: number;
  status: string;
  modifiers: string[];
}

export interface RpgModifier {
  id: string;
  name: string;
  effect: string;
  tone: DaydreamTone;
}

export interface RpgQuest {
  id: string;
  code: string;
  courseName: string;
  questType: string;
  sectionType: SectionType | "CUSTOM";
  xp: number;
  difficulty: 1 | 2 | 3;
  scheduleSummary: string;
  flavor: string;
}

export interface RpgWeek {
  daily: DailyStamina[];
  averageStamina: number;
  modifiers: RpgModifier[];
  quests: RpgQuest[];
  totalXp: number;
}

export interface SerendipityWindow {
  id: string;
  day: number;
  start: number;
  end: number;
  durationMinutes: number;
  isFullDay: boolean;
  spot: string;
  activity: string;
  vibeTag: string;
}

export interface FriendPreset {
  id: string;
  name: string;
  tagline: string;
  codes: readonly string[];
}

export const FRIEND_PRESETS: readonly FriendPreset[] = [
  {
    id: "stargazer",
    name: "神仙湖观星搭子 · 阿澈",
    tagline: "数理 + 金融混搭，爱在下午三点溜去下园喝拿铁",
    codes: ["STA2001", "FIN2010", "MAT1001"],
  },
  {
    id: "night-owl",
    name: "图书馆夜读搭子 · 晓禾",
    tagline: "早八免疫体质，常驻图书馆 4F 靠窗位与上园咖啡馆",
    codes: ["CSC1001", "DDA2001", "ECO2011"],
  },
];

const EARLY_THRESHOLD = 9 * 60; // 9:00
const EVENING_THRESHOLD = 18 * 60; // 18:00
const MIN_GAP_MINUTES = 30;
const LUNCH_START = 11 * 60 + 30;
const LUNCH_END = 14 * 60;

/** Merges overlapping or contiguous half-open intervals [start, end) into sorted disjoint intervals. */
export function mergeIntervals(intervals: readonly TimeInterval[]): TimeInterval[] {
  const valid = intervals
    .filter((iv) => iv.end > iv.start)
    .map((iv) => ({ start: iv.start, end: iv.end }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: { start: number; end: number }[] = [];
  for (const iv of valid) {
    const last = merged[merged.length - 1];
    if (last && iv.start <= last.end) {
      last.end = Math.max(last.end, iv.end);
    } else {
      merged.push({ start: iv.start, end: iv.end });
    }
  }
  return merged;
}

/** Computes free intervals within [windowStart, windowEnd) given occupied intervals. */
export function computeFreeIntervals(
  occupied: readonly TimeInterval[],
  windowStart = DAY_START,
  windowEnd = DAY_END,
): TimeInterval[] {
  const clamped = occupied
    .map((iv) => ({
      start: Math.max(windowStart, iv.start),
      end: Math.min(windowEnd, iv.end),
    }))
    .filter((iv) => iv.end > iv.start);

  const merged = mergeIntervals(clamped);
  const free: TimeInterval[] = [];
  let cursor = windowStart;
  for (const iv of merged) {
    if (iv.start > cursor) {
      free.push({ start: cursor, end: iv.start });
    }
    cursor = Math.max(cursor, iv.end);
  }
  if (cursor < windowEnd) {
    free.push({ start: cursor, end: windowEnd });
  }
  return free;
}

/** Intersects two sorted lists of disjoint intervals. */
export function intersectIntervals(
  a: readonly TimeInterval[],
  b: readonly TimeInterval[],
): TimeInterval[] {
  const result: TimeInterval[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const ia = a[i]!;
    const ib = b[j]!;
    const start = Math.max(ia.start, ib.start);
    const end = Math.min(ia.end, ib.end);
    if (end > start) {
      result.push({ start, end });
    }
    if (ia.end < ib.end) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return result;
}

function blocksByDay(blocks: readonly Block[]): Map<number, Block[]> {
  const map = new Map<number, Block[]>();
  for (const day of DAYS) map.set(day, []);
  for (const block of blocks) {
    if (block.end <= block.start) continue;
    const list = map.get(block.day);
    if (list) list.push(block);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.start - b.start || a.end - b.end);
  }
  return map;
}

function pickCampusSuggestion(
  start: number,
  end: number,
  isFullDay: boolean,
): { spot: string; activity: string; vibeTag: string } {
  const duration = end - start;
  if (isFullDay) {
    return {
      spot: "神仙湖畔 · 或乘 14 号线去市区",
      activity: "整日留白：睡到自然醒，去神仙湖喂黑天鹅、逛美术馆，或窝在书院自习室慢读一本闲书。",
      vibeTag: "神仙空日",
    };
  }
  if (start >= 17 * 60 + 30) {
    return {
      spot: "神仙湖栈道 · 上园操场",
      activity: "落日与晚风时段：沿着神仙湖看晚霞，或去上园慢跑吹风、给大脑一键清缓存。",
      vibeTag: "日落漫步",
    };
  }
  if (start < LUNCH_END && end > LUNCH_START && duration >= 50) {
    return {
      spot: "学勤 / 逸夫 / 乐天食堂 · 潘多拉广场",
      activity: "黄金干饭空窗：避开高峰排个慢悠悠的午饭局，饭后顺手带一杯冰美式回教学楼。",
      vibeTag: "干饭偶遇",
    };
  }
  if (duration >= 120) {
    return {
      spot: "大学图书馆 4F 窗边 · 下园咖啡馆",
      activity: "长段沉浸留白：足够完成一次深度阅读、刷完一份作业，或和朋友约一场不赶时间的长聊。",
      vibeTag: "深度留白",
    };
  }
  if (duration >= 60) {
    return {
      spot: "道远楼中庭 · 星巴克 / 瑞幸",
      activity: "恰到好处的 1 小时微度假：买杯热拿铁晒晒大运的太阳，顺便消化上一节课的笔记。",
      vibeTag: "咖啡充电",
    };
  }
  return {
    spot: "教学楼连廊 · 书院露台",
    activity: "口袋时光：在两节课之间喘口气、回几条消息、看看窗外的龙岗云朵。",
    vibeTag: "口袋喘息",
  };
}

/** Analyzes the current schedule to produce a parallel-universe student persona and stats. */
export function analyzeSemesterPersona(
  blocks: readonly Block[],
  courseByCode: ReadonlyMap<string, Course>,
  credits: number,
  conflictCount: number,
): SemesterPersona {
  const uniqueCodes = Array.from(new Set(blocks.map((b) => b.code)));
  const schools = Array.from(
    new Set(
      uniqueCodes
        .map((code) => courseByCode.get(code)?.school)
        .filter((school): school is string => Boolean(school)),
    ),
  );

  if (blocks.length === 0) {
    return {
      id: "blank-universe",
      title: "空白宇宙的观测者",
      subtitle: "这一周的时间轴尚未落笔，每一格空位都在等你开启一条平行时间线。",
      badge: "等待观测",
      poem: ["神仙湖畔风初起，未填课表万般期。", "待君落子排星阵，再赴大运好光阴。"],
      campusCoordinate: "神仙湖 · 未命名时间线",
      stats: {
        courseCount: 0,
        credits,
        weeklyHours: 0,
        earlyMorningCount: 0,
        eveningCount: 0,
        freeDays: [...DAYS],
        busiestDay: null,
        earliestStart: null,
        latestEnd: null,
        schools,
      },
    };
  }

  const byDay = blocksByDay(blocks);
  let totalMinutes = 0;
  let earlyMorningCount = 0;
  let eveningCount = 0;
  let earliestStart: number | null = null;
  let latestEnd: number | null = null;
  let busiestDay: number | null = null;
  let maxDayMinutes = -1;
  const freeDays: number[] = [];

  for (const day of DAYS) {
    const dayBlocks = byDay.get(day) ?? [];
    if (dayBlocks.length === 0) {
      freeDays.push(day);
      continue;
    }
    const merged = mergeIntervals(dayBlocks);
    const dayMinutes = merged.reduce((sum, iv) => sum + (iv.end - iv.start), 0);
    totalMinutes += dayMinutes;
    if (dayMinutes > maxDayMinutes) {
      maxDayMinutes = dayMinutes;
      busiestDay = day;
    }
    const firstStart = dayBlocks[0]!.start;
    const lastEnd = Math.max(...dayBlocks.map((b) => b.end));
    if (earliestStart === null || firstStart < earliestStart) earliestStart = firstStart;
    if (latestEnd === null || lastEnd > latestEnd) latestEnd = lastEnd;
    if (firstStart < EARLY_THRESHOLD) earlyMorningCount += 1;
    if (lastEnd > EVENING_THRESHOLD) eveningCount += 1;
  }

  const weeklyHours = Math.round((totalMinutes / 60) * 10) / 10;

  if (conflictCount > 0) {
    return {
      id: "quantum-scholar",
      title: "量子叠加态时间旅人",
      subtitle: `你在本周触发了 ${conflictCount} 处时空重叠——唯有掌握影分身术的平行宇宙学者才能同时打卡两间教室。`,
      badge: "时空裂隙",
      poem: ["一纸课表分双影，道远诚道两头忙。", "待把冲突轻化解，时空重归旧晴朗。"],
      campusCoordinate: "道远楼 × 诚道楼 · 量子纠缠点",
      stats: {
        courseCount: uniqueCodes.length,
        credits,
        weeklyHours,
        earlyMorningCount,
        eveningCount,
        freeDays,
        busiestDay,
        earliestStart,
        latestEnd,
        schools,
      },
    };
  }

  if (credits >= 18) {
    return {
      id: "supernova",
      title: "满学分超新星宗师",
      subtitle: `${credits} 学分高能运转！你的课表密度足以点亮整个大运片区的深夜灯火。`,
      badge: "高能修仙",
      poem: ["满纸星河十八分，图书馆里月如银。", "莫忘湖畔偷闲刻，留得清风伴卷云。"],
      campusCoordinate: "大学图书馆 5F · 恒星核心区",
      stats: {
        courseCount: uniqueCodes.length,
        credits,
        weeklyHours,
        earlyMorningCount,
        eveningCount,
        freeDays,
        busiestDay,
        earliestStart,
        latestEnd,
        schools,
      },
    };
  }

  if (earlyMorningCount >= 3) {
    return {
      id: "dawn-knight",
      title: "晨雾破晓 · 早八剑客",
      subtitle: `每周 ${earlyMorningCount} 次迎着大运晨雾出征，你是咖啡机最早唤醒的校园守望者。`,
      badge: "早八抗性",
      poem: ["八点半钟晨雾轻，手握美式赴前程。", "待到午后云开处，笑看书山第一峰。"],
      campusCoordinate: "上园巴士站 · 08:15 晨光站台",
      stats: {
        courseCount: uniqueCodes.length,
        credits,
        weeklyHours,
        earlyMorningCount,
        eveningCount,
        freeDays,
        busiestDay,
        earliestStart,
        latestEnd,
        schools,
      },
    };
  }

  if (schools.length >= 3) {
    return {
      id: "alchemist",
      title: "跨院炼金术士",
      subtitle: `足迹横跨 ${schools.join(" / ")} 共 ${schools.length} 个学院，把不同学科的灵感熔成自己的独门配方。`,
      badge: "跨界通才",
      poem: ["数理人文共一炉，穿楼越院识新途。", "不拘一格求真趣，满园春色入画图。"],
      campusCoordinate: "中央大道 · 多维学科交汇口",
      stats: {
        courseCount: uniqueCodes.length,
        credits,
        weeklyHours,
        earlyMorningCount,
        eveningCount,
        freeDays,
        busiestDay,
        earliestStart,
        latestEnd,
        schools,
      },
    };
  }

  if (eveningCount >= 2 && earlyMorningCount === 0) {
    return {
      id: "night-owl",
      title: "神仙湖星空夜读客",
      subtitle: "优雅避开所有早八，把最清醒的灵感留给暮色与路灯亮起之后的校园。",
      badge: "夜色灵感",
      poem: ["晨光高卧听风眠，暮色微醺入讲筵。", "夜半归途星满袖，神仙湖上月正圆。"],
      campusCoordinate: "神仙湖夜色栈道 · 19:30",
      stats: {
        courseCount: uniqueCodes.length,
        credits,
        weeklyHours,
        earlyMorningCount,
        eveningCount,
        freeDays,
        busiestDay,
        earliestStart,
        latestEnd,
        schools,
      },
    };
  }

  if (freeDays.length >= 2) {
    return {
      id: "cloud-wanderer",
      title: "松弛感 · 云端漫游者",
      subtitle: `每周手握 ${freeDays.length} 天整日留白，把大学生活过成有呼吸感的散文诗。`,
      badge: "留白大师",
      poem: ["半周问学半周闲，咖啡书香两相欢。", "自在穿行龙大路，一池鹅影照流年。"],
      campusCoordinate: "博雅草坪 · 午后斜阳位",
      stats: {
        courseCount: uniqueCodes.length,
        credits,
        weeklyHours,
        earlyMorningCount,
        eveningCount,
        freeDays,
        busiestDay,
        earliestStart,
        latestEnd,
        schools,
      },
    };
  }

  return {
    id: "balanced-voyager",
    title: "龙大黄金节律旅人",
    subtitle: "作息错落有致，上课与留白刚好达成微妙平衡，是最令人羡慕的理想学期节奏。",
    badge: "节律平衡",
    poem: ["课表疏密正相宜，晨昏有序步从容。", "静听梧桐风过耳，一程山水一程功。"],
    campusCoordinate: "大学中心广场 · 黄金坐标",
    stats: {
      courseCount: uniqueCodes.length,
      credits,
      weeklyHours,
      earlyMorningCount,
      eveningCount,
      freeDays,
      busiestDay,
      earliestStart,
      latestEnd,
      schools,
    },
  };
}

function inferSectionType(label: string, sectionId: string): SectionType | "CUSTOM" {
  if (sectionId === "X") return "CUSTOM";
  const prefix = label.trim().split(/\s+/)[0]?.toUpperCase();
  if (
    prefix === "LEC" ||
    prefix === "TUT" ||
    prefix === "LAB" ||
    prefix === "THE" ||
    prefix === "SEM"
  ) {
    return prefix;
  }
  return "LEC";
}

function questMetaForType(type: SectionType | "CUSTOM"): { questType: string; flavor: string } {
  switch (type) {
    case "LEC":
      return { questType: "主线副本", flavor: "在大教室吸收核心知识结晶，记得抢前排黄金视野。" };
    case "TUT":
      return { questType: "小队试炼", flavor: "与助教和队友拆解谜题，刷出隐藏解题思路。" };
    case "LAB":
      return { questType: "炼金工坊", flavor: "动手实验与代码调试，亲手把理论变成现实。" };
    case "SEM":
      return { questType: "圆桌议会", flavor: "围坐思辨、观点交锋，点亮表达与洞察天赋。" };
    case "THE":
      return { questType: "秘境研习", flavor: "深入专题秘境，解锁高阶学术探索成就。" };
    case "CUSTOM":
      return { questType: "自定义支线", flavor: "由你亲手写进时间轴的专属日程冒险。" };
  }
}

/** Transforms the weekly timetable into an RPG stamina curve, buffs/debuffs, and quest log. */
export function buildRpgWeek(
  blocks: readonly Block[],
  courseByCode: ReadonlyMap<string, Course>,
  conflictCount: number,
): RpgWeek {
  const byDay = blocksByDay(blocks);
  const daily: DailyStamina[] = [];
  let earlyCount = 0;
  let eveningCount = 0;
  let marathonDays = 0;
  let freeDayCount = 0;

  for (const day of DAYS) {
    const dayBlocks = byDay.get(day) ?? [];
    const merged = mergeIntervals(dayBlocks);
    const classMinutes = merged.reduce((sum, iv) => sum + (iv.end - iv.start), 0);
    const modifiers: string[] = [];

    if (dayBlocks.length === 0) {
      freeDayCount += 1;
      daily.push({
        day,
        label: dayLabel(day),
        stamina: 100,
        classMinutes: 0,
        classCount: 0,
        status: "满血留白",
        modifiers: ["整日无课 +30 回血"],
      });
      continue;
    }

    let stamina = 96;
    const hours = classMinutes / 60;
    stamina -= Math.round(hours * 10);

    const firstStart = dayBlocks[0]!.start;
    const lastEnd = Math.max(...dayBlocks.map((b) => b.end));

    if (firstStart < EARLY_THRESHOLD) {
      earlyCount += 1;
      stamina -= 14;
      modifiers.push("早八晨雾 -14");
    }
    if (lastEnd > EVENING_THRESHOLD) {
      eveningCount += 1;
      stamina -= 8;
      modifiers.push("夜战续航 -8");
    }

    // Check for marathon stretch (>= 180 min continuous or gap <= 15 min)
    let streakStart = merged[0]!.start;
    let streakEnd = merged[0]!.end;
    let hasMarathon = false;
    for (let i = 1; i < merged.length; i += 1) {
      const curr = merged[i]!;
      if (curr.start - streakEnd <= 15) {
        streakEnd = curr.end;
      } else {
        if (streakEnd - streakStart >= 180) hasMarathon = true;
        streakStart = curr.start;
        streakEnd = curr.end;
      }
    }
    if (streakEnd - streakStart >= 180) hasMarathon = true;
    if (hasMarathon) {
      marathonDays += 1;
      stamina -= 12;
      modifiers.push("连堂铁人 -12");
    }

    // Check if lunch window has >= 50 min continuous free time
    const freeSlots = computeFreeIntervals(merged, LUNCH_START, LUNCH_END);
    const hasGoodLunch = freeSlots.some((slot) => slot.end - slot.start >= 50);
    if (hasGoodLunch) {
      stamina += 8;
      modifiers.push("干饭回血 +8");
    } else {
      stamina -= 8;
      modifiers.push("午间紧绷 -8");
    }

    stamina = Math.max(12, Math.min(100, stamina));
    const status =
      stamina >= 80
        ? "元气充沛"
        : stamina >= 60
          ? "稳健推进"
          : stamina >= 40
            ? "需要咖啡"
            : "高能预警";

    daily.push({
      day,
      label: dayLabel(day),
      stamina,
      classMinutes,
      classCount: dayBlocks.length,
      status,
      modifiers,
    });
  }

  const averageStamina =
    daily.length > 0
      ? Math.round(daily.reduce((sum, d) => sum + d.stamina, 0) / daily.length)
      : 100;

  // Build weekly Buffs & Debuffs
  const modifiers: RpgModifier[] = [];
  if (blocks.length > 0) {
    if (earlyCount === 0) {
      modifiers.push({
        id: "no-early",
        name: "自然醒祝福",
        effect: "本周零早八，早晨专注力 +15%",
        tone: "buff",
      });
    } else if (earlyCount >= 3) {
      modifiers.push({
        id: "coffee-needed",
        name: "咖啡因刚需",
        effect: `每周 ${earlyCount} 个早八，建议绑定瑞幸/星巴克常驻 buff`,
        tone: "debuff",
      });
    } else {
      modifiers.push({
        id: "dawn-warmth",
        name: "晨光热身",
        effect: `每周 ${earlyCount} 次早课，刚好够看一次大运清晨日出`,
        tone: "neutral",
      });
    }

    if (freeDayCount > 0) {
      const freeNames = daily
        .filter((d) => d.classCount === 0)
        .map((d) => d.label)
        .join("、");
      modifiers.push({
        id: "free-days",
        name: "神仙空日结界",
        effect: `${freeNames}全天无课，获得深度充电与出逃许可`,
        tone: "buff",
      });
    }

    if (marathonDays > 0) {
      modifiers.push({
        id: "marathon",
        name: "连堂耐力试炼",
        effect: `有 ${marathonDays} 天出现连续 3 小时以上高密度课程`,
        tone: "debuff",
      });
    }

    if (eveningCount > 0) {
      modifiers.push({
        id: "night-vision",
        name: "夜行猫头鹰视野",
        effect: `${eveningCount} 个晚间时段出战，回寝路上可顺便打卡神仙湖夜景`,
        tone: "neutral",
      });
    }

    const friday = daily.find((d) => d.day === 5);
    if (friday && friday.classCount === 0) {
      modifiers.push({
        id: "friday-wings",
        name: "周五提前放飞",
        effect: "周四下课即刻开启三天小长假",
        tone: "buff",
      });
    }

    if (conflictCount > 0) {
      modifiers.push({
        id: "rift",
        name: "时空裂缝警告",
        effect: `检测到 ${conflictCount} 处时间重叠，请回到排课表修复时间线`,
        tone: "debuff",
      });
    }
  }

  // Group blocks by course code to build clean weekly quests
  const grouped = new Map<string, Block[]>();
  for (const block of blocks) {
    const list = grouped.get(block.code) ?? [];
    list.push(block);
    grouped.set(block.code, list);
  }

  const quests: RpgQuest[] = Array.from(grouped.entries()).map(([code, courseBlocks]) => {
    const course = courseByCode.get(code);
    const primaryBlock = courseBlocks[0]!;
    const sectionType = inferSectionType(primaryBlock.label, primaryBlock.sectionId);
    const meta = questMetaForType(sectionType);
    const credits = course?.credits ?? 3;
    const xp = Math.max(100, Math.round(credits * 100 + courseBlocks.length * 25));
    const difficulty: 1 | 2 | 3 =
      credits >= 4 || courseBlocks.length >= 3 ? 3 : credits >= 3 ? 2 : 1;
    const summaryParts = courseBlocks
      .slice(0, 3)
      .map((b) => `${dayLabel(b.day)} ${formatRange(b.start, b.end)}`);
    const scheduleSummary =
      courseBlocks.length > 3
        ? `${summaryParts.join(" · ")} 等 ${courseBlocks.length} 节`
        : summaryParts.join(" · ");

    return {
      id: `quest-${code}`,
      code,
      courseName: course?.name ?? code,
      questType: meta.questType,
      sectionType,
      xp,
      difficulty,
      scheduleSummary,
      flavor: meta.flavor,
    };
  });

  const totalXp = quests.reduce((sum, q) => sum + q.xp, 0);

  return {
    daily,
    averageStamina,
    modifiers,
    quests,
    totalXp,
  };
}

/** Finds enjoyable campus serendipity gaps between classes and full free days. */
export function findSerendipityWindows(blocks: readonly Block[]): SerendipityWindow[] {
  const byDay = blocksByDay(blocks);
  const windows: SerendipityWindow[] = [];

  for (const day of DAYS) {
    const dayBlocks = byDay.get(day) ?? [];
    if (dayBlocks.length === 0) {
      const suggestion = pickCampusSuggestion(DAY_START, DAY_END, true);
      windows.push({
        id: `free-day-${day}`,
        day,
        start: DAY_START,
        end: DAY_END,
        durationMinutes: DAY_END - DAY_START,
        isFullDay: true,
        ...suggestion,
      });
      continue;
    }

    const merged = mergeIntervals(dayBlocks);
    // Gaps strictly between first and last class of the day
    for (let i = 0; i < merged.length - 1; i += 1) {
      const gapStart = merged[i]!.end;
      const gapEnd = merged[i + 1]!.start;
      const duration = gapEnd - gapStart;
      if (duration >= MIN_GAP_MINUTES) {
        const suggestion = pickCampusSuggestion(gapStart, gapEnd, false);
        windows.push({
          id: `gap-${day}-${gapStart}-${gapEnd}`,
          day,
          start: gapStart,
          end: gapEnd,
          durationMinutes: duration,
          isFullDay: false,
          ...suggestion,
        });
      }
    }

    // Golden sunset/evening free window if classes finish before 18:00
    const lastEnd = merged[merged.length - 1]!.end;
    if (lastEnd <= 17 * 60 + 30) {
      const sunsetStart = Math.max(lastEnd, 17 * 60 + 30);
      const sunsetEnd = 19 * 60 + 30;
      const suggestion = pickCampusSuggestion(sunsetStart, sunsetEnd, false);
      windows.push({
        id: `sunset-${day}-${sunsetStart}`,
        day,
        start: sunsetStart,
        end: sunsetEnd,
        durationMinutes: sunsetEnd - sunsetStart,
        isFullDay: false,
        ...suggestion,
      });
    }
  }

  return windows;
}

/** Computes overlapping free campus windows between the user's blocks and a friend's blocks. */
export function findFriendSerendipity(
  myBlocks: readonly Block[],
  friendBlocks: readonly Block[],
): SerendipityWindow[] {
  const myByDay = blocksByDay(myBlocks);
  const friendByDay = blocksByDay(friendBlocks);
  const shared: SerendipityWindow[] = [];

  for (const day of DAYS) {
    const myFree = computeFreeIntervals(myByDay.get(day) ?? [], 9 * 60, 21 * 60);
    const friendFree = computeFreeIntervals(friendByDay.get(day) ?? [], 9 * 60, 21 * 60);
    const overlaps = intersectIntervals(myFree, friendFree);

    for (const iv of overlaps) {
      const duration = iv.end - iv.start;
      if (duration < 45) continue;
      const isFullDay = duration >= 11 * 60;
      const suggestion = pickCampusSuggestion(iv.start, iv.end, isFullDay);
      shared.push({
        id: `shared-${day}-${iv.start}-${iv.end}`,
        day,
        start: iv.start,
        end: iv.end,
        durationMinutes: duration,
        isFullDay,
        ...suggestion,
      });
    }
  }

  return shared;
}

/**
 * Safely parses a pasted CUHKSZ-timetable share URL or query string into a PlanState.
 * Returns null if the input contains no valid schedule selection.
 */
export function parseFriendScheduleInput(
  rawInput: string,
  courseByCode: ReadonlyMap<string, Course>,
): PlanState | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let searchPart = "";
  let hashPart = "";
  const hashIndex = trimmed.indexOf("#");
  const beforeHash = hashIndex === -1 ? trimmed : trimmed.slice(0, hashIndex);
  if (hashIndex !== -1) {
    hashPart = trimmed.slice(hashIndex);
  }
  if (beforeHash.includes("?")) {
    searchPart = beforeHash.slice(beforeHash.indexOf("?"));
  } else if (beforeHash.includes("=")) {
    searchPart = `?${beforeHash}`;
  }

  const shareToken = extractShareTokenFromUrl({ search: searchPart, hash: hashPart });
  if (shareToken) {
    const shared = decodeSharePlan(shareToken, courseByCode);
    if (shared && shared.state.selections.length > 0) {
      return shared.state;
    }
  }

  const queryString = searchPart.startsWith("?") ? searchPart.slice(1) : searchPart;
  const params = new URLSearchParams(queryString);
  const search: PlanSearch = {};
  const s = sanitizeSearchParam(params.get("s"), { maxLength: 4096 });
  const o = sanitizeSearchParam(params.get("o"), {
    maxLength: 16384,
    pattern: /^[A-Za-z0-9_-]+$/,
  });
  if (s !== undefined) search.s = s;
  if (o !== undefined) search.o = o;

  if (!search.s) return null;
  const decoded = decodeState(search, courseByCode);
  return decoded.selections.length > 0 ? decoded : null;
}

/** Generates a poetic shareable Time-Traveler's Postcard for the current semester. */
export function generateTimeTravelPostcard(
  persona: SemesterPersona,
  rpg: RpgWeek,
  windows: readonly SerendipityWindow[],
  scheduleName: string,
  termLabel?: string,
): string {
  const termText = termLabel ? `${termLabel}学期` : "本学期";
  const bestWindow = windows.find((w) => !w.isFullDay) ?? windows[0];
  const windowLine = bestWindow
    ? `最珍贵的校园留白：${dayLabel(bestWindow.day)} ${bestWindow.isFullDay ? "全天" : formatRange(bestWindow.start, bestWindow.end)}（${bestWindow.spot}）`
    : "最珍贵的校园留白：课余的每一阵大运晚风";

  const hardestDay = [...rpg.daily]
    .filter((d) => d.classCount > 0)
    .sort((a, b) => a.stamina - b.stamina)[0];
  const challengeLine = hardestDay
    ? `最需要咖啡加持的一天：${hardestDay.label}（精力余量 ${hardestDay.stamina}%）`
    : "这一周还没有排满，留白即是自由";

  return [
    `✨ 致 16 周后的自己 · CUHK-Shenzhen 平行学期明信片`,
    `方案：「${scheduleName}」· ${termText}`,
    `平行人格：【${persona.title}】`,
    `时空坐标：${persona.campusCoordinate}`,
    `——`,
    `「${persona.poem[0]}`,
    `  ${persona.poem[1]}」`,
    `——`,
    `本学期已选 ${persona.stats.courseCount} 门课 · ${persona.stats.credits} 学分 · 周课时约 ${persona.stats.weeklyHours} 小时`,
    challengeLine,
    windowLine,
    `愿期末走出考场那天，神仙湖的晚风依然温柔。`,
  ].join("\n");
}
