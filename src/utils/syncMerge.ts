import {
  Ambassador,
  AttendanceRecord,
  AttendanceStatus,
  AttendanceStatusValue,
  PrizeWinner,
  Student,
  SyncOutboxItem,
} from '../types';

/**
 * Safely merges remote cloud students with local students & pending outbox operations.
 * Guarantees that:
 * 1. Locally added or edited students with pendingSync / queued outbox ops are NEVER erased.
 * 2. Pending deletions are respected until server confirms deletion.
 * 3. Merging matches by numeric ID (and UUID fallback) without blind array replacement.
 */
export function mergeStudentsSafe(
  localStudents: Student[],
  remoteStudents: Student[],
  pendingOps: SyncOutboxItem[]
): Student[] {
  const pendingDeletedIds = new Set<number>();
  const pendingUpsertById = new Map<number, Student>();

  for (const op of pendingOps) {
    if (op.type === 'delete_student') {
      const sid = Number(op.payload.studentId);
      if (Number.isFinite(sid) && sid > 0) {
        pendingDeletedIds.add(sid);
        pendingUpsertById.delete(sid);
      }
    } else if (op.type === 'upsert_student') {
      const s = op.payload.student as Student | undefined;
      if (s && Number.isFinite(s.id) && s.id > 0 && s.name) {
        pendingDeletedIds.delete(s.id);
        pendingUpsertById.set(s.id, {
          ...s,
          updatedAt: s.updatedAt ?? op.updatedAt,
          pendingSync: true,
        });
      }
    }
  }

  const mergedById = new Map<number, Student>();
  const uuidToId = new Map<string, number>();

  // 1. Seed with server-confirmed remote students (excluding any awaiting deletion)
  for (const remote of remoteStudents) {
    if (pendingDeletedIds.has(remote.id)) continue;
    const normalized: Student = {
      ...remote,
      pendingSync: false,
    };
    mergedById.set(remote.id, normalized);
    if (remote.uuid) {
      uuidToId.set(remote.uuid, remote.id);
    }
  }

  // 2. Preserve any local students explicitly marked pendingSync === true
  for (const local of localStudents) {
    if (!local.pendingSync || pendingDeletedIds.has(local.id)) continue;
    const existingRemote =
      mergedById.get(local.id) ??
      (local.uuid && uuidToId.has(local.uuid)
        ? mergedById.get(uuidToId.get(local.uuid)!)
        : undefined);

    if (!existingRemote) {
      mergedById.set(local.id, { ...local, pendingSync: true });
    } else {
      const localUpdated = local.updatedAt ?? local.createdAt;
      const remoteUpdated = existingRemote.updatedAt ?? existingRemote.createdAt;
      if (localUpdated >= remoteUpdated) {
        mergedById.set(existingRemote.id, {
          ...existingRemote,
          ...local,
          id: existingRemote.id,
          pendingSync: true,
        });
      }
    }
  }

  // 3. Apply authoritative pending outbox student upserts on top
  for (const [id, pendingStudent] of pendingUpsertById.entries()) {
    if (pendingDeletedIds.has(id)) continue;
    mergedById.set(id, { ...pendingStudent, pendingSync: true });
  }

  const result = Array.from(mergedById.values());
  result.sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);
  return result;
}

/**
 * Safely merges remote attendance records with pending local attendance,
 * morning adhkar, mark-all-present, and student-deletion operations.
 */
export function mergeAttendanceSafe(
  localAttendance: AttendanceRecord[],
  remoteAttendance: AttendanceRecord[],
  pendingOps: SyncOutboxItem[]
): AttendanceRecord[] {
  const byKey = new Map<string, AttendanceRecord>();

  for (const rec of remoteAttendance) {
    byKey.set(`${rec.studentId}::${rec.dateKey}`, {
      studentId: rec.studentId,
      dateKey: rec.dateKey,
      status: rec.status,
      ...(rec.morningAdhkar ? { morningAdhkar: true } : {}),
      pendingSync: false,
    });
  }

  for (const local of localAttendance) {
    if (!local.pendingSync) continue;
    const key = `${local.studentId}::${local.dateKey}`;
    if (!byKey.has(key)) {
      byKey.set(key, { ...local, pendingSync: true });
    }
  }

  // Apply pending outbox mutations in chronological order
  const orderedOps = [...pendingOps].sort((a, b) => a.createdAt - b.createdAt);

  for (const op of orderedOps) {
    if (op.type === 'delete_student') {
      const removedId = Number(op.payload.studentId);
      if (Number.isFinite(removedId)) {
        for (const [key, rec] of byKey.entries()) {
          if (rec.studentId === removedId) {
            byKey.delete(key);
          }
        }
      }
    } else if (op.type === 'set_attendance') {
      const studentId = Number(op.payload.studentId);
      const dateKey = String(op.payload.dateKey ?? '');
      const status = Number(op.payload.status) as AttendanceStatusValue;
      if (!Number.isFinite(studentId) || !dateKey) continue;

      const key = `${studentId}::${dateKey}`;
      const existing = byKey.get(key);
      const keepAdhkar = Boolean(existing?.morningAdhkar);

      if (status === AttendanceStatus.EMPTY && !keepAdhkar) {
        byKey.delete(key);
      } else {
        byKey.set(key, {
          studentId,
          dateKey,
          status,
          ...(keepAdhkar ? { morningAdhkar: true } : {}),
          updatedAt: op.updatedAt,
          pendingSync: true,
        });
      }
    } else if (op.type === 'set_morning_adhkar') {
      const studentId = Number(op.payload.studentId);
      const dateKey = String(op.payload.dateKey ?? '');
      const enabled = Boolean(op.payload.enabled);
      if (!Number.isFinite(studentId) || !dateKey) continue;

      const key = `${studentId}::${dateKey}`;
      const existing = byKey.get(key);
      const existingStatus: AttendanceStatusValue = existing?.status ?? AttendanceStatus.EMPTY;

      if (existingStatus === AttendanceStatus.EMPTY && !enabled) {
        byKey.delete(key);
      } else {
        byKey.set(key, {
          studentId,
          dateKey,
          status: existingStatus,
          ...(enabled ? { morningAdhkar: true } : {}),
          updatedAt: op.updatedAt,
          pendingSync: true,
        });
      }
    } else if (op.type === 'mark_all_present') {
      const dateKey = String(op.payload.dateKey ?? '');
      const studentIds = Array.isArray(op.payload.studentIds)
        ? (op.payload.studentIds as number[])
        : [];
      if (!dateKey) continue;

      for (const sid of studentIds) {
        const studentId = Number(sid);
        if (!Number.isFinite(studentId) || studentId <= 0) continue;
        const key = `${studentId}::${dateKey}`;
        const existing = byKey.get(key);
        const keepAdhkar = Boolean(existing?.morningAdhkar);
        byKey.set(key, {
          studentId,
          dateKey,
          status: AttendanceStatus.PRESENT,
          ...(keepAdhkar ? { morningAdhkar: true } : {}),
          updatedAt: op.updatedAt,
          pendingSync: true,
        });
      }
    }
  }

  return Array.from(byKey.values());
}

/**
 * Safely merges remote ambassadors with local pending ambassador changes.
 */
export function mergeAmbassadorsSafe(
  localAmbassadors: Ambassador[],
  remoteAmbassadors: Ambassador[],
  pendingOps: SyncOutboxItem[]
): Ambassador[] {
  const pendingDeletedIds = new Set<number>();
  const pendingUpsertById = new Map<number, Ambassador>();

  for (const op of pendingOps) {
    if (op.type === 'delete_ambassador') {
      const id = Number(op.payload.ambassadorId);
      if (Number.isFinite(id) && id > 0) {
        pendingDeletedIds.add(id);
        pendingUpsertById.delete(id);
      }
    } else if (op.type === 'upsert_ambassador') {
      const amb = op.payload.ambassador as Ambassador | undefined;
      if (amb && Number.isFinite(amb.id) && amb.id > 0 && amb.name) {
        pendingDeletedIds.delete(amb.id);
        pendingUpsertById.set(amb.id, {
          ...amb,
          updatedAt: amb.updatedAt ?? op.updatedAt,
          pendingSync: true,
        });
      }
    }
  }

  const mergedById = new Map<number, Ambassador>();
  for (const remote of remoteAmbassadors) {
    if (pendingDeletedIds.has(remote.id)) continue;
    mergedById.set(remote.id, { ...remote, pendingSync: false });
  }

  for (const local of localAmbassadors) {
    if (!local.pendingSync || pendingDeletedIds.has(local.id)) continue;
    if (!mergedById.has(local.id)) {
      mergedById.set(local.id, { ...local, pendingSync: true });
    }
  }

  for (const [id, amb] of pendingUpsertById.entries()) {
    if (pendingDeletedIds.has(id)) continue;
    mergedById.set(id, { ...amb, pendingSync: true });
  }

  const result = Array.from(mergedById.values());
  result.sort((a, b) => a.id - b.id);
  return result;
}

/**
 * Safely merges remote prize winners with pending add/delete/clear operations.
 */
export function mergePrizeWinnersSafe(
  localWinners: PrizeWinner[],
  remoteWinners: PrizeWinner[],
  pendingOps: SyncOutboxItem[]
): PrizeWinner[] {
  const orderedOps = [...pendingOps].sort((a, b) => a.createdAt - b.createdAt);
  const byId = new Map<string, PrizeWinner>();

  for (const remote of remoteWinners) {
    byId.set(remote.id, { ...remote, pendingSync: false });
  }

  for (const local of localWinners) {
    if (local.pendingSync && !byId.has(local.id)) {
      byId.set(local.id, { ...local, pendingSync: true });
    }
  }

  for (const op of orderedOps) {
    if (op.type === 'clear_prize_winners') {
      byId.clear();
    } else if (op.type === 'delete_prize_winner') {
      const winnerId = String(op.payload.winnerId ?? '');
      if (winnerId) byId.delete(winnerId);
    } else if (op.type === 'add_prize_winner') {
      const winner = op.payload.winner as PrizeWinner | undefined;
      if (winner && winner.id) {
        byId.set(winner.id, {
          ...winner,
          updatedAt: winner.updatedAt ?? op.updatedAt,
          pendingSync: true,
        });
      }
    }
  }

  const result = Array.from(byId.values());
  result.sort((a, b) => b.wonAt - a.wonAt);
  return result;
}
