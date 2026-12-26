export const AttendanceStatus = {
  EMPTY: 0,
  PRESENT: 1,
  ABSENT: 2,
  EXCUSED: 3,
} as const;

export type AttendanceStatusValue = 0 | 1 | 2 | 3;
export type RecordedStatusValue = 1 | 2 | 3;

export interface MosqueGroup {
  id: string;
  name: string;
}

export interface Student {
  id: number;
  uuid?: string;
  name: string;
  phone: string;
  note: string;
  groupId?: string;
  pinnedSupervisorId?: string;
  createdAt: number;
  updatedAt?: number;
  pendingSync?: boolean;
}

export interface AttendanceRecord {
  studentId: number;
  dateKey: string; // Gregorian "YYYY-MM-DD"
  status: AttendanceStatusValue;
  morningAdhkar?: boolean;
  updatedAt?: number;
  pendingSync?: boolean;
}

export interface Ambassador {
  id: number;
  uuid?: string;
  name: string;
  studentId?: number;
  count: number;
  note?: string;
  createdAt: number;
  updatedAt?: number;
  pendingSync?: boolean;
}

export interface PrizeWinner {
  id: string;
  studentId: number;
  studentName: string;
  dateKey: string; // Gregorian "YYYY-MM-DD"
  wonAt: number; // epoch ms
  prizeNote?: string;
  updatedAt?: number;
  pendingSync?: boolean;
}

export type SyncOpType =
  | 'upsert_student'
  | 'delete_student'
  | 'set_attendance'
  | 'set_morning_adhkar'
  | 'mark_all_present'
  | 'upsert_ambassador'
  | 'delete_ambassador'
  | 'add_prize_winner'
  | 'delete_prize_winner'
  | 'clear_prize_winners'
  | 'update_mosque_groups'
  | 'update_mosque_auto_split';

export interface SyncOutboxItem {
  opId: string;
  mosqueId: string;
  type: SyncOpType;
  entityKey: string;
  payload: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
  retryCount: number;
  lastError?: string;
  status: 'pending' | 'failed';
}

export interface SyncStatusSummary {
  pendingCount: number;
  failedCount: number;
  isSyncing: boolean;
  lastError: string | null;
}

export interface BackupPayload {
  app: 'rijal_al_fajr';
  version: 1;
  exportedAt: number;
  students: Student[];
  attendance: AttendanceRecord[];
  ambassadors?: Ambassador[];
  prizeWinners?: PrizeWinner[];
}

export interface StudentMonthStats {
  student: Student;
  present: number;
  absent: number;
  excused: number;
  recorded: number;
  commitment: number; // 0..100 integer
  currentStreak: number;
  bestStreak: number;
}

export type ActiveTab =
  | 'today'
  | 'month'
  | 'heroes'
  | 'ambassadors'
  | 'prize_wheel'
  | 'students';
export type ThemeMode = 'dark' | 'light';

export type UserRole = 'super_admin' | 'supervisor';

export interface MosqueDoc {
  id: string;
  name: string;
  supervisorEmail: string;
  supervisorPassword?: string;
  enableMorningAdhkar?: boolean;
  enablePrizeWheel?: boolean;
  enableAutoSplit?: boolean;
  supervisors?: MosqueGroup[];
  groups?: MosqueGroup[];
  createdAt: number;
  lastSyncAt: number;
}

export interface DeviceDoc {
  deviceId: string;
  deviceName: string;
  os: string;
  browser: string;
  isPwa: boolean;
  screen: string;
  status: 'active' | 'logged_out';
  firstLoginAt: number;
  lastActiveAt: number;
  forceLogout: boolean;
}

export interface MosqueAggregate {
  mosque: MosqueDoc;
  students: Student[];
  attendance: AttendanceRecord[];
  devices: DeviceDoc[];
}

export interface CachedSession {
  uid: string;
  email: string;
  role: UserRole;
  mosqueId: string | null;
  mosqueName: string | null;
  enableMorningAdhkar?: boolean;
  enablePrizeWheel?: boolean;
  enableAutoSplit?: boolean;
  supervisors?: MosqueGroup[];
  groups?: MosqueGroup[];
}
