import {
  AttendanceRecord,
  AttendanceStatus,
  BackupPayload,
  RecordedStatusValue,
  Student,
  ThemeMode,
} from '../types';
import { getTodayDate, isValidDateKey, toDateKey } from './dates';

const DATA_STORAGE_KEY = 'rijal_al_fajr_data';
const SEEDED_STORAGE_KEY = 'rijal_al_fajr_seeded';
const CLEARED_INITIAL_KEY = 'rijal_al_fajr_cleared_initial_v1';
const THEME_STORAGE_KEY = 'rijal_al_fajr_theme';

export interface AppDataState {
  students: Student[];
  attendance: AttendanceRecord[];
}

export function buildBackupPayload(data: AppDataState): BackupPayload {
  return {
    app: 'rijal_al_fajr',
    version: 1,
    exportedAt: Date.now(),
    students: data.students.map((s) => ({
      id: s.id,
      name: s.name,
      phone: s.phone,
      note: s.note,
      createdAt: s.createdAt,
    })),
    attendance: data.attendance
      .filter((a) => a.status === 1 || a.status === 2 || a.status === 3)
      .map((a) => ({
        studentId: a.studentId,
        dateKey: a.dateKey,
        status: a.status,
      })),
  };
}

export function loadAppData(): AppDataState {
  try {
    const emptyState: AppDataState = { students: [], attendance: [] };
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
    return { students: [], attendance: [] };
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

export interface BackupParseResult {
  ok: boolean;
  data: AppDataState;
  error?: string;
}

/**
 * Strictly validates & parses an Android/Web JSON backup payload:
 * - Preserves original integer student IDs
 * - Links attendance[].studentId to valid imported student IDs
 * - Ignores invalid studentId, invalid dateKey, or status === 0 / out of range
 */
export function validateAndParseBackup(raw: unknown): BackupParseResult {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, data: { students: [], attendance: [] }, error: 'صيغة ملف النسخة الاحتياطية غير صالحة.' };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.app !== undefined && obj.app !== 'rijal_al_fajr') {
    return {
      ok: false,
      data: { students: [], attendance: [] },
      error: 'هذا الملف لا يخص تطبيق رجال الفجر.',
    };
  }

  if (!Array.isArray(obj.students) || !Array.isArray(obj.attendance)) {
    return {
      ok: false,
      data: { students: [], attendance: [] },
      error: 'ملف النسخة الاحتياطية ناقص ولا يحتوي على قوائم الطلاب والحضور.',
    };
  }

  const studentIdSet = new Set<number>();
  const students: Student[] = [];
  const now = Date.now();

  for (const item of obj.students) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'number' ? Math.trunc(rec.id) : Number.parseInt(String(rec.id), 10);
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!Number.isFinite(id) || id <= 0 || !name || studentIdSet.has(id)) continue;

    studentIdSet.add(id);
    students.push({
      id,
      name,
      phone: typeof rec.phone === 'string' ? rec.phone.trim() : '',
      note: typeof rec.note === 'string' ? rec.note.trim() : '',
      createdAt:
        typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
          ? rec.createdAt
          : now,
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

    if (!studentIdSet.has(studentId)) continue;
    if (!isValidDateKey(dateKey)) continue;
    if (
      status !== AttendanceStatus.PRESENT &&
      status !== AttendanceStatus.ABSENT &&
      status !== AttendanceStatus.EXCUSED
    ) {
      continue;
    }

    attendanceMap.set(`${studentId}::${dateKey}`, {
      studentId,
      dateKey,
      status: status as RecordedStatusValue,
    });
  }

  return {
    ok: true,
    data: {
      students,
      attendance: Array.from(attendanceMap.values()),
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
