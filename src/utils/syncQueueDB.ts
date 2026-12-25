import { SyncOpType, SyncOutboxItem } from '../types';

export const SYNC_DB_NAME = 'rijal_al_fajr_sync_db';
export const SYNC_DB_VERSION = 1;
export const OUTBOX_STORE = 'outbox';
export const AUTH_META_STORE = 'auth_meta';
export const BACKGROUND_SYNC_TAG = 'rijal-alfajr-sync';

const FALLBACK_OUTBOX_LS_KEY = 'rijal_al_fajr_outbox_mirror_v1';

export interface SWAuthMeta {
  key: 'firebase_auth';
  projectId: string;
  apiKey: string;
  idToken: string;
  refreshToken: string;
  tokenExpiresAt: number;
  updatedAt: number;
}

/**
 * Generates an RFC-4122 v4 UUID using Web Crypto with safe fallback.
 */
export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `uuid-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

/**
 * Generates a globally collision-free positive safe integer ID for offline-created
 * students/ambassadors while remaining 100% compatible with legacy numeric IDs.
 * Fits safely under Number.MAX_SAFE_INTEGER (9,007,199,254,740,991) until year 2255.
 */
export function generateUniqueNumericId(existingIds?: Iterable<number>): number {
  const used = new Set<number>(existingIds ?? []);
  for (let attempt = 0; attempt < 20; attempt++) {
    let rand = Math.floor(Math.random() * 999) + 1;
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const arr = new Uint16Array(1);
      crypto.getRandomValues(arr);
      rand = (arr[0] % 999) + 1;
    }
    const candidate = Date.now() * 1000 + rand;
    if (Number.isSafeInteger(candidate) && candidate > 0 && !used.has(candidate)) {
      return candidate;
    }
  }
  return Date.now() * 1000 + Math.floor(Math.random() * 999) + 1;
}

// ============================================================================
// Synchronous Mirror Cache (keeps React merge callbacks synchronous & instant)
// ============================================================================

let memoryOutboxMirror: SyncOutboxItem[] | null = null;

function readFallbackMirror(): SyncOutboxItem[] {
  if (memoryOutboxMirror !== null) return memoryOutboxMirror;
  try {
    const raw = localStorage.getItem(FALLBACK_OUTBOX_LS_KEY);
    if (!raw) {
      memoryOutboxMirror = [];
      return memoryOutboxMirror;
    }
    const parsed = JSON.parse(raw);
    memoryOutboxMirror = Array.isArray(parsed) ? (parsed as SyncOutboxItem[]) : [];
    return memoryOutboxMirror;
  } catch {
    memoryOutboxMirror = [];
    return memoryOutboxMirror;
  }
}

function writeFallbackMirror(items: SyncOutboxItem[]): void {
  const sorted = [...items].sort((a, b) => a.createdAt - b.createdAt);
  memoryOutboxMirror = sorted;
  try {
    localStorage.setItem(FALLBACK_OUTBOX_LS_KEY, JSON.stringify(sorted));
  } catch {
    // ignore storage quota
  }
}

export function getCachedPendingOpsSync(mosqueId?: string): SyncOutboxItem[] {
  const all = readFallbackMirror();
  if (!mosqueId) return all;
  return all.filter((item) => item.mosqueId === mosqueId);
}

// ============================================================================
// IndexedDB Core Helpers (shared with public/sw.js Background Sync)
// ============================================================================

let dbPromise: Promise<IDBDatabase> | null = null;

function openSyncDB(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(SYNC_DB_NAME, SYNC_DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        const store = db.createObjectStore(OUTBOX_STORE, { keyPath: 'opId' });
        store.createIndex('mosqueId', 'mosqueId', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(AUTH_META_STORE)) {
        db.createObjectStore(AUTH_META_STORE, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open Sync IndexedDB'));
    };
  });

  return dbPromise;
}

function idbReq<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function idbTxDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Hydrates in-memory & localStorage mirror from IndexedDB (the source of truth
 * shared with the Service Worker). If SW synced items while app was closed,
 * this immediately reconciles the mirror.
 */
export async function hydrateOutboxFromIDB(): Promise<SyncOutboxItem[]> {
  try {
    const db = await openSyncDB();
    const tx = db.transaction(OUTBOX_STORE, 'readonly');
    const store = tx.objectStore(OUTBOX_STORE);
    const items = (await idbReq(store.getAll())) as SyncOutboxItem[];
    items.sort((a, b) => a.createdAt - b.createdAt);
    writeFallbackMirror(items);
    return items;
  } catch {
    return readFallbackMirror();
  }
}

export async function getAllPendingOps(): Promise<SyncOutboxItem[]> {
  return hydrateOutboxFromIDB();
}

export async function getPendingOpsForMosque(mosqueId: string): Promise<SyncOutboxItem[]> {
  const all = await hydrateOutboxFromIDB();
  return all.filter((item) => item.mosqueId === mosqueId);
}

/**
 * Enqueues a mutation into the durable IndexedDB outbox with smart coalescing:
 * - Same (mosqueId, entityKey) replaces the previous pending op with latest payload
 * - delete_student also drops any unpushed upsert_student / attendance / adhkar for that student
 * - clear_prize_winners drops any pending add/delete winner ops for that mosque
 */
export async function enqueueSyncOp(params: {
  mosqueId: string;
  type: SyncOpType;
  entityKey: string;
  payload: Record<string, unknown>;
}): Promise<SyncOutboxItem> {
  const now = Date.now();
  const newItem: SyncOutboxItem = {
    opId: generateUUID(),
    mosqueId: params.mosqueId,
    type: params.type,
    entityKey: params.entityKey,
    payload: params.payload,
    createdAt: now,
    updatedAt: now,
    retryCount: 0,
    status: 'pending',
  };

  // Update synchronous mirror immediately so any concurrent onSnapshot merge sees it right away
  const currentMirror = [...readFallbackMirror()];
  const opsToRemoveIds = new Set<string>();

  for (const existing of currentMirror) {
    if (existing.mosqueId !== params.mosqueId) continue;

    // Coalesce identical entity operations
    if (existing.entityKey === params.entityKey) {
      opsToRemoveIds.add(existing.opId);
      continue;
    }

    // If deleting a student, supersede any unpushed upsert/attendance/adhkar for that student
    if (params.type === 'delete_student') {
      const targetStudentId = Number(params.payload.studentId);
      if (
        (existing.type === 'upsert_student' &&
          Number((existing.payload.student as { id?: number } | undefined)?.id) ===
            targetStudentId) ||
        ((existing.type === 'set_attendance' || existing.type === 'set_morning_adhkar') &&
          Number(existing.payload.studentId) === targetStudentId)
      ) {
        opsToRemoveIds.add(existing.opId);
      }
    }

    // If deleting an ambassador, supersede any unpushed upsert for that ambassador
    if (params.type === 'delete_ambassador') {
      const targetAmbId = Number(params.payload.ambassadorId);
      if (
        existing.type === 'upsert_ambassador' &&
        Number((existing.payload.ambassador as { id?: number } | undefined)?.id) === targetAmbId
      ) {
        opsToRemoveIds.add(existing.opId);
      }
    }

    // If clearing prize winners, supersede pending add/delete winner ops
    if (
      params.type === 'clear_prize_winners' &&
      (existing.type === 'add_prize_winner' || existing.type === 'delete_prize_winner')
    ) {
      opsToRemoveIds.add(existing.opId);
    }

    // If deleting a prize winner, supersede pending add for that exact winner
    if (params.type === 'delete_prize_winner') {
      const targetWinnerId = String(params.payload.winnerId ?? '');
      if (
        existing.type === 'add_prize_winner' &&
        String((existing.payload.winner as { id?: string } | undefined)?.id ?? '') ===
          targetWinnerId
      ) {
        opsToRemoveIds.add(existing.opId);
      }
    }
  }

  const nextMirror = [
    ...currentMirror.filter((it) => !opsToRemoveIds.has(it.opId)),
    newItem,
  ];
  writeFallbackMirror(nextMirror);

  // Persist durably into IndexedDB
  try {
    const db = await openSyncDB();
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    const store = tx.objectStore(OUTBOX_STORE);
    for (const oldId of opsToRemoveIds) {
      store.delete(oldId);
    }
    store.put(newItem);
    await idbTxDone(tx);
  } catch {
    // Fallback mirror in localStorage already saved above
  }

  // Register Background Sync for when connectivity returns (even if app is closed)
  void registerBackgroundSync();

  return newItem;
}

export async function removeSyncOp(opId: string): Promise<void> {
  const nextMirror = readFallbackMirror().filter((item) => item.opId !== opId);
  writeFallbackMirror(nextMirror);

  try {
    const db = await openSyncDB();
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    tx.objectStore(OUTBOX_STORE).delete(opId);
    await idbTxDone(tx);
  } catch {
    // ignore
  }
}

export async function markSyncOpFailed(opId: string, errorMessage: string): Promise<void> {
  const now = Date.now();
  let updatedItem: SyncOutboxItem | null = null;
  const nextMirror = readFallbackMirror().map((item) => {
    if (item.opId !== opId) return item;
    updatedItem = {
      ...item,
      status: 'failed',
      retryCount: item.retryCount + 1,
      lastError: errorMessage,
      updatedAt: now,
    };
    return updatedItem;
  });
  writeFallbackMirror(nextMirror);

  if (!updatedItem) return;

  try {
    const db = await openSyncDB();
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    tx.objectStore(OUTBOX_STORE).put(updatedItem);
    await idbTxDone(tx);
  } catch {
    // ignore
  }
}

export async function clearMosqueOutbox(mosqueId: string): Promise<void> {
  const current = readFallbackMirror();
  const toDelete = current.filter((it) => it.mosqueId === mosqueId).map((it) => it.opId);
  writeFallbackMirror(current.filter((it) => it.mosqueId !== mosqueId));

  try {
    const db = await openSyncDB();
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    const store = tx.objectStore(OUTBOX_STORE);
    for (const opId of toDelete) {
      store.delete(opId);
    }
    await idbTxDone(tx);
  } catch {
    // ignore
  }
}

// ============================================================================
// Service Worker Auth Metadata & Background Sync Registration
// ============================================================================

export async function saveAuthMetaForSW(meta: Omit<SWAuthMeta, 'key' | 'updatedAt'>): Promise<void> {
  try {
    const db = await openSyncDB();
    const tx = db.transaction(AUTH_META_STORE, 'readwrite');
    tx.objectStore(AUTH_META_STORE).put({
      key: 'firebase_auth',
      ...meta,
      updatedAt: Date.now(),
    } as SWAuthMeta);
    await idbTxDone(tx);
  } catch {
    // ignore if IndexedDB is restricted
  }
}

export async function clearAuthMetaForSW(): Promise<void> {
  try {
    const db = await openSyncDB();
    const tx = db.transaction(AUTH_META_STORE, 'readwrite');
    tx.objectStore(AUTH_META_STORE).delete('firebase_auth');
    await idbTxDone(tx);
  } catch {
    // ignore
  }
}

interface SyncManagerLike {
  register: (tag: string) => Promise<void>;
}

/**
 * Registers the Web Background Sync API tag ('rijal-alfajr-sync') on the active
 * Service Worker so queued offline edits sync automatically when connectivity returns,
 * even if the PWA is closed (Chromium/Android/Desktop). Gracefully no-ops on Safari/iOS.
 */
export async function registerBackgroundSync(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const registration = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & {
      sync?: SyncManagerLike;
    };
    if (registration && registration.sync && typeof registration.sync.register === 'function') {
      await registration.sync.register(BACKGROUND_SYNC_TAG);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
