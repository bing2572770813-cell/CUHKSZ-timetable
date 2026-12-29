import { safeJsonParse, sanitizePlainText, stripDangerousKeys } from "../security";
import { sanitizeFilenameStem, triggerBlobDownload } from "./exportHelpers";
import { loadPlansStore, parsePlansStore, savePlansStore, type PlansStore } from "./plans";
import type { StorageLike } from "./storage";
import type { CourseLookup } from "./types";

export const PLANNER_BACKUP_SCHEMA = "cuhksz-timetable-backup" as const;
export const PLANNER_BACKUP_VERSION = 1 as const;
export const DEGREE_PROGRESS_STORAGE_KEY = "cuhksz_timetable_degree_progress_v2";
export const MAX_BACKUP_BYTES = 512 * 1024;

const MAX_DEGREE_ID_LENGTH = 80;
const MAX_COMPLETED_CODES = 300;
const MAX_COURSE_CODE_LENGTH = 32;

export interface DegreeProgressBackup {
  majorId: string;
  minorId: string;
  completedCodes: string[];
}

export interface PlannerBackupV1 {
  schema: typeof PLANNER_BACKUP_SCHEMA;
  version: typeof PLANNER_BACKUP_VERSION;
  exportedAt: string;
  plansStore: PlansStore;
  degreeProgress: DegreeProgressBackup | null;
}

export interface BackupSummary {
  planCount: number;
  totalCourses: number;
  totalPersonalBlocks: number;
  hasDegreeProgress: boolean;
  completedCourseCount: number;
  droppedUnknownCourses: number;
}

export type BackupValidationResult =
  | {
      ok: true;
      backup: PlannerBackupV1;
      summary: BackupSummary;
    }
  | {
      ok: false;
      error: string;
    };

export interface RestoreBackupResult {
  ok: boolean;
  error?: string;
}

function getBrowserStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeDegreeProgressObject(
  raw: unknown,
): { ok: true; value: DegreeProgressBackup | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  if (!isPlainRecord(raw)) {
    return { ok: false, error: "修读进度数据格式无效，应为对象或 null。" };
  }

  const record = stripDangerousKeys(raw) as Record<string, unknown>;
  const rawMajorId = record["majorId"];
  const rawMinorId = record["minorId"];
  const rawCompleted = record["completedCodes"];

  if (typeof rawMajorId !== "string" || typeof rawMinorId !== "string") {
    return { ok: false, error: "修读进度缺少有效的主修或副修标识（majorId / minorId）。" };
  }

  if (!Array.isArray(rawCompleted)) {
    return { ok: false, error: "修读进度数据格式无效：completedCodes 必须为课程代码数组。" };
  }

  const majorId = sanitizePlainText(rawMajorId, MAX_DEGREE_ID_LENGTH).trim();
  const minorId = sanitizePlainText(rawMinorId, MAX_DEGREE_ID_LENGTH).trim();
  if (!majorId || !minorId) {
    return { ok: false, error: "修读进度的主修或副修标识不能为空。" };
  }

  const seen = new Set<string>();
  const completedCodes: string[] = [];
  for (const item of rawCompleted) {
    if (typeof item !== "string") {
      return { ok: false, error: "修读进度的 completedCodes 中包含非字符串项。" };
    }
    const clean = sanitizePlainText(item, MAX_COURSE_CODE_LENGTH).trim().toUpperCase();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      completedCodes.push(clean);
      if (completedCodes.length >= MAX_COMPLETED_CODES) break;
    }
  }

  return {
    ok: true,
    value: {
      majorId,
      minorId,
      completedCodes,
    },
  };
}

function readDegreeProgressFromStorage(storage: StorageLike | null): DegreeProgressBackup | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(DEGREE_PROGRESS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = safeJsonParse<unknown>(raw, { maxBytes: MAX_BACKUP_BYTES });
    const sanitized = sanitizeDegreeProgressObject(parsed);
    return sanitized.ok ? sanitized.value : null;
  } catch {
    return null;
  }
}

function countRawSelectionEntries(plansStoreRaw: Record<string, unknown>): number {
  const rawPlans = plansStoreRaw["plans"];
  if (!Array.isArray(rawPlans)) return 0;
  let total = 0;
  for (const plan of rawPlans) {
    if (!isPlainRecord(plan)) continue;
    const state = plan["state"];
    if (!isPlainRecord(state)) continue;
    const selections = state["selections"];
    if (Array.isArray(selections)) {
      total += selections.length;
    }
  }
  return total;
}

export function summarizePlannerBackup(
  backup: PlannerBackupV1,
  droppedUnknownCourses = 0,
): BackupSummary {
  let totalCourses = 0;
  let totalPersonalBlocks = 0;
  for (const plan of backup.plansStore.plans) {
    totalCourses += plan.state.selections.length;
    totalPersonalBlocks += plan.state.personalBlocks?.length ?? 0;
  }
  return {
    planCount: backup.plansStore.plans.length,
    totalCourses,
    totalPersonalBlocks,
    hasDegreeProgress: backup.degreeProgress !== null,
    completedCourseCount: backup.degreeProgress?.completedCodes.length ?? 0,
    droppedUnknownCourses: Math.max(0, droppedUnknownCourses),
  };
}

export function buildPlannerBackup(
  courses: CourseLookup,
  storage: StorageLike | null = getBrowserStorage(),
  now: number = Date.now(),
): PlannerBackupV1 {
  const plansStore = loadPlansStore(courses, storage, now);
  const degreeProgress = readDegreeProgressFromStorage(storage);
  return {
    schema: PLANNER_BACKUP_SCHEMA,
    version: PLANNER_BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    plansStore,
    degreeProgress,
  };
}

export function serializePlannerBackup(backup: PlannerBackupV1): string {
  return JSON.stringify(backup, null, 2);
}

export function buildBackupFilename(scheduleName?: string, now: number = Date.now()): string {
  const datePart = new Date(now).toISOString().slice(0, 10);
  const stem = scheduleName
    ? sanitizeFilenameStem(`${scheduleName}-backup-${datePart}`, `cuhksz-backup-${datePart}`, 60)
    : `cuhksz-timetable-backup-${datePart}`;
  return `${stem}.json`;
}

export function downloadPlannerBackupJson(
  courses: CourseLookup,
  options?: {
    scheduleName?: string;
    storage?: StorageLike | null;
    now?: number;
  },
): { filename: string; backup: PlannerBackupV1; summary: BackupSummary } {
  const now = options?.now ?? Date.now();
  const backup = buildPlannerBackup(courses, options?.storage, now);
  const filename = buildBackupFilename(options?.scheduleName, now);
  const blob = new Blob([serializePlannerBackup(backup)], {
    type: "application/json;charset=utf-8",
  });
  triggerBlobDownload(blob, filename);
  return {
    filename,
    backup,
    summary: summarizePlannerBackup(backup),
  };
}

export function validateAndParsePlannerBackup(
  raw: string,
  courses: CourseLookup,
  now: number = Date.now(),
): BackupValidationResult {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return { ok: false, error: "备份文件为空，请选择有效的 JSON 备份文件。" };
  }

  if (new TextEncoder().encode(raw).byteLength > MAX_BACKUP_BYTES) {
    return {
      ok: false,
      error: "备份文件超过 512 KB 大小限制，请检查是否选择了正确的文件。",
    };
  }

  const parsed = safeJsonParse<unknown>(raw, { maxBytes: MAX_BACKUP_BYTES });
  if (parsed === null) {
    return { ok: false, error: "无法解析 JSON 格式，请确认文件未被损坏或截断。" };
  }

  if (!isPlainRecord(parsed)) {
    return { ok: false, error: "备份文件顶层必须是 JSON 对象。" };
  }

  const record = stripDangerousKeys(parsed) as Record<string, unknown>;

  if (record["schema"] !== PLANNER_BACKUP_SCHEMA) {
    return {
      ok: false,
      error: "文件格式不匹配：仅支持本应用导出的课表 JSON 备份文件。",
    };
  }

  if (record["version"] !== PLANNER_BACKUP_VERSION) {
    return {
      ok: false,
      error: "不支持的备份版本号，请使用当前版本导出的备份文件。",
    };
  }

  const rawPlansStore = record["plansStore"];
  if (!isPlainRecord(rawPlansStore) || !Array.isArray(rawPlansStore["plans"])) {
    return { ok: false, error: "备份文件缺少有效的课表方案列表（plansStore.plans）。" };
  }

  if (rawPlansStore["plans"].length === 0) {
    return { ok: false, error: "备份文件中的课表方案列表为空，无法恢复。" };
  }

  const plansStore = parsePlansStore(JSON.stringify(rawPlansStore), courses, now);
  if (!plansStore) {
    return { ok: false, error: "课表方案数据格式无效，无法完成校验。" };
  }

  const degreeResult = sanitizeDegreeProgressObject(record["degreeProgress"]);
  if (!degreeResult.ok) {
    return { ok: false, error: degreeResult.error };
  }

  const exportedAtRaw = record["exportedAt"];
  const exportedAt =
    typeof exportedAtRaw === "string" && !Number.isNaN(Date.parse(exportedAtRaw))
      ? exportedAtRaw
      : new Date(now).toISOString();

  const backup: PlannerBackupV1 = {
    schema: PLANNER_BACKUP_SCHEMA,
    version: PLANNER_BACKUP_VERSION,
    exportedAt,
    plansStore,
    degreeProgress: degreeResult.value,
  };

  const rawSelectionCount = countRawSelectionEntries(rawPlansStore);
  const keptSelectionCount = plansStore.plans.reduce(
    (sum, plan) => sum + plan.state.selections.length,
    0,
  );
  const droppedUnknownCourses = Math.max(0, rawSelectionCount - keptSelectionCount);

  return {
    ok: true,
    backup,
    summary: summarizePlannerBackup(backup, droppedUnknownCourses),
  };
}

export function restorePlannerBackup(
  backup: PlannerBackupV1,
  storage: StorageLike | null = getBrowserStorage(),
): RestoreBackupResult {
  if (!storage) {
    return { ok: false, error: "当前环境不支持本地存储，无法恢复备份。" };
  }

  const plansSaved = savePlansStore(backup.plansStore, storage);
  if (!plansSaved) {
    return { ok: false, error: "写入浏览器本地存储失败，请检查隐私模式或存储空间。" };
  }

  if (backup.degreeProgress !== null) {
    try {
      storage.setItem(DEGREE_PROGRESS_STORAGE_KEY, JSON.stringify(backup.degreeProgress));
    } catch {
      return { ok: false, error: "课表方案已写入，但修读进度写入本地存储失败。" };
    }
  }

  return { ok: true };
}
