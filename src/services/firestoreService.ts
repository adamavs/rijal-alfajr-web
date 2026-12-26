import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  DocumentData,
  QuerySnapshot,
  Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  Ambassador,
  AttendanceRecord,
  AttendanceStatus,
  AttendanceStatusValue,
  CachedSession,
  DeviceDoc,
  MosqueDoc,
  MosqueGroup,
  PrizeWinner,
  RecordedStatusValue,
  Student,
} from '../types';
import { isValidDateKey } from '../utils/dates';
import { CollectedDeviceInfo, getLocalFirstLoginAt } from '../utils/deviceInfo';
import { AppDataState, createEmptyAppDataState } from '../utils/storage';
import { clearMosqueOutbox } from '../utils/syncQueueDB';

const SESSION_STORAGE_KEY = 'rijal_al_fajr_session_v1';
const MOSQUE_CACHE_PREFIX = 'rijal_al_fajr_mosque_cache_';

// ============================================================================
// Local Session & Mosque Mirror Cache (Instant Offline Boot)
// ============================================================================

export function sanitizeMosqueGroups(raw: unknown): MosqueGroup[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: MosqueGroup[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, name });
  }
  return result;
}

export function loadCachedSession(): CachedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedSession>;
    if (!parsed || typeof parsed.email !== 'string' || !parsed.role) return null;
    return {
      uid: typeof parsed.uid === 'string' ? parsed.uid : '',
      email: parsed.email.trim().toLowerCase(),
      role: parsed.role === 'super_admin' ? 'super_admin' : 'supervisor',
      mosqueId: typeof parsed.mosqueId === 'string' ? parsed.mosqueId : null,
      mosqueName: typeof parsed.mosqueName === 'string' ? parsed.mosqueName : null,
      enableMorningAdhkar: Boolean(parsed.enableMorningAdhkar),
      enablePrizeWheel: Boolean(parsed.enablePrizeWheel),
      enableAutoSplit: Boolean(parsed.enableAutoSplit),
      supervisors: sanitizeMosqueGroups(parsed.supervisors),
      groups: sanitizeMosqueGroups(parsed.groups),
    };
  } catch {
    return null;
  }
}

export function saveCachedSession(session: CachedSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore quota issues
  }
}

export function loadMosqueLocalCache(mosqueId: string): AppDataState {
  try {
    const raw = localStorage.getItem(`${MOSQUE_CACHE_PREFIX}${mosqueId}`);
    if (!raw) return createEmptyAppDataState();
    const parsed = JSON.parse(raw) as Partial<AppDataState>;
    const rawAmbassadors = Array.isArray(parsed.ambassadors) ? parsed.ambassadors : [];
    const rawPrizeWinners = Array.isArray(parsed.prizeWinners) ? parsed.prizeWinners : [];
    return {
      students: Array.isArray(parsed.students) ? parsed.students : [],
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
      ambassadors: rawAmbassadors.map((a) => ({
        ...a,
        count:
          typeof a.count === 'number' && Number.isFinite(a.count)
            ? Math.max(0, Math.trunc(a.count))
            : 0,
      })),
      prizeWinners: rawPrizeWinners.filter(
        (w): w is PrizeWinner =>
          Boolean(w) &&
          typeof w.id === 'string' &&
          typeof w.studentName === 'string' &&
          typeof w.dateKey === 'string'
      ),
    };
  } catch {
    return createEmptyAppDataState();
  }
}

export function saveMosqueLocalCache(mosqueId: string, data: AppDataState): void {
  try {
    localStorage.setItem(`${MOSQUE_CACHE_PREFIX}${mosqueId}`, JSON.stringify(data));
  } catch {
    // ignore quota issues
  }
}

// ============================================================================
// Firestore Document Parsers
// ============================================================================

function toEpochMillis(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'toMillis' in value) {
    try {
      return (value as { toMillis: () => number }).toMillis();
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function parseMosqueDoc(id: string, data: DocumentData): MosqueDoc {
  const now = Date.now();
  return {
    id,
    name: typeof data.name === 'string' ? data.name.trim() : 'مسجد بدون اسم',
    supervisorEmail:
      typeof data.supervisorEmail === 'string' ? data.supervisorEmail.trim().toLowerCase() : '',
    supervisorPassword:
      typeof data.supervisorPassword === 'string' ? data.supervisorPassword : '',
    enableMorningAdhkar: Boolean(data.enableMorningAdhkar),
    enablePrizeWheel: Boolean(data.enablePrizeWheel),
    enableAutoSplit: Boolean(data.enableAutoSplit),
    supervisors: sanitizeMosqueGroups(data.supervisors),
    groups: sanitizeMosqueGroups(data.groups),
    createdAt: toEpochMillis(data.createdAt, now),
    lastSyncAt: toEpochMillis(data.lastSyncAt, toEpochMillis(data.createdAt, now)),
  };
}

export function parseStudentsSnapshot(snap: QuerySnapshot<DocumentData>): Student[] {
  const list: Student[] = [];
  for (const d of snap.docs) {
    const raw = d.data();
    const numericId =
      typeof raw.id === 'number' && Number.isFinite(raw.id)
        ? Math.trunc(raw.id)
        : Number.parseInt(d.id, 10);
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!Number.isFinite(numericId) || numericId <= 0 || !name) continue;
    const uuid = typeof raw.uuid === 'string' && raw.uuid.trim() ? raw.uuid.trim() : undefined;
    const groupId =
      typeof raw.groupId === 'string' && raw.groupId.trim() ? raw.groupId.trim() : undefined;
    const pinnedSupervisorId =
      typeof raw.pinnedSupervisorId === 'string' && raw.pinnedSupervisorId.trim()
        ? raw.pinnedSupervisorId.trim()
        : undefined;
    const createdAt = toEpochMillis(raw.createdAt, Date.now());
    const updatedAt = toEpochMillis(raw.updatedAt, createdAt);
    list.push({
      id: numericId,
      ...(uuid ? { uuid } : {}),
      name,
      phone: typeof raw.phone === 'string' ? raw.phone.trim() : '',
      note: typeof raw.note === 'string' ? raw.note.trim() : '',
      ...(groupId ? { groupId } : {}),
      ...(pinnedSupervisorId ? { pinnedSupervisorId } : {}),
      createdAt,
      updatedAt,
      pendingSync: false,
    });
  }
  list.sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);
  return list;
}

export function parseAttendanceSnapshot(snap: QuerySnapshot<DocumentData>): AttendanceRecord[] {
  const records: AttendanceRecord[] = [];
  for (const d of snap.docs) {
    const dateKey = d.id;
    if (!isValidDateKey(dateKey)) continue;
    const raw = d.data();

    // Primary layout: { dateKey, records: { [studentId]: 1|2|3 }, adhkar?: { [studentId]: true }, updatedAt }
    const mapSource: Record<string, unknown> =
      raw && typeof raw.records === 'object' && raw.records !== null
        ? (raw.records as Record<string, unknown>)
        : raw;

    const adhkarSource: Record<string, unknown> =
      raw && typeof raw.adhkar === 'object' && raw.adhkar !== null
        ? (raw.adhkar as Record<string, unknown>)
        : {};

    const statusByStudent = new Map<number, RecordedStatusValue>();
    for (const [key, val] of Object.entries(mapSource)) {
      if (key === 'dateKey' || key === 'updatedAt' || key === 'records' || key === 'adhkar') {
        continue;
      }
      const studentId = Number.parseInt(key, 10);
      const status = typeof val === 'number' ? Math.trunc(val) : Number(val);
      if (
        Number.isFinite(studentId) &&
        studentId > 0 &&
        (status === AttendanceStatus.PRESENT ||
          status === AttendanceStatus.ABSENT ||
          status === AttendanceStatus.EXCUSED)
      ) {
        statusByStudent.set(studentId, status as RecordedStatusValue);
      }
    }

    const adhkarStudents = new Set<number>();
    for (const [key, val] of Object.entries(adhkarSource)) {
      if (val !== true) continue;
      const studentId = Number.parseInt(key, 10);
      if (Number.isFinite(studentId) && studentId > 0) {
        adhkarStudents.add(studentId);
      }
    }

    const allStudentIds = new Set<number>([
      ...statusByStudent.keys(),
      ...adhkarStudents.keys(),
    ]);

    for (const studentId of allStudentIds) {
      const status = statusByStudent.get(studentId) ?? AttendanceStatus.EMPTY;
      const morningAdhkar = adhkarStudents.has(studentId);
      if (status !== AttendanceStatus.EMPTY || morningAdhkar) {
        records.push({
          studentId,
          dateKey,
          status,
          ...(morningAdhkar ? { morningAdhkar: true } : {}),
        });
      }
    }
  }
  return records;
}

export function parseAmbassadorsSnapshot(snap: QuerySnapshot<DocumentData>): Ambassador[] {
  const list: Ambassador[] = [];
  for (const d of snap.docs) {
    const raw = d.data();
    const numericId =
      typeof raw.id === 'number' && Number.isFinite(raw.id)
        ? Math.trunc(raw.id)
        : Number.parseInt(d.id, 10);
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!Number.isFinite(numericId) || numericId <= 0 || !name) continue;
    const studentId =
      typeof raw.studentId === 'number' && Number.isFinite(raw.studentId) && raw.studentId > 0
        ? Math.trunc(raw.studentId)
        : undefined;
    const rawCount =
      typeof raw.count === 'number'
        ? Math.trunc(raw.count)
        : Number.parseInt(String(raw.count ?? 0), 10);
    const count = Number.isFinite(rawCount) && rawCount > 0 ? rawCount : 0;
    const uuid = typeof raw.uuid === 'string' && raw.uuid.trim() ? raw.uuid.trim() : undefined;
    const createdAt = toEpochMillis(raw.createdAt, Date.now());
    const updatedAt = toEpochMillis(raw.updatedAt, createdAt);
    list.push({
      id: numericId,
      ...(uuid ? { uuid } : {}),
      name,
      ...(studentId !== undefined ? { studentId } : {}),
      count,
      note: typeof raw.note === 'string' ? raw.note.trim() : '',
      createdAt,
      updatedAt,
      pendingSync: false,
    });
  }
  list.sort((a, b) => a.id - b.id);
  return list;
}

export function parseDeviceDoc(id: string, raw: DocumentData): DeviceDoc {
  const now = Date.now();
  return {
    deviceId: typeof raw.deviceId === 'string' && raw.deviceId ? raw.deviceId : id,
    deviceName:
      typeof raw.deviceName === 'string' && raw.deviceName.trim()
        ? raw.deviceName.trim()
        : 'جهاز غير معروف',
    os: typeof raw.os === 'string' && raw.os.trim() ? raw.os.trim() : 'غير محدد',
    browser:
      typeof raw.browser === 'string' && raw.browser.trim() ? raw.browser.trim() : 'متصفح',
    isPwa: Boolean(raw.isPwa),
    screen: typeof raw.screen === 'string' && raw.screen.trim() ? raw.screen.trim() : '—',
    status: raw.status === 'logged_out' ? 'logged_out' : 'active',
    firstLoginAt: toEpochMillis(raw.firstLoginAt, now),
    lastActiveAt: toEpochMillis(raw.lastActiveAt, now),
    forceLogout: Boolean(raw.forceLogout),
  };
}

export function parseDevicesSnapshot(snap: QuerySnapshot<DocumentData>): DeviceDoc[] {
  const devices = snap.docs.map((d) => parseDeviceDoc(d.id, d.data()));
  devices.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  return devices;
}

// ============================================================================
// Mosque Queries & Live Subscriptions (Offline-First with Pending Writes)
// ============================================================================

export function subscribeMosqueBySupervisorEmail(
  email: string,
  onResult: (mosque: MosqueDoc | null, hasPendingWrites: boolean, fromCache: boolean) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const normalized = email.trim().toLowerCase();
  const q = query(collection(db, 'mosques'), where('supervisorEmail', '==', normalized));

  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      if (snap.empty) {
        onResult(null, snap.metadata.hasPendingWrites, snap.metadata.fromCache);
      } else {
        const first = snap.docs[0];
        onResult(
          parseMosqueDoc(first.id, first.data()),
          snap.metadata.hasPendingWrites,
          snap.metadata.fromCache
        );
      }
    },
    (error) => onError(error)
  );
}

export function subscribeAllMosques(
  onResult: (mosques: MosqueDoc[], hasPendingWrites: boolean) => void,
  onError: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'mosques'),
    { includeMetadataChanges: true },
    (snap) => {
      const list = snap.docs
        .map((d) => parseMosqueDoc(d.id, d.data()))
        .sort((a, b) => a.createdAt - b.createdAt);
      onResult(list, snap.metadata.hasPendingWrites);
    },
    (error) => onError(error)
  );
}

export function subscribeMosqueData(
  mosqueId: string,
  onStudents: (students: Student[], hasPendingWrites: boolean) => void,
  onAttendance: (attendance: AttendanceRecord[], hasPendingWrites: boolean) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const unsubStudents = onSnapshot(
    collection(db, 'mosques', mosqueId, 'students'),
    { includeMetadataChanges: true },
    (snap) => {
      onStudents(parseStudentsSnapshot(snap), snap.metadata.hasPendingWrites);
    },
    (error) => onError(error)
  );

  const unsubAttendance = onSnapshot(
    collection(db, 'mosques', mosqueId, 'attendance'),
    { includeMetadataChanges: true },
    (snap) => {
      onAttendance(parseAttendanceSnapshot(snap), snap.metadata.hasPendingWrites);
    },
    (error) => onError(error)
  );

  return () => {
    unsubStudents();
    unsubAttendance();
  };
}

export function parsePrizeWinnersSnapshot(snap: QuerySnapshot<DocumentData>): PrizeWinner[] {
  const list: PrizeWinner[] = [];
  for (const d of snap.docs) {
    const raw = d.data();
    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : d.id;
    const studentId =
      typeof raw.studentId === 'number' && Number.isFinite(raw.studentId)
        ? Math.trunc(raw.studentId)
        : Number.parseInt(String(raw.studentId ?? 0), 10);
    const studentName = typeof raw.studentName === 'string' ? raw.studentName.trim() : '';
    const dateKey = typeof raw.dateKey === 'string' ? raw.dateKey.trim() : '';
    if (!id || !studentName || !isValidDateKey(dateKey) || !Number.isFinite(studentId) || studentId <= 0) {
      continue;
    }
    const prizeNote = typeof raw.prizeNote === 'string' ? raw.prizeNote.trim() : '';
    const wonAt = toEpochMillis(raw.wonAt, Date.now());
    list.push({
      id,
      studentId,
      studentName,
      dateKey,
      wonAt,
      ...(prizeNote ? { prizeNote } : {}),
      updatedAt: toEpochMillis(raw.updatedAt, wonAt),
      pendingSync: false,
    });
  }
  list.sort((a, b) => b.wonAt - a.wonAt);
  return list;
}

export function subscribeMosqueAmbassadors(
  mosqueId: string,
  onAmbassadors: (ambassadors: Ambassador[], hasPendingWrites: boolean) => void,
  onError: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'mosques', mosqueId, 'ambassadors'),
    { includeMetadataChanges: true },
    (snap) => {
      onAmbassadors(parseAmbassadorsSnapshot(snap), snap.metadata.hasPendingWrites);
    },
    (error) => onError(error)
  );
}

export function subscribeMosquePrizeWinners(
  mosqueId: string,
  onWinners: (winners: PrizeWinner[], hasPendingWrites: boolean) => void,
  onError: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'mosques', mosqueId, 'prizeWinners'),
    { includeMetadataChanges: true },
    (snap) => {
      onWinners(parsePrizeWinnersSnapshot(snap), snap.metadata.hasPendingWrites);
    },
    (error) => onError(error)
  );
}

// ============================================================================
// Firestore Mutations (Offline-Capable — Non-Blocking Local Persistence)
// ============================================================================

async function touchMosqueLastSync(mosqueId: string): Promise<void> {
  const mosqueRef = doc(db, 'mosques', mosqueId);
  await setDoc(mosqueRef, { lastSyncAt: Date.now() }, { merge: true });
}

export async function createMosqueDocument(
  name: string,
  supervisorEmail: string,
  supervisorPassword: string
): Promise<MosqueDoc> {
  const now = Date.now();
  const normalizedEmail = supervisorEmail.trim().toLowerCase();
  const trimmedName = name.trim();
  const docRef = await addDoc(collection(db, 'mosques'), {
    name: trimmedName,
    supervisorEmail: normalizedEmail,
    supervisorPassword,
    enableMorningAdhkar: false,
    enablePrizeWheel: false,
    enableAutoSplit: false,
    supervisors: [],
    groups: [],
    createdAt: now,
    lastSyncAt: now,
  });
  return {
    id: docRef.id,
    name: trimmedName,
    supervisorEmail: normalizedEmail,
    supervisorPassword,
    enableMorningAdhkar: false,
    enablePrizeWheel: false,
    enableAutoSplit: false,
    supervisors: [],
    groups: [],
    createdAt: now,
    lastSyncAt: now,
  };
}

export async function updateMosqueDocument(
  mosqueId: string,
  updates: {
    name: string;
    supervisorEmail?: string;
    supervisorPassword?: string;
  }
): Promise<void> {
  const mosqueRef = doc(db, 'mosques', mosqueId);
  const payload: Record<string, unknown> = {
    name: updates.name.trim(),
    lastSyncAt: Date.now(),
  };
  if (updates.supervisorEmail !== undefined) {
    payload.supervisorEmail = updates.supervisorEmail.trim().toLowerCase();
  }
  if (updates.supervisorPassword !== undefined) {
    payload.supervisorPassword = updates.supervisorPassword;
  }

  const writePromise = setDoc(mosqueRef, payload, { merge: true });
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await writePromise;
  } else {
    writePromise.catch(() => {});
  }
}

export async function updateMosqueMorningAdhkar(
  mosqueId: string,
  enabled: boolean
): Promise<void> {
  const mosqueRef = doc(db, 'mosques', mosqueId);
  const writePromise = setDoc(
    mosqueRef,
    {
      enableMorningAdhkar: enabled,
      lastSyncAt: Date.now(),
    },
    { merge: true }
  );
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await writePromise;
  } else {
    writePromise.catch(() => {});
  }
}

export async function updateMosquePrizeWheel(
  mosqueId: string,
  enabled: boolean
): Promise<void> {
  const mosqueRef = doc(db, 'mosques', mosqueId);
  const writePromise = setDoc(
    mosqueRef,
    {
      enablePrizeWheel: enabled,
      lastSyncAt: Date.now(),
    },
    { merge: true }
  );
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await writePromise;
  } else {
    writePromise.catch(() => {});
  }
}

export async function updateMosqueGroupsInFirestore(
  mosqueId: string,
  groups: MosqueGroup[]
): Promise<void> {
  const mosqueRef = doc(db, 'mosques', mosqueId);
  const cleanGroups = sanitizeMosqueGroups(groups);
  await setDoc(
    mosqueRef,
    {
      groups: cleanGroups,
      lastSyncAt: Date.now(),
    },
    { merge: true }
  );
}

export async function updateMosqueAutoSplitInFirestore(
  mosqueId: string,
  enableAutoSplit: boolean,
  supervisors: MosqueGroup[]
): Promise<void> {
  const mosqueRef = doc(db, 'mosques', mosqueId);
  const cleanSupervisors = sanitizeMosqueGroups(supervisors);
  await setDoc(
    mosqueRef,
    {
      enableAutoSplit: Boolean(enableAutoSplit),
      supervisors: cleanSupervisors,
      lastSyncAt: Date.now(),
    },
    { merge: true }
  );
}

/**
 * Deletes all documents in mosques/{mosqueId}/students and mosques/{mosqueId}/attendance
 * using chunked writeBatch operations, then deletes mosques/{mosqueId} itself and local mirror.
 */
export async function deleteMosqueCompletely(mosqueId: string): Promise<void> {
  const studentsCol = collection(db, 'mosques', mosqueId, 'students');
  const attendanceCol = collection(db, 'mosques', mosqueId, 'attendance');
  const ambassadorsCol = collection(db, 'mosques', mosqueId, 'ambassadors');
  const ambassadorLogsCol = collection(db, 'mosques', mosqueId, 'ambassadorLogs');
  const prizeWinnersCol = collection(db, 'mosques', mosqueId, 'prizeWinners');
  const devicesCol = collection(db, 'mosques', mosqueId, 'devices');

  const [
    studentsSnap,
    attendanceSnap,
    ambassadorsSnap,
    ambassadorLogsSnap,
    prizeWinnersSnap,
    devicesSnap,
  ] = await Promise.all([
    getDocs(studentsCol),
    getDocs(attendanceCol),
    getDocs(ambassadorsCol),
    getDocs(ambassadorLogsCol),
    getDocs(prizeWinnersCol),
    getDocs(devicesCol),
  ]);

  const refsToDelete = [
    ...studentsSnap.docs.map((d) => d.ref),
    ...attendanceSnap.docs.map((d) => d.ref),
    ...ambassadorsSnap.docs.map((d) => d.ref),
    ...ambassadorLogsSnap.docs.map((d) => d.ref),
    ...prizeWinnersSnap.docs.map((d) => d.ref),
    ...devicesSnap.docs.map((d) => d.ref),
    doc(db, 'mosques', mosqueId),
  ];

  const CHUNK_SIZE = 400;
  for (let i = 0; i < refsToDelete.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = refsToDelete.slice(i, i + CHUNK_SIZE);
    for (const ref of slice) {
      batch.delete(ref);
    }
    const commitPromise = batch.commit();
    if (typeof navigator === 'undefined' || navigator.onLine) {
      await commitPromise;
    } else {
      commitPromise.catch(() => {});
    }
  }

  try {
    localStorage.removeItem(`${MOSQUE_CACHE_PREFIX}${mosqueId}`);
  } catch {
    // ignore storage errors
  }
  await clearMosqueOutbox(mosqueId);
}

// ============================================================================
// Device Tracking & Remote Session Control (mosques/{mosqueId}/devices/{deviceId})
// ============================================================================

export async function registerOrUpdateMosqueDevice(
  mosqueId: string,
  info: CollectedDeviceInfo,
  isFreshLogin: boolean
): Promise<void> {
  const deviceRef = doc(db, 'mosques', mosqueId, 'devices', info.deviceId);
  const now = Date.now();
  let firstLoginAt = getLocalFirstLoginAt(mosqueId);
  let docExists = false;

  try {
    const existingSnap = await getDoc(deviceRef);
    if (existingSnap.exists()) {
      docExists = true;
      const existingData = existingSnap.data();
      if (typeof existingData.firstLoginAt === 'number' && existingData.firstLoginAt > 0) {
        firstLoginAt = existingData.firstLoginAt;
      }
      // If a remote kick is already pending and this is NOT a brand new login, do not overwrite it!
      if (!isFreshLogin && existingData.forceLogout === true) {
        return;
      }
    }
  } catch {
    // Offline or unreadable cache — proceed with optimistic merge
  }

  const payload: Record<string, unknown> = {
    deviceId: info.deviceId,
    deviceName: info.deviceName,
    os: info.os,
    browser: info.browser,
    isPwa: info.isPwa,
    screen: info.screen,
    status: 'active',
    lastActiveAt: now,
  };

  if (!docExists || isFreshLogin) {
    payload.firstLoginAt = firstLoginAt;
    payload.forceLogout = false;
  }

  const writePromise = setDoc(deviceRef, payload, { merge: true });
  writePromise.catch(() => {});
}

export async function markMosqueDeviceLoggedOut(
  mosqueId: string,
  deviceId: string
): Promise<void> {
  const deviceRef = doc(db, 'mosques', mosqueId, 'devices', deviceId);
  const writePromise = setDoc(
    deviceRef,
    {
      status: 'logged_out',
      lastActiveAt: Date.now(),
    },
    { merge: true }
  );

  if (typeof navigator === 'undefined' || navigator.onLine) {
    await Promise.race([
      writePromise.catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ]);
  } else {
    writePromise.catch(() => {});
  }
}

export function subscribeSingleDevice(
  mosqueId: string,
  deviceId: string,
  onDevice: (device: DeviceDoc | null) => void
): Unsubscribe {
  const deviceRef = doc(db, 'mosques', mosqueId, 'devices', deviceId);
  return onSnapshot(
    deviceRef,
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.exists()) {
        onDevice(null);
      } else {
        onDevice(parseDeviceDoc(snap.id, snap.data()));
      }
    },
    () => {}
  );
}

export function subscribeMosqueDevices(
  mosqueId: string,
  onDevices: (devices: DeviceDoc[], hasPendingWrites: boolean) => void,
  onError: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'mosques', mosqueId, 'devices'),
    { includeMetadataChanges: true },
    (snap) => {
      onDevices(parseDevicesSnapshot(snap), snap.metadata.hasPendingWrites);
    },
    (error) => onError(error)
  );
}

export async function forceLogoutDeviceInFirestore(
  mosqueId: string,
  deviceId: string
): Promise<void> {
  const deviceRef = doc(db, 'mosques', mosqueId, 'devices', deviceId);
  const writePromise = setDoc(
    deviceRef,
    {
      forceLogout: true,
    },
    { merge: true }
  );
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await writePromise;
  } else {
    writePromise.catch(() => {});
  }
}

export async function deleteDeviceRecordInFirestore(
  mosqueId: string,
  deviceId: string
): Promise<void> {
  const deviceRef = doc(db, 'mosques', mosqueId, 'devices', deviceId);
  const delPromise = deleteDoc(deviceRef);
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await delPromise;
  } else {
    delPromise.catch(() => {});
  }
}

function isFirestoreNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return code === 'not-found' || code === 'firestore/not-found';
}

export async function touchMosqueLastSyncInFirestore(mosqueId: string): Promise<void> {
  await touchMosqueLastSync(mosqueId);
}

export async function upsertStudentInFirestore(mosqueId: string, student: Student): Promise<void> {
  const studentRef = doc(db, 'mosques', mosqueId, 'students', String(student.id));
  const payload: Record<string, unknown> = {
    id: student.id,
    name: student.name,
    phone: student.phone,
    note: student.note,
    groupId:
      typeof student.groupId === 'string' && student.groupId.trim()
        ? student.groupId.trim()
        : deleteField(),
    pinnedSupervisorId:
      typeof student.pinnedSupervisorId === 'string' && student.pinnedSupervisorId.trim()
        ? student.pinnedSupervisorId.trim()
        : deleteField(),
    createdAt: student.createdAt,
    updatedAt: student.updatedAt ?? Date.now(),
  };
  if (student.uuid) {
    payload.uuid = student.uuid;
  }
  await setDoc(studentRef, payload, { merge: true });
}

export async function deleteStudentFromFirestore(
  mosqueId: string,
  studentId: number,
  affectedDateKeys: string[]
): Promise<void> {
  const studentRef = doc(db, 'mosques', mosqueId, 'students', String(studentId));
  await deleteDoc(studentRef);

  const now = Date.now();
  for (const dateKey of affectedDateKeys) {
    const attRef = doc(db, 'mosques', mosqueId, 'attendance', dateKey);
    try {
      await updateDoc(attRef, {
        [`records.${studentId}`]: deleteField(),
        [`adhkar.${studentId}`]: deleteField(),
        updatedAt: now,
      });
    } catch (err) {
      if (!isFirestoreNotFoundError(err)) throw err;
    }
  }
}

export async function setAttendanceStatusInFirestore(
  mosqueId: string,
  studentId: number,
  dateKey: string,
  status: AttendanceStatusValue
): Promise<void> {
  const attRef = doc(db, 'mosques', mosqueId, 'attendance', dateKey);
  const now = Date.now();

  if (status === AttendanceStatus.EMPTY) {
    try {
      await updateDoc(attRef, {
        [`records.${studentId}`]: deleteField(),
        updatedAt: now,
      });
    } catch (err) {
      if (!isFirestoreNotFoundError(err)) throw err;
    }
  } else {
    await setDoc(
      attRef,
      {
        dateKey,
        records: {
          [String(studentId)]: status,
        },
        updatedAt: now,
      },
      { merge: true }
    );
  }
}

export async function setMorningAdhkarInFirestore(
  mosqueId: string,
  studentId: number,
  dateKey: string,
  enabled: boolean
): Promise<void> {
  const attRef = doc(db, 'mosques', mosqueId, 'attendance', dateKey);
  const now = Date.now();

  if (!enabled) {
    try {
      await updateDoc(attRef, {
        [`adhkar.${studentId}`]: deleteField(),
        updatedAt: now,
      });
    } catch (err) {
      if (!isFirestoreNotFoundError(err)) throw err;
    }
  } else {
    await setDoc(
      attRef,
      {
        dateKey,
        adhkar: {
          [String(studentId)]: true,
        },
        updatedAt: now,
      },
      { merge: true }
    );
  }
}

export async function markAllPresentInFirestore(
  mosqueId: string,
  studentIds: number[],
  dateKey: string
): Promise<void> {
  if (studentIds.length === 0) return;
  const attRef = doc(db, 'mosques', mosqueId, 'attendance', dateKey);
  const now = Date.now();

  const records: Record<string, RecordedStatusValue> = {};
  for (const sid of studentIds) {
    records[String(sid)] = AttendanceStatus.PRESENT;
  }

  await setDoc(
    attRef,
    {
      dateKey,
      records,
      updatedAt: now,
    },
    { merge: true }
  );
}

// ============================================================================
// Ambassadors (سفير الفجر) Firestore Mutations (Awaited Server Confirmation)
// ============================================================================

export async function upsertAmbassadorInFirestore(
  mosqueId: string,
  ambassador: Ambassador
): Promise<void> {
  const ambRef = doc(db, 'mosques', mosqueId, 'ambassadors', String(ambassador.id));
  const payload: Record<string, unknown> = {
    id: ambassador.id,
    name: ambassador.name,
    count: Math.max(0, Math.trunc(ambassador.count)),
    note: ambassador.note ?? '',
    createdAt: ambassador.createdAt,
    updatedAt: ambassador.updatedAt ?? Date.now(),
  };
  if (ambassador.uuid) {
    payload.uuid = ambassador.uuid;
  }
  if (typeof ambassador.studentId === 'number' && Number.isFinite(ambassador.studentId)) {
    payload.studentId = ambassador.studentId;
  }
  await setDoc(ambRef, payload, { merge: true });
}

export async function deleteAmbassadorFromFirestore(
  mosqueId: string,
  ambassadorId: number
): Promise<void> {
  const ambRef = doc(db, 'mosques', mosqueId, 'ambassadors', String(ambassadorId));
  await deleteDoc(ambRef);
}

// ============================================================================
// Prize Wheel Winners (دولاب القرعة) Firestore Mutations (Awaited Confirmation)
// ============================================================================

export async function addPrizeWinnerInFirestore(
  mosqueId: string,
  winner: PrizeWinner
): Promise<void> {
  const winnerRef = doc(db, 'mosques', mosqueId, 'prizeWinners', winner.id);
  const payload: Record<string, unknown> = {
    id: winner.id,
    studentId: winner.studentId,
    studentName: winner.studentName,
    dateKey: winner.dateKey,
    wonAt: winner.wonAt,
    updatedAt: winner.updatedAt ?? Date.now(),
  };
  if (winner.prizeNote) {
    payload.prizeNote = winner.prizeNote;
  }
  await setDoc(winnerRef, payload, { merge: true });
}

export async function deletePrizeWinnerFromFirestore(
  mosqueId: string,
  winnerId: string
): Promise<void> {
  const winnerRef = doc(db, 'mosques', mosqueId, 'prizeWinners', winnerId);
  await deleteDoc(winnerRef);
}

export async function clearPrizeWinnersInFirestore(
  mosqueId: string,
  winnerIds: string[]
): Promise<void> {
  if (winnerIds.length === 0) return;
  const CHUNK_SIZE = 400;
  for (let i = 0; i < winnerIds.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = winnerIds.slice(i, i + CHUNK_SIZE);
    for (const id of slice) {
      batch.delete(doc(db, 'mosques', mosqueId, 'prizeWinners', id));
    }
    await batch.commit();
  }
}

/**
 * Replaces the currently open mosque's students, attendance, ambassadors, and optional prizeWinners
 * with an imported Android/Web JSON backup payload using chunked write batches.
 */
export async function importBackupToMosqueFirestore(
  mosqueId: string,
  payload: AppDataState
): Promise<void> {
  const now = Date.now();
  const studentsCol = collection(db, 'mosques', mosqueId, 'students');
  const attendanceCol = collection(db, 'mosques', mosqueId, 'attendance');
  const ambassadorsCol = collection(db, 'mosques', mosqueId, 'ambassadors');
  const prizeWinnersCol = collection(db, 'mosques', mosqueId, 'prizeWinners');

  const [
    existingStudentsSnap,
    existingAttendanceSnap,
    existingAmbassadorsSnap,
    existingPrizeWinnersSnap,
  ] = await Promise.all([
    getDocs(studentsCol),
    getDocs(attendanceCol),
    getDocs(ambassadorsCol),
    getDocs(prizeWinnersCol),
  ]);

  type BatchOp = (batch: ReturnType<typeof writeBatch>) => void;
  const ops: BatchOp[] = [];

  // Delete obsolete student documents
  const incomingStudentIds = new Set(payload.students.map((s) => String(s.id)));
  for (const d of existingStudentsSnap.docs) {
    if (!incomingStudentIds.has(d.id)) {
      ops.push((b) => b.delete(d.ref));
    }
  }

  // Upsert all imported students preserving exact integer IDs & optional UUIDs
  for (const s of payload.students) {
    const ref = doc(db, 'mosques', mosqueId, 'students', String(s.id));
    ops.push((b) =>
      b.set(ref, {
        id: s.id,
        ...(s.uuid ? { uuid: s.uuid } : {}),
        name: s.name,
        phone: s.phone,
        note: s.note,
        ...(s.groupId ? { groupId: s.groupId } : {}),
        ...(s.pinnedSupervisorId ? { pinnedSupervisorId: s.pinnedSupervisorId } : {}),
        createdAt: s.createdAt,
        updatedAt: s.updatedAt ?? now,
      })
    );
  }

  // Group imported attendance & optional morningAdhkar by dateKey
  const byDate = new Map<
    string,
    { records: Record<string, RecordedStatusValue>; adhkar: Record<string, boolean> }
  >();
  for (const rec of payload.attendance) {
    const isRecordedStatus =
      rec.status === AttendanceStatus.PRESENT ||
      rec.status === AttendanceStatus.ABSENT ||
      rec.status === AttendanceStatus.EXCUSED;
    if (!isRecordedStatus && !rec.morningAdhkar) continue;

    let entry = byDate.get(rec.dateKey);
    if (!entry) {
      entry = { records: {}, adhkar: {} };
      byDate.set(rec.dateKey, entry);
    }
    if (isRecordedStatus) {
      entry.records[String(rec.studentId)] = rec.status as RecordedStatusValue;
    }
    if (rec.morningAdhkar) {
      entry.adhkar[String(rec.studentId)] = true;
    }
  }

  // Delete obsolete attendance date documents
  for (const d of existingAttendanceSnap.docs) {
    if (!byDate.has(d.id)) {
      ops.push((b) => b.delete(d.ref));
    }
  }

  // Write each attendance date document cleanly
  for (const [dateKey, entry] of byDate.entries()) {
    const ref = doc(db, 'mosques', mosqueId, 'attendance', dateKey);
    const docData: Record<string, unknown> = {
      dateKey,
      records: entry.records,
      updatedAt: now,
    };
    if (Object.keys(entry.adhkar).length > 0) {
      docData.adhkar = entry.adhkar;
    }
    ops.push((b) => b.set(ref, docData));
  }

  // Sync ambassadors
  const incomingAmbassadors = payload.ambassadors ?? [];
  const incomingAmbIds = new Set(incomingAmbassadors.map((a) => String(a.id)));
  for (const d of existingAmbassadorsSnap.docs) {
    if (!incomingAmbIds.has(d.id)) {
      ops.push((b) => b.delete(d.ref));
    }
  }
  for (const amb of incomingAmbassadors) {
    const ref = doc(db, 'mosques', mosqueId, 'ambassadors', String(amb.id));
    const docPayload: Record<string, unknown> = {
      id: amb.id,
      name: amb.name,
      count: Math.max(0, Math.trunc(amb.count)),
      note: amb.note ?? '',
      createdAt: amb.createdAt,
    };
    if (typeof amb.studentId === 'number' && Number.isFinite(amb.studentId)) {
      docPayload.studentId = amb.studentId;
    }
    ops.push((b) => b.set(ref, docPayload));
  }

  // Sync prize winners (only overwrite if present in payload; otherwise preserve existing winners)
  if (Array.isArray(payload.prizeWinners) && payload.prizeWinners.length > 0) {
    const incomingWinnerIds = new Set(payload.prizeWinners.map((w) => w.id));
    for (const d of existingPrizeWinnersSnap.docs) {
      if (!incomingWinnerIds.has(d.id)) {
        ops.push((b) => b.delete(d.ref));
      }
    }
    for (const w of payload.prizeWinners) {
      const ref = doc(db, 'mosques', mosqueId, 'prizeWinners', w.id);
      const docPayload: Record<string, unknown> = {
        id: w.id,
        studentId: w.studentId,
        studentName: w.studentName,
        dateKey: w.dateKey,
        wonAt: w.wonAt,
      };
      if (w.prizeNote) docPayload.prizeNote = w.prizeNote;
      ops.push((b) => b.set(ref, docPayload));
    }
  }

  // Update mosque lastSyncAt
  const mosqueRef = doc(db, 'mosques', mosqueId);
  ops.push((b) => b.set(mosqueRef, { lastSyncAt: now }, { merge: true }));

  // Commit in chunks of 400 (well under Firestore's 500-op batch limit)
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + CHUNK_SIZE);
    for (const applyOp of slice) {
      applyOp(batch);
    }
    // Note: when offline, batch.commit() resolves only after server sync,
    // while local cache is updated immediately upon calling commit().
    const commitPromise = batch.commit();
    if (typeof navigator === 'undefined' || navigator.onLine) {
      await commitPromise;
    } else {
      commitPromise.catch(() => {});
    }
  }
}

/**
 * Merges imported students, affected attendance dates, and optional ambassadors
 * into a mosque's Firestore subcollections using chunked writeBatch operations.
 */
export async function mergeImportToMosqueFirestore(
  mosqueId: string,
  studentsToUpsert: Student[],
  allAttendance: AttendanceRecord[],
  affectedDateKeys: string[],
  ambassadorsToUpsert: Ambassador[] = []
): Promise<void> {
  const now = Date.now();
  type BatchOp = (batch: ReturnType<typeof writeBatch>) => void;
  const ops: BatchOp[] = [];

  for (const s of studentsToUpsert) {
    const ref = doc(db, 'mosques', mosqueId, 'students', String(s.id));
    ops.push((b) =>
      b.set(
        ref,
        {
          id: s.id,
          ...(s.uuid ? { uuid: s.uuid } : {}),
          name: s.name,
          phone: s.phone,
          note: s.note,
          ...(s.groupId ? { groupId: s.groupId } : {}),
          ...(s.pinnedSupervisorId ? { pinnedSupervisorId: s.pinnedSupervisorId } : {}),
          createdAt: s.createdAt,
          updatedAt: s.updatedAt ?? now,
        },
        { merge: true }
      )
    );
  }

  const affectedDateSet = new Set(affectedDateKeys);
  const byDate = new Map<
    string,
    { records: Record<string, RecordedStatusValue>; adhkar: Record<string, boolean> }
  >();
  for (const rec of allAttendance) {
    if (!affectedDateSet.has(rec.dateKey)) continue;
    const isRecordedStatus =
      rec.status === AttendanceStatus.PRESENT ||
      rec.status === AttendanceStatus.ABSENT ||
      rec.status === AttendanceStatus.EXCUSED;
    if (!isRecordedStatus && !rec.morningAdhkar) continue;

    let entry = byDate.get(rec.dateKey);
    if (!entry) {
      entry = { records: {}, adhkar: {} };
      byDate.set(rec.dateKey, entry);
    }
    if (isRecordedStatus) {
      entry.records[String(rec.studentId)] = rec.status as RecordedStatusValue;
    }
    if (rec.morningAdhkar) {
      entry.adhkar[String(rec.studentId)] = true;
    }
  }

  for (const [dateKey, entry] of byDate.entries()) {
    const ref = doc(db, 'mosques', mosqueId, 'attendance', dateKey);
    const docData: Record<string, unknown> = {
      dateKey,
      records: entry.records,
      updatedAt: now,
    };
    if (Object.keys(entry.adhkar).length > 0) {
      docData.adhkar = entry.adhkar;
    }
    ops.push((b) => b.set(ref, docData, { merge: true }));
  }

  for (const amb of ambassadorsToUpsert) {
    const ref = doc(db, 'mosques', mosqueId, 'ambassadors', String(amb.id));
    const docPayload: Record<string, unknown> = {
      id: amb.id,
      name: amb.name,
      count: Math.max(0, Math.trunc(amb.count)),
      note: amb.note ?? '',
      createdAt: amb.createdAt,
    };
    if (typeof amb.studentId === 'number' && Number.isFinite(amb.studentId)) {
      docPayload.studentId = amb.studentId;
    }
    ops.push((b) => b.set(ref, docPayload, { merge: true }));
  }

  const mosqueRef = doc(db, 'mosques', mosqueId);
  ops.push((b) => b.set(mosqueRef, { lastSyncAt: now }, { merge: true }));

  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + CHUNK_SIZE);
    for (const applyOp of slice) {
      applyOp(batch);
    }
    const commitPromise = batch.commit();
    if (typeof navigator === 'undefined' || navigator.onLine) {
      await commitPromise;
    } else {
      commitPromise.catch(() => {});
    }
  }
}

