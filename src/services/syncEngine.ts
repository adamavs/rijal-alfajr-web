import {
  Ambassador,
  AttendanceStatusValue,
  MosqueGroup,
  PrizeWinner,
  Student,
  SyncOpType,
  SyncOutboxItem,
  SyncStatusSummary,
} from '../types';
import {
  addPrizeWinnerInFirestore,
  clearPrizeWinnersInFirestore,
  deleteAmbassadorFromFirestore,
  deletePrizeWinnerFromFirestore,
  deleteStudentFromFirestore,
  markAllPresentInFirestore,
  setAttendanceStatusInFirestore,
  setMorningAdhkarInFirestore,
  touchMosqueLastSyncInFirestore,
  updateMosqueAutoSplitInFirestore,
  updateMosqueGroupsInFirestore,
  upsertAmbassadorInFirestore,
  upsertStudentInFirestore,
} from './firestoreService';
import {
  enqueueSyncOp,
  getAllPendingOps,
  getCachedPendingOpsSync,
  hydrateOutboxFromIDB,
  markSyncOpFailed,
  registerBackgroundSync,
  removeSyncOp,
} from '../utils/syncQueueDB';

const SERVER_WRITE_TIMEOUT_MS = 15_000;

export interface FlushResult {
  syncedCount: number;
  remainingCount: number;
  failedCount: number;
  didAllSucceed: boolean;
}

type StatusListener = (summary: SyncStatusSummary) => void;

const statusListeners = new Set<StatusListener>();
let activeFlushPromise: Promise<FlushResult> | null = null;
let retryTimerId: number | null = null;
let currentIsSyncing = false;
let currentTargetMosqueId: string | undefined = undefined;
let swMessageListenerBound = false;

function computeStatusSummary(mosqueId?: string): SyncStatusSummary {
  const ops = getCachedPendingOpsSync(mosqueId);
  const failedOps = ops.filter((op) => op.status === 'failed');
  const lastError =
    failedOps.length > 0 ? failedOps[failedOps.length - 1].lastError ?? 'تعذّر الاتصال بالسحابة' : null;
  return {
    pendingCount: ops.length,
    failedCount: failedOps.length,
    isSyncing: currentIsSyncing,
    lastError,
  };
}

function emitStatus(): void {
  const summary = computeStatusSummary(currentTargetMosqueId);
  for (const listener of statusListeners) {
    try {
      listener(summary);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function setSyncStatusScopeMosque(mosqueId?: string): void {
  currentTargetMosqueId = mosqueId;
  emitStatus();
}

export function subscribeSyncStatus(listener: StatusListener): () => void {
  statusListeners.add(listener);
  listener(computeStatusSummary(currentTargetMosqueId));

  // Bind SW background-sync completion listener once
  if (!swMessageListenerBound && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    swMessageListenerBound = true;
    navigator.serviceWorker.addEventListener('message', (event) => {
      const msg = event.data as { type?: string } | null;
      if (msg?.type === 'BACKGROUND_SYNC_COMPLETE') {
        void hydrateOutboxFromIDB().then(() => {
          emitStatus();
        });
      }
    });
  }

  return () => {
    statusListeners.delete(listener);
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error('انتهت مهلة الاتصال بالخادم — سيتم إعادة المحاولة تلقائياً'));
    }, timeoutMs);

    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function executeOutboxItem(item: SyncOutboxItem): Promise<void> {
  const { mosqueId, type, payload } = item;

  switch (type) {
    case 'upsert_student': {
      const student = payload.student as Student;
      await upsertStudentInFirestore(mosqueId, student);
      break;
    }
    case 'delete_student': {
      const studentId = Number(payload.studentId);
      const affectedDateKeys = Array.isArray(payload.affectedDateKeys)
        ? (payload.affectedDateKeys as string[])
        : [];
      await deleteStudentFromFirestore(mosqueId, studentId, affectedDateKeys);
      break;
    }
    case 'set_attendance': {
      const studentId = Number(payload.studentId);
      const dateKey = String(payload.dateKey);
      const status = Number(payload.status) as AttendanceStatusValue;
      await setAttendanceStatusInFirestore(mosqueId, studentId, dateKey, status);
      break;
    }
    case 'set_morning_adhkar': {
      const studentId = Number(payload.studentId);
      const dateKey = String(payload.dateKey);
      const enabled = Boolean(payload.enabled);
      await setMorningAdhkarInFirestore(mosqueId, studentId, dateKey, enabled);
      break;
    }
    case 'mark_all_present': {
      const dateKey = String(payload.dateKey);
      const studentIds = Array.isArray(payload.studentIds)
        ? (payload.studentIds as number[])
        : [];
      await markAllPresentInFirestore(mosqueId, studentIds, dateKey);
      break;
    }
    case 'upsert_ambassador': {
      const ambassador = payload.ambassador as Ambassador;
      await upsertAmbassadorInFirestore(mosqueId, ambassador);
      break;
    }
    case 'delete_ambassador': {
      const ambassadorId = Number(payload.ambassadorId);
      await deleteAmbassadorFromFirestore(mosqueId, ambassadorId);
      break;
    }
    case 'add_prize_winner': {
      const winner = payload.winner as PrizeWinner;
      await addPrizeWinnerInFirestore(mosqueId, winner);
      break;
    }
    case 'delete_prize_winner': {
      const winnerId = String(payload.winnerId);
      await deletePrizeWinnerFromFirestore(mosqueId, winnerId);
      break;
    }
    case 'clear_prize_winners': {
      const winnerIds = Array.isArray(payload.winnerIds) ? (payload.winnerIds as string[]) : [];
      await clearPrizeWinnersInFirestore(mosqueId, winnerIds);
      break;
    }
    case 'update_mosque_groups': {
      const groups = Array.isArray(payload.groups) ? (payload.groups as MosqueGroup[]) : [];
      await updateMosqueGroupsInFirestore(mosqueId, groups);
      break;
    }
    case 'update_mosque_auto_split': {
      const enableAutoSplit = Boolean(payload.enableAutoSplit);
      const supervisors = Array.isArray(payload.supervisors)
        ? (payload.supervisors as MosqueGroup[])
        : [];
      await updateMosqueAutoSplitInFirestore(mosqueId, enableAutoSplit, supervisors);
      break;
    }
    default:
      break;
  }
}

function scheduleAutoRetry(): void {
  if (typeof window === 'undefined') return;
  if (retryTimerId !== null) return;
  retryTimerId = window.setTimeout(() => {
    retryTimerId = null;
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      void flushOutbox(currentTargetMosqueId);
    }
  }, 15_000);
}

/**
 * Push-First Sync Runner:
 * Pushes all pending outbox items to Firestore in strict chronological order,
 * removing each op ONLY after real server acknowledgement.
 * Never drops failed ops — marks them failed and schedules retry + Background Sync.
 */
export async function flushOutbox(mosqueId?: string): Promise<FlushResult> {
  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  activeFlushPromise = (async (): Promise<FlushResult> => {
    const allOps = await getAllPendingOps();
    const targetOps = mosqueId ? allOps.filter((op) => op.mosqueId === mosqueId) : allOps;

    if (targetOps.length === 0) {
      currentIsSyncing = false;
      emitStatus();
      return { syncedCount: 0, remainingCount: 0, failedCount: 0, didAllSucceed: true };
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      currentIsSyncing = false;
      emitStatus();
      void registerBackgroundSync();
      return {
        syncedCount: 0,
        remainingCount: targetOps.length,
        failedCount: targetOps.filter((o) => o.status === 'failed').length,
        didAllSucceed: false,
      };
    }

    currentIsSyncing = true;
    emitStatus();

    let syncedCount = 0;
    let failedCount = 0;
    const touchedMosqueIds = new Set<string>();

    // Strict chronological push order
    const ordered = [...targetOps].sort((a, b) => a.createdAt - b.createdAt);

    for (const op of ordered) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        break;
      }

      try {
        await withTimeout(executeOutboxItem(op), SERVER_WRITE_TIMEOUT_MS);
        // Only remove after confirmed server write
        await removeSyncOp(op.opId);
        syncedCount++;
        touchedMosqueIds.add(op.mosqueId);
        emitStatus();
      } catch (err) {
        failedCount++;
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'تعذّر رفع التعديل إلى السحابة';
        await markSyncOpFailed(op.opId, message);
        emitStatus();
      }
    }

    // Best-effort update mosque lastSyncAt for mosques that had confirmed uploads
    for (const mId of touchedMosqueIds) {
      withTimeout(touchMosqueLastSyncInFirestore(mId), 8_000).catch(() => {});
    }

    const remainingAll = await hydrateOutboxFromIDB();
    const remainingTarget = mosqueId
      ? remainingAll.filter((o) => o.mosqueId === mosqueId)
      : remainingAll;

    currentIsSyncing = false;
    emitStatus();

    if (remainingTarget.length > 0) {
      void registerBackgroundSync();
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        const hasFreshPending = remainingTarget.some((o) => o.status !== 'failed');
        if (hasFreshPending && failedCount === 0) {
          // Follow-up flush for ops enqueued while this flush was running
          window.setTimeout(() => {
            void flushOutbox(mosqueId);
          }, 150);
        } else {
          scheduleAutoRetry();
        }
      }
    }

    return {
      syncedCount,
      remainingCount: remainingTarget.length,
      failedCount: remainingTarget.filter((o) => o.status === 'failed').length,
      didAllSucceed: remainingTarget.length === 0,
    };
  })().finally(() => {
    activeFlushPromise = null;
  });

  return activeFlushPromise;
}

/**
 * Unified entry point for every local mutation:
 * 1. Persists durably into IndexedDB outbox + registers Background Sync.
 * 2. Updates status badge immediately.
 * 3. Immediately flushes to Firestore if online (non-blocking for instant UX).
 */
export function enqueueAndSyncOp(params: {
  mosqueId: string;
  type: SyncOpType;
  entityKey: string;
  payload: Record<string, unknown>;
}): void {
  void enqueueSyncOp(params).then(() => {
    emitStatus();
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void flushOutbox(params.mosqueId);
    }
  });
}

/**
 * Batch entry point for multi-student mutations (such as 50/50 equal split or quick bulk assign):
 * Persists ALL operations into IndexedDB outbox first, then triggers a single clean flush.
 */
export function enqueueAndSyncOpsBatch(
  items: Array<{
    mosqueId: string;
    type: SyncOpType;
    entityKey: string;
    payload: Record<string, unknown>;
  }>
): void {
  if (items.length === 0) return;
  const mosqueId = items[0].mosqueId;
  void Promise.all(items.map((item) => enqueueSyncOp(item))).then(() => {
    emitStatus();
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void flushOutbox(mosqueId);
    }
  });
}

export async function refreshSyncStatusFromIDB(mosqueId?: string): Promise<SyncOutboxItem[]> {
  const all = await hydrateOutboxFromIDB();
  emitStatus();
  return mosqueId ? all.filter((o) => o.mosqueId === mosqueId) : all;
}
