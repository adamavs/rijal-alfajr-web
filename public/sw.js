const CACHE_NAME = 'rijal-al-fajr-v21';
const SYNC_DB_NAME = 'rijal_al_fajr_sync_db';
const SYNC_DB_VERSION = 1;
const OUTBOX_STORE = 'outbox';
const AUTH_META_STORE = 'auth_meta';
const BACKGROUND_SYNC_TAG = 'rijal-alfajr-sync';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url)));
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isGoogleFonts =
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com';

  if (!isSameOrigin && !isGoogleFonts) return;

  // Network-First strategy: fetch fresh response, update cache, fallback to cache offline
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && (response.status === 200 || response.type === 'opaque')) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, responseClone).catch(() => {});
          });
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const fallbackIndex = await caches.match('./index.html');
          if (fallbackIndex) return fallbackIndex;
          const fallbackRoot = await caches.match('./');
          if (fallbackRoot) return fallbackRoot;
        }
        return new Response('Offline', {
          status: 503,
          statusText: 'Service Unavailable',
        });
      })
  );
});

// ============================================================================
// IndexedDB & Background Sync API (Uploads Offline Outbox Even When App Closed)
// ============================================================================

function openSyncDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SYNC_DB_NAME, SYNC_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        const store = db.createObjectStore(OUTBOX_STORE, { keyPath: 'opId' });
        store.createIndex('mosqueId', 'mosqueId', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(AUTH_META_STORE)) {
        db.createObjectStore(AUTH_META_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open Sync IndexedDB'));
  });
}

function idbReq(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IDB request failed'));
  });
}

function idbTxDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IDB tx failed'));
    tx.onabort = () => reject(tx.error || new Error('IDB tx aborted'));
  });
}

async function getAllOutboxItems(db) {
  const tx = db.transaction(OUTBOX_STORE, 'readonly');
  const items = await idbReq(tx.objectStore(OUTBOX_STORE).getAll());
  return (items || []).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

async function deleteOutboxItem(db, opId) {
  const tx = db.transaction(OUTBOX_STORE, 'readwrite');
  tx.objectStore(OUTBOX_STORE).delete(opId);
  await idbTxDone(tx);
}

async function putOutboxItem(db, item) {
  const tx = db.transaction(OUTBOX_STORE, 'readwrite');
  tx.objectStore(OUTBOX_STORE).put(item);
  await idbTxDone(tx);
}

async function getAuthMeta(db) {
  const tx = db.transaction(AUTH_META_STORE, 'readonly');
  return idbReq(tx.objectStore(AUTH_META_STORE).get('firebase_auth'));
}

async function saveAuthMeta(db, meta) {
  const tx = db.transaction(AUTH_META_STORE, 'readwrite');
  tx.objectStore(AUTH_META_STORE).put(meta);
  await idbTxDone(tx);
}

async function ensureFreshIdToken(db, meta) {
  if (!meta || !meta.projectId) return null;
  const now = Date.now();
  const isValid = meta.idToken && meta.tokenExpiresAt && now < meta.tokenExpiresAt - 120000;
  if (isValid) return meta.idToken;

  if (!meta.refreshToken || !meta.apiKey) {
    return meta.idToken || null;
  }

  const res = await fetch(
    `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(meta.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(meta.refreshToken)}`,
    }
  );

  if (!res.ok) {
    throw new Error(`Token refresh failed (${res.status})`);
  }

  const data = await res.json();
  const expiresInSec = Number(data.expires_in) || 3600;
  const updatedMeta = {
    ...meta,
    idToken: data.id_token,
    refreshToken: data.refresh_token || meta.refreshToken,
    tokenExpiresAt: Date.now() + expiresInSec * 1000,
    updatedAt: Date.now(),
  };
  await saveAuthMeta(db, updatedMeta);
  return updatedMeta.idToken;
}

function fsString(val) {
  return { stringValue: String(val ?? '') };
}

function fsInt(val) {
  return { integerValue: String(Math.trunc(Number(val) || 0)) };
}

function fsBool(val) {
  return { booleanValue: Boolean(val) };
}

function buildMaskQuery(fieldPaths, extraParams) {
  const params = new URLSearchParams();
  for (const path of fieldPaths) {
    params.append('updateMask.fieldPaths', path);
  }
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      params.append(k, String(v));
    }
  }
  return params.toString();
}

async function firestoreRestRequest(url, method, idToken, bodyObj, allowNotFound) {
  const headers = { 'Content-Type': 'application/json' };
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  const res = await fetch(url, {
    method,
    headers,
    body: bodyObj ? JSON.stringify(bodyObj) : undefined,
  });
  if (res.ok) return;
  if (allowNotFound && res.status === 404) return;
  const errText = await res.text().catch(() => '');
  throw new Error(`Firestore REST ${method} failed (${res.status}): ${errText.slice(0, 140)}`);
}

async function executeOutboxItemViaRest(item, projectId, idToken) {
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents`;
  const { mosqueId, type, payload } = item;
  const mPath = `${baseUrl}/mosques/${encodeURIComponent(mosqueId)}`;
  const now = Date.now();

  switch (type) {
    case 'upsert_student': {
      const s = payload.student;
      if (!s || !s.id) return;
      const fields = {
        id: fsInt(s.id),
        name: fsString(s.name),
        phone: fsString(s.phone),
        note: fsString(s.note),
        createdAt: fsInt(s.createdAt || now),
        updatedAt: fsInt(s.updatedAt || now),
      };
      const mask = [
        'id',
        'name',
        'phone',
        'note',
        'groupId',
        'pinnedSupervisorId',
        'createdAt',
        'updatedAt',
      ];
      if (typeof s.groupId === 'string' && s.groupId.trim()) {
        fields.groupId = fsString(s.groupId.trim());
      }
      if (typeof s.pinnedSupervisorId === 'string' && s.pinnedSupervisorId.trim()) {
        fields.pinnedSupervisorId = fsString(s.pinnedSupervisorId.trim());
      }
      if (s.uuid) {
        fields.uuid = fsString(s.uuid);
        mask.push('uuid');
      }
      const url = `${mPath}/students/${encodeURIComponent(String(s.id))}?${buildMaskQuery(mask)}`;
      await firestoreRestRequest(url, 'PATCH', idToken, { fields }, false);
      return;
    }

    case 'delete_student': {
      const studentId = String(payload.studentId);
      const delUrl = `${mPath}/students/${encodeURIComponent(studentId)}`;
      await firestoreRestRequest(delUrl, 'DELETE', idToken, null, true);

      const affectedDates = Array.isArray(payload.affectedDateKeys)
        ? payload.affectedDateKeys
        : [];
      for (const dateKey of affectedDates) {
        const mask = [`records.\`${studentId}\``, `adhkar.\`${studentId}\``, 'updatedAt'];
        const url = `${mPath}/attendance/${encodeURIComponent(String(dateKey))}?${buildMaskQuery(
          mask,
          { 'currentDocument.exists': 'true' }
        )}`;
        await firestoreRestRequest(
          url,
          'PATCH',
          idToken,
          { fields: { updatedAt: fsInt(now) } },
          true
        );
      }
      return;
    }

    case 'set_attendance': {
      const studentId = String(payload.studentId);
      const dateKey = String(payload.dateKey);
      const status = Number(payload.status);
      if (status === 0) {
        const mask = [`records.\`${studentId}\``, 'updatedAt'];
        const url = `${mPath}/attendance/${encodeURIComponent(dateKey)}?${buildMaskQuery(mask, {
          'currentDocument.exists': 'true',
        })}`;
        await firestoreRestRequest(
          url,
          'PATCH',
          idToken,
          { fields: { updatedAt: fsInt(now) } },
          true
        );
      } else {
        const mask = ['dateKey', 'updatedAt', `records.\`${studentId}\``];
        const url = `${mPath}/attendance/${encodeURIComponent(dateKey)}?${buildMaskQuery(mask)}`;
        await firestoreRestRequest(
          url,
          'PATCH',
          idToken,
          {
            fields: {
              dateKey: fsString(dateKey),
              updatedAt: fsInt(now),
              records: {
                mapValue: {
                  fields: {
                    [studentId]: fsInt(status),
                  },
                },
              },
            },
          },
          false
        );
      }
      return;
    }

    case 'set_morning_adhkar': {
      const studentId = String(payload.studentId);
      const dateKey = String(payload.dateKey);
      const enabled = Boolean(payload.enabled);
      if (!enabled) {
        const mask = [`adhkar.\`${studentId}\``, 'updatedAt'];
        const url = `${mPath}/attendance/${encodeURIComponent(dateKey)}?${buildMaskQuery(mask, {
          'currentDocument.exists': 'true',
        })}`;
        await firestoreRestRequest(
          url,
          'PATCH',
          idToken,
          { fields: { updatedAt: fsInt(now) } },
          true
        );
      } else {
        const mask = ['dateKey', 'updatedAt', `adhkar.\`${studentId}\``];
        const url = `${mPath}/attendance/${encodeURIComponent(dateKey)}?${buildMaskQuery(mask)}`;
        await firestoreRestRequest(
          url,
          'PATCH',
          idToken,
          {
            fields: {
              dateKey: fsString(dateKey),
              updatedAt: fsInt(now),
              adhkar: {
                mapValue: {
                  fields: {
                    [studentId]: fsBool(true),
                  },
                },
              },
            },
          },
          false
        );
      }
      return;
    }

    case 'mark_all_present': {
      const dateKey = String(payload.dateKey);
      const studentIds = Array.isArray(payload.studentIds) ? payload.studentIds : [];
      if (studentIds.length === 0) return;
      const recordFields = {};
      const mask = ['dateKey', 'updatedAt'];
      for (const sid of studentIds) {
        const k = String(sid);
        recordFields[k] = fsInt(1);
        mask.push(`records.\`${k}\``);
      }
      const url = `${mPath}/attendance/${encodeURIComponent(dateKey)}?${buildMaskQuery(mask)}`;
      await firestoreRestRequest(
        url,
        'PATCH',
        idToken,
        {
          fields: {
            dateKey: fsString(dateKey),
            updatedAt: fsInt(now),
            records: { mapValue: { fields: recordFields } },
          },
        },
        false
      );
      return;
    }

    case 'upsert_ambassador': {
      const amb = payload.ambassador;
      if (!amb || !amb.id) return;
      const fields = {
        id: fsInt(amb.id),
        name: fsString(amb.name),
        count: fsInt(Math.max(0, Number(amb.count) || 0)),
        note: fsString(amb.note || ''),
        createdAt: fsInt(amb.createdAt || now),
        updatedAt: fsInt(amb.updatedAt || now),
      };
      const mask = ['id', 'name', 'count', 'note', 'createdAt', 'updatedAt'];
      if (amb.uuid) {
        fields.uuid = fsString(amb.uuid);
        mask.push('uuid');
      }
      if (typeof amb.studentId === 'number' && Number.isFinite(amb.studentId)) {
        fields.studentId = fsInt(amb.studentId);
        mask.push('studentId');
      }
      const url = `${mPath}/ambassadors/${encodeURIComponent(String(amb.id))}?${buildMaskQuery(
        mask
      )}`;
      await firestoreRestRequest(url, 'PATCH', idToken, { fields }, false);
      return;
    }

    case 'delete_ambassador': {
      const ambId = String(payload.ambassadorId);
      const url = `${mPath}/ambassadors/${encodeURIComponent(ambId)}`;
      await firestoreRestRequest(url, 'DELETE', idToken, null, true);
      return;
    }

    case 'add_prize_winner': {
      const w = payload.winner;
      if (!w || !w.id) return;
      const fields = {
        id: fsString(w.id),
        studentId: fsInt(w.studentId),
        studentName: fsString(w.studentName),
        dateKey: fsString(w.dateKey),
        wonAt: fsInt(w.wonAt || now),
        updatedAt: fsInt(w.updatedAt || now),
      };
      const mask = ['id', 'studentId', 'studentName', 'dateKey', 'wonAt', 'updatedAt'];
      if (w.prizeNote) {
        fields.prizeNote = fsString(w.prizeNote);
        mask.push('prizeNote');
      }
      const url = `${mPath}/prizeWinners/${encodeURIComponent(String(w.id))}?${buildMaskQuery(
        mask
      )}`;
      await firestoreRestRequest(url, 'PATCH', idToken, { fields }, false);
      return;
    }

    case 'delete_prize_winner': {
      const winnerId = String(payload.winnerId);
      const url = `${mPath}/prizeWinners/${encodeURIComponent(winnerId)}`;
      await firestoreRestRequest(url, 'DELETE', idToken, null, true);
      return;
    }

    case 'clear_prize_winners': {
      const winnerIds = Array.isArray(payload.winnerIds) ? payload.winnerIds : [];
      for (const id of winnerIds) {
        const url = `${mPath}/prizeWinners/${encodeURIComponent(String(id))}`;
        await firestoreRestRequest(url, 'DELETE', idToken, null, true);
      }
      return;
    }

    case 'update_mosque_groups': {
      const rawGroups = Array.isArray(payload.groups) ? payload.groups : [];
      const values = rawGroups
        .filter((g) => g && typeof g.id === 'string' && g.id.trim() && typeof g.name === 'string' && g.name.trim())
        .map((g) => ({
          mapValue: {
            fields: {
              id: fsString(g.id.trim()),
              name: fsString(g.name.trim()),
            },
          },
        }));
      const url = `${mPath}?${buildMaskQuery(['groups', 'lastSyncAt'])}`;
      await firestoreRestRequest(
        url,
        'PATCH',
        idToken,
        {
          fields: {
            groups: { arrayValue: { values } },
            lastSyncAt: fsInt(now),
          },
        },
        false
      );
      return;
    }

    case 'update_mosque_auto_split': {
      const enableAutoSplit = Boolean(payload.enableAutoSplit);
      const rawSupervisors = Array.isArray(payload.supervisors) ? payload.supervisors : [];
      const values = rawSupervisors
        .filter(
          (g) =>
            g &&
            typeof g.id === 'string' &&
            g.id.trim() &&
            typeof g.name === 'string' &&
            g.name.trim()
        )
        .map((g) => ({
          mapValue: {
            fields: {
              id: fsString(g.id.trim()),
              name: fsString(g.name.trim()),
            },
          },
        }));
      const url = `${mPath}?${buildMaskQuery(['enableAutoSplit', 'supervisors', 'lastSyncAt'])}`;
      await firestoreRestRequest(
        url,
        'PATCH',
        idToken,
        {
          fields: {
            enableAutoSplit: fsBool(enableAutoSplit),
            supervisors: { arrayValue: { values } },
            lastSyncAt: fsInt(now),
          },
        },
        false
      );
      return;
    }

    default:
      return;
  }
}

async function runBackgroundOutboxSync() {
  const db = await openSyncDB();
  try {
    const items = await getAllOutboxItems(db);
    if (items.length === 0) return;

    const authMeta = await getAuthMeta(db);
    if (!authMeta || !authMeta.projectId) {
      // Cannot authenticate in background without saved auth metadata — retry when app opens
      return;
    }

    const idToken = await ensureFreshIdToken(db, authMeta);
    let syncedCount = 0;
    let firstError = null;
    const touchedMosqueIds = new Set();

    for (const item of items) {
      try {
        await executeOutboxItemViaRest(item, authMeta.projectId, idToken);
        await deleteOutboxItem(db, item.opId);
        syncedCount++;
        touchedMosqueIds.add(item.mosqueId);
      } catch (err) {
        const msg = err && err.message ? err.message : 'Background sync failed';
        if (!firstError) firstError = err;
        await putOutboxItem(db, {
          ...item,
          status: 'failed',
          retryCount: (item.retryCount || 0) + 1,
          lastError: msg,
          updatedAt: Date.now(),
        });
      }
    }

    // Touch lastSyncAt on mosques that received background updates
    const now = Date.now();
    for (const mosqueId of touchedMosqueIds) {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        authMeta.projectId
      )}/databases/(default)/documents/mosques/${encodeURIComponent(
        mosqueId
      )}?${buildMaskQuery(['lastSyncAt'])}`;
      await firestoreRestRequest(url, 'PATCH', idToken, { fields: { lastSyncAt: fsInt(now) } }, true).catch(
        () => {}
      );
    }

    const remaining = await getAllOutboxItems(db);

    // Notify any open windows so they refresh their outbox mirror & status badge
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      client.postMessage({
        type: 'BACKGROUND_SYNC_COMPLETE',
        syncedCount,
        remainingCount: remaining.length,
      });
    }

    if (firstError && remaining.length > 0) {
      // Rethrow so the browser Background Sync scheduler retries automatically
      throw firstError;
    }
  } finally {
    db.close();
  }
}

self.addEventListener('sync', (event) => {
  if (event.tag === BACKGROUND_SYNC_TAG) {
    event.waitUntil(runBackgroundOutboxSync());
  }
});
