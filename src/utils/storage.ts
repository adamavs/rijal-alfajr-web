import {
  Ambassador,
  AttendanceRecord,
  AttendanceStatus,
  AttendanceStatusValue,
  BackupPayload,
  PrizeWinner,
  Student,
  ThemeMode,
} from '../types';
import { getTodayDate, isValidDateKey, toDateKey } from './dates';

const DATA_STORAGE_KEY = 'rijal_al_fajr_data';
const SEEDED_STORAGE_KEY = 'rijal_al_fajr_seeded';
const CLEARED_INITIAL_KEY = 'rijal_al_fajr_cleared_initial_v1';
const THEME_STORAGE_KEY = 'rijal_al_fajr_theme';
const TODAY_GROUP_PREFIX = 'rijal_al_fajr_today_group_';

export interface AppDataState {
  students: Student[];
  attendance: AttendanceRecord[];
  ambassadors: Ambassador[];
  prizeWinners?: PrizeWinner[];
}

export function createEmptyAppDataState(): AppDataState {
  return {
    students: [],
    attendance: [],
    ambassadors: [],
    prizeWinners: [],
  };
}

export function buildBackupPayload(data: AppDataState): BackupPayload {
  return {
    app: 'rijal_al_fajr',
    version: 1,
    exportedAt: Date.now(),
    students: data.students.map((s) => ({
      id: s.id,
      ...(s.uuid ? { uuid: s.uuid } : {}),
      name: s.name,
      phone: s.phone,
      note: s.note,
      ...(s.groupId ? { groupId: s.groupId } : {}),
      ...(s.pinnedSupervisorId ? { pinnedSupervisorId: s.pinnedSupervisorId } : {}),
      createdAt: s.createdAt,
      ...(typeof s.updatedAt === 'number' ? { updatedAt: s.updatedAt } : {}),
    })),
    attendance: data.attendance
      .filter(
        (a) =>
          a.status === 1 ||
          a.status === 2 ||
          a.status === 3 ||
          a.morningAdhkar === true
      )
      .map((a) => ({
        studentId: a.studentId,
        dateKey: a.dateKey,
        status: a.status,
        ...(a.morningAdhkar ? { morningAdhkar: true } : {}),
      })),
    ambassadors: (data.ambassadors ?? []).map((amb) => ({
      id: amb.id,
      name: amb.name,
      ...(typeof amb.studentId === 'number' && Number.isFinite(amb.studentId) && amb.studentId > 0
        ? { studentId: amb.studentId }
        : {}),
      count: Number.isFinite(amb.count) ? Math.max(0, Math.trunc(amb.count)) : 0,
      note: amb.note ?? '',
      createdAt: amb.createdAt,
    })),
    ...((data.prizeWinners ?? []).length > 0
      ? {
          prizeWinners: (data.prizeWinners ?? []).map((w) => ({
            id: w.id,
            studentId: w.studentId,
            studentName: w.studentName,
            dateKey: w.dateKey,
            wonAt: w.wonAt,
            ...(w.prizeNote ? { prizeNote: w.prizeNote } : {}),
          })),
        }
      : {}),
  };
}

export function loadAppData(): AppDataState {
  try {
    const emptyState = createEmptyAppDataState();
    const hasClearedInitial = localStorage.getItem(CLEARED_INITIAL_KEY) === 'true';

    if (!hasClearedInitial) {
      saveAppData(emptyState);
      localStorage.setItem(SEEDED_STORAGE_KEY, 'true');
      localStorage.setItem(CLEARED_INITIAL_KEY, 'true');
      return emptyState;
    }

    const raw = localStorage.getItem(DATA_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const validated = validateAndParseBackup(parsed);
      if (validated.ok) {
        return validated.data;
      }
    }

    return emptyState;
  } catch {
    return createEmptyAppDataState();
  }
}

export function saveAppData(data: AppDataState): void {
  try {
    const payload = buildBackupPayload(data);
    localStorage.setItem(DATA_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function loadThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return 'dark';
}

export function saveThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
}

export function loadSelectedGroupForMosque(mosqueId: string): string {
  if (!mosqueId) return 'all';
  try {
    const saved = localStorage.getItem(`${TODAY_GROUP_PREFIX}${mosqueId}`);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // ignore
  }
  return 'all';
}

export function saveSelectedGroupForMosque(mosqueId: string, groupId: string): void {
  if (!mosqueId) return;
  try {
    const clean = groupId.trim() || 'all';
    localStorage.setItem(`${TODAY_GROUP_PREFIX}${mosqueId}`, clean);
  } catch {
    // ignore
  }
}

export interface BackupParseResult {
  ok: boolean;
  data: AppDataState;
  error?: string;
}

/**
 * Strictly validates & parses an Android/Web JSON backup payload:
 * - Preserves original integer student IDs
 * - Links attendance[].studentId to valid imported student IDs
 * - Parses optional ambassadors[] and ambassadorLogs[] seamlessly (defaults to [] for legacy JSON files)
 */
export function validateAndParseBackup(raw: unknown): BackupParseResult {
  if (!raw || typeof raw !== 'object') {
    return {
      ok: false,
      data: createEmptyAppDataState(),
      error: 'صيغة ملف النسخة الاحتياطية غير صالحة.',
    };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.app !== undefined && obj.app !== 'rijal_al_fajr') {
    return {
      ok: false,
      data: createEmptyAppDataState(),
      error: 'هذا الملف لا يخص تطبيق رجال الفجر.',
    };
  }

  if (!Array.isArray(obj.students) || !Array.isArray(obj.attendance)) {
    return {
      ok: false,
      data: createEmptyAppDataState(),
      error: 'ملف النسخة الاحتياطية ناقص ولا يحتوي على قوائم الطلاب والحضور.',
    };
  }

  const studentIdSet = new Set<number>();
  const students: Student[] = [];
  const now = Date.now();

  for (const item of obj.students) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id =
      typeof rec.id === 'number' ? Math.trunc(rec.id) : Number.parseInt(String(rec.id), 10);
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!Number.isFinite(id) || id <= 0 || !name || studentIdSet.has(id)) continue;

    studentIdSet.add(id);
    const uuid = typeof rec.uuid === 'string' && rec.uuid.trim() ? rec.uuid.trim() : undefined;
    const groupId =
      typeof rec.groupId === 'string' && rec.groupId.trim() ? rec.groupId.trim() : undefined;
    const pinnedSupervisorId =
      typeof rec.pinnedSupervisorId === 'string' && rec.pinnedSupervisorId.trim()
        ? rec.pinnedSupervisorId.trim()
        : undefined;
    const updatedAt =
      typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
        ? rec.updatedAt
        : undefined;
    students.push({
      id,
      ...(uuid ? { uuid } : {}),
      name,
      phone: typeof rec.phone === 'string' ? rec.phone.trim() : '',
      note: typeof rec.note === 'string' ? rec.note.trim() : '',
      ...(groupId ? { groupId } : {}),
      ...(pinnedSupervisorId ? { pinnedSupervisorId } : {}),
      createdAt:
        typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
          ? rec.createdAt
          : now,
      ...(updatedAt !== undefined ? { updatedAt } : {}),
    });
  }

  // Deduplicate by studentId + dateKey (last valid record wins)
  const attendanceMap = new Map<string, AttendanceRecord>();
  for (const item of obj.attendance) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const studentId =
      typeof rec.studentId === 'number'
        ? Math.trunc(rec.studentId)
        : Number.parseInt(String(rec.studentId), 10);
    const dateKey = typeof rec.dateKey === 'string' ? rec.dateKey.trim() : '';
    const status = typeof rec.status === 'number' ? Math.trunc(rec.status) : Number(rec.status);

    const morningAdhkar = rec.morningAdhkar === true;
    const isRecordedStatus =
      status === AttendanceStatus.PRESENT ||
      status === AttendanceStatus.ABSENT ||
      status === AttendanceStatus.EXCUSED;

    if (!studentIdSet.has(studentId)) continue;
    if (!isValidDateKey(dateKey)) continue;
    if (!isRecordedStatus && !(status === AttendanceStatus.EMPTY && morningAdhkar)) {
      continue;
    }

    attendanceMap.set(`${studentId}::${dateKey}`, {
      studentId,
      dateKey,
      status: (isRecordedStatus ? status : AttendanceStatus.EMPTY) as AttendanceStatusValue,
      ...(morningAdhkar ? { morningAdhkar: true } : {}),
    });
  }

  // Optional legacy ambassadorLogs sum map (if importing a backup created before direct count)
  const legacyLogSumByAmbId = new Map<number, number>();
  if (Array.isArray(obj.ambassadorLogs)) {
    for (const item of obj.ambassadorLogs) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const ambassadorId =
        typeof rec.ambassadorId === 'number'
          ? Math.trunc(rec.ambassadorId)
          : Number.parseInt(String(rec.ambassadorId), 10);
      const c =
        typeof rec.count === 'number'
          ? Math.trunc(rec.count)
          : Number.parseInt(String(rec.count), 10);
      if (Number.isFinite(ambassadorId) && ambassadorId > 0 && Number.isFinite(c) && c > 0) {
        legacyLogSumByAmbId.set(ambassadorId, (legacyLogSumByAmbId.get(ambassadorId) ?? 0) + c);
      }
    }
  }

  // Optional ambassadors (defaults cleanly to [] for older JSON files)
  const ambassadorIdSet = new Set<number>();
  const ambassadors: Ambassador[] = [];
  if (Array.isArray(obj.ambassadors)) {
    for (const item of obj.ambassadors) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const id =
        typeof rec.id === 'number' ? Math.trunc(rec.id) : Number.parseInt(String(rec.id), 10);
      const name = typeof rec.name === 'string' ? rec.name.trim() : '';
      if (!Number.isFinite(id) || id <= 0 || !name || ambassadorIdSet.has(id)) continue;

      const rawStudentId =
        typeof rec.studentId === 'number'
          ? Math.trunc(rec.studentId)
          : rec.studentId !== undefined && rec.studentId !== null && rec.studentId !== ''
          ? Number.parseInt(String(rec.studentId), 10)
          : NaN;

      const hasExplicitCount = rec.count !== undefined && rec.count !== null && rec.count !== '';
      const parsedCount = hasExplicitCount
        ? typeof rec.count === 'number'
          ? Math.trunc(rec.count)
          : Number.parseInt(String(rec.count), 10)
        : legacyLogSumByAmbId.get(id) ?? 0;
      const safeCount = Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : 0;

      ambassadorIdSet.add(id);
      ambassadors.push({
        id,
        name,
        ...(Number.isFinite(rawStudentId) && rawStudentId > 0
          ? { studentId: rawStudentId }
          : {}),
        count: safeCount,
        note: typeof rec.note === 'string' ? rec.note.trim() : '',
        createdAt:
          typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
            ? rec.createdAt
            : now,
      });
    }
  }

  // Optional prize winners (defaults cleanly to [] for older JSON files)
  const winnerIdSet = new Set<string>();
  const prizeWinners: PrizeWinner[] = [];
  if (Array.isArray(obj.prizeWinners)) {
    for (const item of obj.prizeWinners) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const id = typeof rec.id === 'string' ? rec.id.trim() : '';
      const studentId =
        typeof rec.studentId === 'number'
          ? Math.trunc(rec.studentId)
          : Number.parseInt(String(rec.studentId), 10);
      const studentName = typeof rec.studentName === 'string' ? rec.studentName.trim() : '';
      const dateKey = typeof rec.dateKey === 'string' ? rec.dateKey.trim() : '';
      if (
        !id ||
        winnerIdSet.has(id) ||
        !Number.isFinite(studentId) ||
        studentId <= 0 ||
        !studentName ||
        !isValidDateKey(dateKey)
      ) {
        continue;
      }
      winnerIdSet.add(id);
      const prizeNote = typeof rec.prizeNote === 'string' ? rec.prizeNote.trim() : '';
      prizeWinners.push({
        id,
        studentId,
        studentName,
        dateKey,
        wonAt:
          typeof rec.wonAt === 'number' && Number.isFinite(rec.wonAt) ? rec.wonAt : now,
        ...(prizeNote ? { prizeNote } : {}),
      });
    }
    prizeWinners.sort((a, b) => b.wonAt - a.wonAt);
  }

  return {
    ok: true,
    data: {
      students,
      attendance: Array.from(attendanceMap.values()),
      ambassadors,
      prizeWinners,
    },
  };
}

export function exportBackupJsonFile(data: AppDataState): string {
  const payload = buildBackupPayload(data);
  const todayKey = toDateKey(getTodayDate());
  const filename = `rijal_al_fajr_backup_${todayKey}.json`;
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  triggerFileDownload(blob, filename);
  return filename;
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
