import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, onIdTokenChanged, signOut } from 'firebase/auth';
import { ArrowRight, Building2, LogOut } from 'lucide-react';
import { auth, deleteSupervisorAuthAccount, firebaseConfig, SUPER_ADMIN_EMAIL } from './firebase';
import {
  ActiveTab,
  Ambassador,
  AttendanceRecord,
  AttendanceStatus,
  AttendanceStatusValue,
  CachedSession,
  DeviceDoc,
  MosqueAggregate,
  MosqueDoc,
  MosqueGroup,
  PrizeWinner,
  Student,
  SyncStatusSummary,
  ThemeMode,
} from './types';
import {
  formatArabicFullDate,
  formatArabicMonthYear,
  getTodayDate,
  toDateKey,
} from './utils/dates';
import {
  buildAttendanceIndex,
  buildMorningAdhkarIndex,
  getStatusFromIndex,
} from './utils/stats';
import {
  AppDataState,
  createEmptyAppDataState,
  exportBackupJsonFile,
  loadSelectedGroupForMosque,
  loadThemeMode,
  saveSelectedGroupForMosque,
  saveThemeMode,
  validateAndParseBackup,
} from './utils/storage';
import {
  buildWhatsAppAmbassadorsReport,
  buildWhatsAppDailyReport,
  copyTextToClipboard,
  exportMonthlyCsv,
  shareOrCopyReport,
} from './utils/reports';
import {
  ExcelExportScope,
  exportAllMosquesExcel,
  exportAmbassadorsExcel,
  exportMonthlyExcel,
} from './utils/excelExport';
import {
  buildFinalImportState,
  ExcelImportOptions,
  ExcelPreviewSummary,
  ParsedExcelWorkbook,
  parseExcelWorkbook,
} from './utils/excelImport';
import {
  deleteDeviceRecordInFirestore,
  deleteMosqueCompletely,
  forceLogoutDeviceInFirestore,
  importBackupToMosqueFirestore,
  loadCachedSession,
  loadMosqueLocalCache,
  markMosqueDeviceLoggedOut,
  mergeImportToMosqueFirestore,
  registerOrUpdateMosqueDevice,
  saveCachedSession,
  saveMosqueLocalCache,
  subscribeAllMosques,
  subscribeMosqueAmbassadors,
  subscribeMosqueBySupervisorEmail,
  subscribeMosqueData,
  subscribeMosqueDevices,
  subscribeMosquePrizeWinners,
  subscribeSingleDevice,
  updateMosqueMorningAdhkar,
  updateMosquePrizeWheel,
} from './services/firestoreService';
import {
  enqueueAndSyncOp,
  enqueueAndSyncOpsBatch,
  flushOutbox,
  refreshSyncStatusFromIDB,
  setSyncStatusScopeMosque,
  subscribeSyncStatus,
} from './services/syncEngine';
import {
  clearAuthMetaForSW,
  generateUniqueNumericId,
  generateUUID,
  getCachedPendingOpsSync,
  saveAuthMetaForSW,
} from './utils/syncQueueDB';
import {
  mergeAmbassadorsSafe,
  mergeAttendanceSafe,
  mergePrizeWinnersSafe,
  mergeStudentsSafe,
} from './utils/syncMerge';
import {
  collectDeviceInfo,
  consumeFreshLoginFlag,
  getOrCreateDeviceId,
  loadForcedLogoutMessage,
  saveForcedLogoutMessage,
} from './utils/deviceInfo';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { TopBar } from './components/TopBar';
import { NavigationBar } from './components/NavigationBar';
import { TodayView } from './components/TodayView';
import { MonthlyTableView } from './components/MonthlyTableView';
import { LeaderboardView } from './components/LeaderboardView';
import { AmbassadorsView } from './components/AmbassadorsView';
import { AmbassadorModal } from './components/AmbassadorModal';
import { StudentsView } from './components/StudentsView';
import { StudentModal } from './components/StudentModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { SettingsDrawer } from './components/SettingsDrawer';
import { Toast, ToastMessage } from './components/Toast';
import { LoginView } from './components/LoginView';
import { SuperAdminDashboard } from './components/SuperAdminDashboard';
import { AddMosqueModal } from './components/AddMosqueModal';
import { EditMosqueModal } from './components/EditMosqueModal';
import { MosqueDevicesModal } from './components/MosqueDevicesModal';
import { ExcelImportModal } from './components/ExcelImportModal';
import { PrizeWheelView } from './components/PrizeWheelView';
import { ManageGroupsModal } from './components/ManageGroupsModal';
import { GROUP_FILTER_ALL } from './components/GroupFilterBar';
import { computeAutoSplit, getMosqueSupervisors } from './utils/autoSplit';

function getInitialMosqueFromSession(session: CachedSession | null): MosqueDoc | null {
  if (!session?.mosqueId) return null;
  return {
    id: session.mosqueId,
    name: session.mosqueName ?? 'المسجد',
    supervisorEmail: session.email,
    enableMorningAdhkar: Boolean(session.enableMorningAdhkar),
    enablePrizeWheel: Boolean(session.enablePrizeWheel),
    enableAutoSplit: Boolean(session.enableAutoSplit),
    supervisors: session.supervisors ?? [],
    groups: session.groups ?? [],
    createdAt: 0,
    lastSyncAt: 0,
  };
}

export default function App() {
  // Hydrate immediately from localStorage so app opens offline with zero loading blocker
  const initialSession = useMemo(() => loadCachedSession(), []);
  const [session, setSession] = useState<CachedSession | null>(initialSession);
  const [authResolved, setAuthResolved] = useState<boolean>(() => Boolean(initialSession));
  const [unassignedSupervisorEmail, setUnassignedSupervisorEmail] = useState<string | null>(null);
  const [forcedLogoutNotice, setForcedLogoutNotice] = useState<string | null>(() =>
    loadForcedLogoutMessage()
  );

  // Active mosque (for supervisors: their mosque; for super admin: selected mosque or null for dashboard)
  const [activeMosque, setActiveMosque] = useState<MosqueDoc | null>(() =>
    getInitialMosqueFromSession(initialSession)
  );
  const activeMosqueRef = useRef<MosqueDoc | null>(activeMosque);
  useEffect(() => {
    activeMosqueRef.current = activeMosque;
  }, [activeMosque]);

  // Active mosque attendance & students state (hydrated immediately from per-mosque cache)
  const [data, setData] = useState<AppDataState>(() =>
    initialSession?.mosqueId
      ? loadMosqueLocalCache(initialSession.mosqueId)
      : createEmptyAppDataState()
  );

  // Super Admin aggregated data across all mosques
  const [allMosques, setAllMosques] = useState<MosqueDoc[]>([]);
  const [mosqueDataMap, setMosqueDataMap] = useState<Record<string, AppDataState>>({});
  const [mosqueDevicesMap, setMosqueDevicesMap] = useState<Record<string, DeviceDoc[]>>({});
  const [isAddMosqueOpen, setIsAddMosqueOpen] = useState(false);
  const [editingMosque, setEditingMosque] = useState<MosqueDoc | null>(null);
  const [deletingMosque, setDeletingMosque] = useState<MosqueDoc | null>(null);
  const [isDeletingMosque, setIsDeletingMosque] = useState(false);
  const [viewingDevicesMosqueId, setViewingDevicesMosqueId] = useState<string | null>(null);
  const [isExportingAllExcel, setIsExportingAllExcel] = useState(false);

  // Connectivity, Firestore pending writes & IndexedDB Outbox Sync Status
  const isOnline = useOnlineStatus();
  const [pendingSources, setPendingSources] = useState<Record<string, boolean>>({});
  const hasPendingWrites = useMemo(
    () => Object.values(pendingSources).some(Boolean),
    [pendingSources]
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatusSummary>({
    pendingCount: 0,
    failedCount: 0,
    isSyncing: false,
    lastError: null,
  });

  const setPendingFlag = useCallback((key: string, pending: boolean) => {
    setPendingSources((prev) => {
      if (Boolean(prev[key]) === pending) return prev;
      return { ...prev, [key]: pending };
    });
  }, []);

  useEffect(() => {
    setSyncStatusScopeMosque(activeMosque?.id);
  }, [activeMosque?.id]);

  useEffect(() => {
    const unsub = subscribeSyncStatus(setSyncStatus);
    void refreshSyncStatusFromIDB(activeMosqueRef.current?.id);
    return unsub;
  }, []);

  // Theme & Navigation state
  const [theme, setTheme] = useState<ThemeMode>(() => loadThemeMode());
  const [activeTab, setActiveTab] = useState<ActiveTab>('today');

  // Date & Selected Month
  const [todayDate, setTodayDate] = useState<Date>(() => getTodayDate());
  const todayKey = useMemo(() => toDateKey(todayDate), [todayDate]);
  const todayDateLabel = useMemo(() => formatArabicFullDate(todayDate), [todayDate]);

  const [selectedYear, setSelectedYear] = useState<number>(() => todayDate.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(() => todayDate.getMonth());

  // Modals & Drawer
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isStudentModalOpen, setIsStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [deletingStudent, setDeletingStudent] = useState<Student | null>(null);
  const [isAmbassadorModalOpen, setIsAmbassadorModalOpen] = useState(false);
  const [editingAmbassador, setEditingAmbassador] = useState<Ambassador | null>(null);
  const [deletingAmbassador, setDeletingAmbassador] = useState<Ambassador | null>(null);
  const [parsedExcelWorkbook, setParsedExcelWorkbook] = useState<ParsedExcelWorkbook | null>(null);
  const [isImportingExcel, setIsImportingExcel] = useState(false);
  const [managingGroupsMosqueId, setManagingGroupsMosqueId] = useState<string | null>(null);

  // Per-device selected supervisor/group filter for TodayView
  const [selectedTodayGroupId, setSelectedTodayGroupId] = useState<string>(() =>
    initialSession?.mosqueId
      ? loadSelectedGroupForMosque(initialSession.mosqueId)
      : GROUP_FILTER_ALL
  );

  useEffect(() => {
    if (activeMosque?.id) {
      setSelectedTodayGroupId(loadSelectedGroupForMosque(activeMosque.id));
    } else {
      setSelectedTodayGroupId(GROUP_FILTER_ALL);
    }
  }, [activeMosque?.id]);

  const handleSelectTodayGroup = useCallback((groupId: string) => {
    setSelectedTodayGroupId(groupId);
    const mosqueId = activeMosqueRef.current?.id;
    if (mosqueId) {
      saveSelectedGroupForMosque(mosqueId, groupId);
    }
  }, []);

  // Automatically fall back to 'today' if Prize Wheel is disabled for the active mosque
  useEffect(() => {
    if (!activeMosque?.enablePrizeWheel && activeTab === 'prize_wheel') {
      setActiveTab('today');
    }
  }, [activeMosque?.enablePrizeWheel, activeTab]);

  // Toast
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'success') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), text, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3400);
  }, []);

  // Apply & persist theme
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0B182E' : '#0F264A');
    }
    saveThemeMode(theme);
  }, [theme]);

  // Midnight rollover check
  useEffect(() => {
    const timer = window.setInterval(() => {
      const fresh = getTodayDate();
      if (toDateKey(fresh) !== todayKey) {
        setTodayDate(fresh);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [todayKey]);

  // Mirror Firebase Auth ID & Refresh tokens into IndexedDB so Service Worker
  // Background Sync can push queued edits even when the PWA is completely closed.
  useEffect(() => {
    const unsubToken = onIdTokenChanged(auth, (firebaseUser) => {
      if (!firebaseUser) {
        void clearAuthMetaForSW();
        return;
      }
      firebaseUser
        .getIdTokenResult()
        .then((result) => {
          const expiresAt = Date.parse(result.expirationTime) || Date.now() + 3600_000;
          return saveAuthMetaForSW({
            projectId: firebaseConfig.projectId,
            apiKey: firebaseConfig.apiKey,
            idToken: result.token,
            refreshToken: firebaseUser.refreshToken,
            tokenExpiresAt: expiresAt,
          });
        })
        .catch(() => {});
    });
    return () => unsubToken();
  }, []);

  // Fallback Auto-Sync Triggers for Safari/iOS and all browsers when connectivity
  // returns or the app returns to foreground (no page reload needed).
  useEffect(() => {
    const triggerReconnectFlush = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const mosqueId = activeMosqueRef.current?.id;
      void flushOutbox(mosqueId).then((res) => {
        if (res.syncedCount > 0) {
          showToast(
            `تمت مزامنة ${res.syncedCount} تعديلات معلّقة مع السحابة بنجاح.`,
            'success'
          );
        }
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerReconnectFlush();
      }
    };

    window.addEventListener('online', triggerReconnectFlush);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('online', triggerReconnectFlush);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [showToast]);

  const handleRetrySync = useCallback(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showToast(
        'الجهاز غير متصل بالإنترنت حالياً — محفوظ محلياً وسيتم الرفع تلقائياً فور عودة الاتصال.',
        'info'
      );
      return;
    }
    const mosqueId = activeMosqueRef.current?.id;
    void flushOutbox(mosqueId).then((res) => {
      if (res.didAllSucceed && res.syncedCount > 0) {
        showToast(`تمت مزامنة ${res.syncedCount} تعديلات معلّقة مع السحابة بنجاح.`, 'success');
      } else if (res.didAllSucceed) {
        showToast('جميع البيانات متزامنة مع السحابة.', 'success');
      } else {
        showToast(
          'تعذّر رفع بعض التعديلات حالياً — تم الإبقاء عليها بأمان وستُعاد المحاولة تلقائياً.',
          'error'
        );
      }
    });
  }, [showToast]);

  // =========================================================================
  // Firebase Authentication Listener (with Offline Cached Session Continuity)
  // =========================================================================
  useEffect(() => {
    let unsubSupervisorMosque: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (firebaseUser) => {
      if (unsubSupervisorMosque) {
        unsubSupervisorMosque();
        unsubSupervisorMosque = null;
      }

      if (!firebaseUser) {
        setSession(null);
        setActiveMosque(null);
        setData(createEmptyAppDataState());
        setAllMosques([]);
        setMosqueDataMap({});
        setUnassignedSupervisorEmail(null);
        setPendingSources({});
        saveCachedSession(null);
        setAuthResolved(true);
        return;
      }

      const email = (firebaseUser.email ?? '').trim().toLowerCase();
      const isSuperAdmin = email === SUPER_ADMIN_EMAIL;
      setUnassignedSupervisorEmail(null);

      if (isSuperAdmin) {
        const currentMosque = activeMosqueRef.current;
        const nextSession: CachedSession = {
          uid: firebaseUser.uid,
          email,
          role: 'super_admin',
          mosqueId: currentMosque?.id ?? null,
          mosqueName: currentMosque?.name ?? null,
          enableMorningAdhkar: Boolean(currentMosque?.enableMorningAdhkar),
          enablePrizeWheel: Boolean(currentMosque?.enablePrizeWheel),
          enableAutoSplit: Boolean(currentMosque?.enableAutoSplit),
          supervisors: currentMosque?.supervisors ?? [],
          groups: currentMosque?.groups ?? [],
        };
        setSession(nextSession);
        saveCachedSession(nextSession);
        setAuthResolved(true);
        return;
      }

      // Supervisor account: look up their assigned mosque in Firestore
      const existingCached = loadCachedSession();
      const matchingCachedMosque =
        existingCached &&
        existingCached.email === email &&
        existingCached.role === 'supervisor' &&
        existingCached.mosqueId
          ? existingCached
          : null;

      if (matchingCachedMosque) {
        setSession(matchingCachedMosque);
        setAuthResolved(true);
      } else {
        setSession({
          uid: firebaseUser.uid,
          email,
          role: 'supervisor',
          mosqueId: null,
          mosqueName: null,
        });
      }

      unsubSupervisorMosque = subscribeMosqueBySupervisorEmail(
        email,
        (mosque, pending, fromCache) => {
          setPendingFlag('supervisor_mosque', pending);
          if (mosque) {
            setUnassignedSupervisorEmail(null);
            setActiveMosque(mosque);
            const nextSession: CachedSession = {
              uid: firebaseUser.uid,
              email,
              role: 'supervisor',
              mosqueId: mosque.id,
              mosqueName: mosque.name,
              enableMorningAdhkar: Boolean(mosque.enableMorningAdhkar),
              enablePrizeWheel: Boolean(mosque.enablePrizeWheel),
              enableAutoSplit: Boolean(mosque.enableAutoSplit),
              supervisors: mosque.supervisors ?? [],
              groups: mosque.groups ?? [],
            };
            setSession(nextSession);
            saveCachedSession(nextSession);
            setAuthResolved(true);
          } else if (!fromCache) {
            // Server explicitly confirmed no mosque matches this supervisor email
            setActiveMosque(null);
            setUnassignedSupervisorEmail(email);
            setAuthResolved(true);
          } else if (!matchingCachedMosque) {
            setAuthResolved(true);
          }
        },
        () => {
          setAuthResolved(true);
        }
      );
    });

    return () => {
      if (unsubSupervisorMosque) unsubSupervisorMosque();
      unsubAuth();
    };
  }, [setPendingFlag]);

  // =========================================================================
  // Active Mosque Live Data Subscription (Push-Before-Pull + Safe Merge by ID)
  // =========================================================================
  useEffect(() => {
    const mosqueId = activeMosque?.id;
    if (!mosqueId) {
      setPendingFlag('active_students', false);
      setPendingFlag('active_attendance', false);
      setPendingFlag('active_ambassadors', false);
      setPendingFlag('active_prize_winners', false);
      return;
    }

    let cancelled = false;
    let unsubMain: (() => void) | null = null;
    let unsubAmbassadors: (() => void) | null = null;
    let unsubPrizeWinners: (() => void) | null = null;

    // 1. Hydrate immediately from per-mosque local mirror + overlay any pending IndexedDB ops
    const cachedInitial = loadMosqueLocalCache(mosqueId);
    const syncPendingInitial = getCachedPendingOpsSync(mosqueId);
    const hydratedInitial: AppDataState = {
      students: mergeStudentsSafe(cachedInitial.students, cachedInitial.students, syncPendingInitial),
      attendance: mergeAttendanceSafe(
        cachedInitial.attendance,
        cachedInitial.attendance,
        syncPendingInitial
      ),
      ambassadors: mergeAmbassadorsSafe(
        cachedInitial.ambassadors,
        cachedInitial.ambassadors,
        syncPendingInitial
      ),
      prizeWinners: mergePrizeWinnersSafe(
        cachedInitial.prizeWinners ?? [],
        cachedInitial.prizeWinners ?? [],
        syncPendingInitial
      ),
    };
    setData(hydratedInitial);

    const startPushThenPull = async () => {
      // Hydrate true IndexedDB outbox (reconciles any background SW syncs)
      const pendingOps = await refreshSyncStatusFromIDB(mosqueId);
      if (cancelled) return;

      // Overlay true IDB pending ops onto local state immediately
      if (pendingOps.length > 0) {
        setData((prev) => {
          const overlaid: AppDataState = {
            students: mergeStudentsSafe(prev.students, prev.students, pendingOps),
            attendance: mergeAttendanceSafe(prev.attendance, prev.attendance, pendingOps),
            ambassadors: mergeAmbassadorsSafe(prev.ambassadors, prev.ambassadors, pendingOps),
            prizeWinners: mergePrizeWinnersSafe(
              prev.prizeWinners ?? [],
              prev.prizeWinners ?? [],
              pendingOps
            ),
          };
          saveMosqueLocalCache(mosqueId, overlaid);
          return overlaid;
        });

        // 2. PUSH-BEFORE-PULL: Always push pending offline mutations first when online!
        if (typeof navigator === 'undefined' || navigator.onLine) {
          await flushOutbox(mosqueId);
          if (cancelled) return;
        }
      }

      // 3. PULL with Safe Merge by ID: Never blindly overwrite local pending items
      unsubMain = subscribeMosqueData(
        mosqueId,
        (remoteStudents, pending) => {
          if (cancelled) return;
          setPendingFlag('active_students', pending);
          const currentPending = getCachedPendingOpsSync(mosqueId);
          setData((prev) => {
            const mergedStudents = mergeStudentsSafe(prev.students, remoteStudents, currentPending);
            const next: AppDataState = {
              ...prev,
              students: mergedStudents,
            };
            saveMosqueLocalCache(mosqueId, next);
            return next;
          });
        },
        (remoteAttendance, pending) => {
          if (cancelled) return;
          setPendingFlag('active_attendance', pending);
          const currentPending = getCachedPendingOpsSync(mosqueId);
          setData((prev) => {
            const mergedAttendance = mergeAttendanceSafe(
              prev.attendance,
              remoteAttendance,
              currentPending
            );
            const next: AppDataState = {
              ...prev,
              attendance: mergedAttendance,
            };
            saveMosqueLocalCache(mosqueId, next);
            return next;
          });
        },
        () => {
          // Keep local cache & outbox intact on transient Firestore errors
        }
      );

      unsubAmbassadors = subscribeMosqueAmbassadors(
        mosqueId,
        (remoteAmbassadors, pending) => {
          if (cancelled) return;
          setPendingFlag('active_ambassadors', pending);
          const currentPending = getCachedPendingOpsSync(mosqueId);
          setData((prev) => {
            const mergedAmbassadors = mergeAmbassadorsSafe(
              prev.ambassadors,
              remoteAmbassadors,
              currentPending
            );
            const next: AppDataState = {
              ...prev,
              ambassadors: mergedAmbassadors,
            };
            saveMosqueLocalCache(mosqueId, next);
            return next;
          });
        },
        () => {}
      );

      unsubPrizeWinners = subscribeMosquePrizeWinners(
        mosqueId,
        (remotePrizeWinners, pending) => {
          if (cancelled) return;
          setPendingFlag('active_prize_winners', pending);
          const currentPending = getCachedPendingOpsSync(mosqueId);
          setData((prev) => {
            const mergedWinners = mergePrizeWinnersSafe(
              prev.prizeWinners ?? [],
              remotePrizeWinners,
              currentPending
            );
            const next: AppDataState = {
              ...prev,
              prizeWinners: mergedWinners,
            };
            saveMosqueLocalCache(mosqueId, next);
            return next;
          });
        },
        () => {}
      );
    };

    void startPushThenPull();

    return () => {
      cancelled = true;
      if (unsubMain) unsubMain();
      if (unsubAmbassadors) unsubAmbassadors();
      if (unsubPrizeWinners) unsubPrizeWinners();
    };
  }, [activeMosque?.id, setPendingFlag]);

  // =========================================================================
  // Supervisor Device Tracking & Remote Force-Logout Listener
  // (Strictly excludes Super Admin dkstrmoh@gmail.com)
  // =========================================================================
  useEffect(() => {
    const mosqueId = activeMosque?.id;
    const isSupervisorSession =
      session?.role === 'supervisor' &&
      session.email.trim().toLowerCase() !== SUPER_ADMIN_EMAIL;

    if (!mosqueId || !isSupervisorSession) return;

    const deviceId = getOrCreateDeviceId();
    const isFreshLogin = consumeFreshLoginFlag();
    let cancelled = false;
    let kicked = false;

    const syncDeviceRecord = async (fresh: boolean) => {
      const info = await collectDeviceInfo();
      if (cancelled || kicked) return;
      await registerOrUpdateMosqueDevice(mosqueId, info, fresh);
    };

    // Register/update device on open or login
    syncDeviceRecord(isFreshLogin);

    // Refresh lastActiveAt when connection returns (without clearing forceLogout)
    const handleBackOnline = () => {
      syncDeviceRecord(false);
    };
    window.addEventListener('online', handleBackOnline);

    // Watch this device's Firestore document for remote forceLogout === true
    const unsubDevice = subscribeSingleDevice(mosqueId, deviceId, (deviceDoc) => {
      if (cancelled || kicked) return;
      if (deviceDoc?.forceLogout === true) {
        kicked = true;
        const kickMsg = 'تم إنهاء الجلسة من قِبل المشرف العام';
        saveForcedLogoutMessage(kickMsg);
        setForcedLogoutNotice(kickMsg);

        markMosqueDeviceLoggedOut(mosqueId, deviceId).finally(() => {
          saveCachedSession(null);
          signOut(auth).catch(() => {});
          setSession(null);
          setActiveMosque(null);
          setData(createEmptyAppDataState());
          setUnassignedSupervisorEmail(null);
        });
      }
    });

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleBackOnline);
      unsubDevice();
    };
  }, [activeMosque?.id, session?.role, session?.email]);

  // =========================================================================
  // Super Admin: Subscribe to All Mosques + Subcollections for Dashboard
  // =========================================================================
  const isSuperAdmin = session?.role === 'super_admin';

  useEffect(() => {
    if (!isSuperAdmin) return;

    const unsubMosques = subscribeAllMosques(
      (mosques, pending) => {
        setAllMosques(mosques);
        setPendingFlag('all_mosques', pending);
        const currentOpenId = activeMosqueRef.current?.id;
        if (currentOpenId) {
          const matched = mosques.find((m) => m.id === currentOpenId);
          if (matched) {
            setActiveMosque(matched);
          }
        }
      },
      () => {}
    );

    return () => {
      unsubMosques();
      setPendingFlag('all_mosques', false);
    };
  }, [isSuperAdmin, setPendingFlag]);

  // Subscribe to each mosque's students, attendance & devices when Super Admin is signed in
  const mosqueUnsubsRef = useRef<Map<string, () => void>>(new Map());

  useEffect(() => {
    if (!isSuperAdmin) {
      for (const unsub of mosqueUnsubsRef.current.values()) unsub();
      mosqueUnsubsRef.current.clear();
      return;
    }

    const activeIds = new Set(allMosques.map((m) => m.id));

    // Clean up removed mosques
    for (const [id, unsub] of mosqueUnsubsRef.current.entries()) {
      if (!activeIds.has(id)) {
        unsub();
        mosqueUnsubsRef.current.delete(id);
      }
    }

    // Attach listeners for newly discovered mosques
    for (const mosque of allMosques) {
      if (mosqueUnsubsRef.current.has(mosque.id)) continue;

      // Seed map with local cache immediately
      const cached = loadMosqueLocalCache(mosque.id);
      setMosqueDataMap((prev) => (prev[mosque.id] ? prev : { ...prev, [mosque.id]: cached }));

      const unsubData = subscribeMosqueData(
        mosque.id,
        (students, pending) => {
          setPendingFlag(`m_stu_${mosque.id}`, pending);
          const pendingOps = getCachedPendingOpsSync(mosque.id);
          setMosqueDataMap((prev) => {
            const current = prev[mosque.id] ?? createEmptyAppDataState();
            const mergedStudents = mergeStudentsSafe(current.students, students, pendingOps);
            const updated = { ...current, students: mergedStudents };
            saveMosqueLocalCache(mosque.id, updated);
            return { ...prev, [mosque.id]: updated };
          });
        },
        (attendance, pending) => {
          setPendingFlag(`m_att_${mosque.id}`, pending);
          const pendingOps = getCachedPendingOpsSync(mosque.id);
          setMosqueDataMap((prev) => {
            const current = prev[mosque.id] ?? createEmptyAppDataState();
            const mergedAttendance = mergeAttendanceSafe(
              current.attendance,
              attendance,
              pendingOps
            );
            const updated = { ...current, attendance: mergedAttendance };
            saveMosqueLocalCache(mosque.id, updated);
            return { ...prev, [mosque.id]: updated };
          });
        },
        () => {}
      );

      const unsubDevices = subscribeMosqueDevices(
        mosque.id,
        (devices, pending) => {
          setPendingFlag(`m_dev_${mosque.id}`, pending);
          setMosqueDevicesMap((prev) => ({ ...prev, [mosque.id]: devices }));
        },
        () => {}
      );

      mosqueUnsubsRef.current.set(mosque.id, () => {
        unsubData();
        unsubDevices();
      });
    }
  }, [isSuperAdmin, allMosques, setPendingFlag]);

  // Cleanup all sub-listeners on unmount
  useEffect(() => {
    return () => {
      for (const unsub of mosqueUnsubsRef.current.values()) unsub();
      mosqueUnsubsRef.current.clear();
    };
  }, []);

  const mosqueAggregates = useMemo<MosqueAggregate[]>(() => {
    return allMosques.map((mosque) => {
      const mData = mosqueDataMap[mosque.id] ?? createEmptyAppDataState();
      const devices = mosqueDevicesMap[mosque.id] ?? [];
      return {
        mosque,
        students: mData.students,
        attendance: mData.attendance,
        devices,
      };
    });
  }, [allMosques, mosqueDataMap, mosqueDevicesMap]);

  const viewingDevicesAggregate = useMemo(() => {
    if (!viewingDevicesMosqueId) return null;
    return mosqueAggregates.find((a) => a.mosque.id === viewingDevicesMosqueId) ?? null;
  }, [viewingDevicesMosqueId, mosqueAggregates]);

  // =========================================================================
  // Derived Active Mosque Metrics
  // =========================================================================
  const attendanceIndex = useMemo(
    () => buildAttendanceIndex(data.attendance),
    [data.attendance]
  );

  const morningAdhkarIndex = useMemo(
    () => buildMorningAdhkarIndex(data.attendance),
    [data.attendance]
  );

  const todayStats = useMemo(() => {
    let present = 0;
    for (const s of data.students) {
      if (getStatusFromIndex(attendanceIndex, s.id, todayKey) === AttendanceStatus.PRESENT) {
        present++;
      }
    }
    const total = data.students.length;
    const percent = total > 0 ? Math.floor((present * 100) / total) : 0;
    return { present, total, percent };
  }, [data.students, attendanceIndex, todayKey]);

  const monthLabel = useMemo(
    () => formatArabicMonthYear(selectedYear, selectedMonth),
    [selectedYear, selectedMonth]
  );

  // =========================================================================
  // Super Admin Navigation Between Dashboard and Mosque
  // =========================================================================
  const handleSelectMosque = useCallback(
    (mosque: MosqueDoc) => {
      setActiveMosque(mosque);
      setActiveTab('today');
      if (session) {
        const updatedSession: CachedSession = {
          ...session,
          mosqueId: mosque.id,
          mosqueName: mosque.name,
          enableMorningAdhkar: Boolean(mosque.enableMorningAdhkar),
          enablePrizeWheel: Boolean(mosque.enablePrizeWheel),
          enableAutoSplit: Boolean(mosque.enableAutoSplit),
          supervisors: mosque.supervisors ?? [],
          groups: mosque.groups ?? [],
        };
        setSession(updatedSession);
        saveCachedSession(updatedSession);
      }
    },
    [session]
  );

  const handleBackToAdminDashboard = useCallback(() => {
    setActiveMosque(null);
    if (session) {
      const updatedSession: CachedSession = {
        ...session,
        mosqueId: null,
        mosqueName: null,
        enableMorningAdhkar: false,
        enablePrizeWheel: false,
        enableAutoSplit: false,
        supervisors: [],
        groups: [],
      };
      setSession(updatedSession);
      saveCachedSession(updatedSession);
    }
  }, [session]);

  const handleSignOut = useCallback(async () => {
    try {
      // Mark supervisor's device as logged_out before signing out (excludes Super Admin)
      if (
        session?.role === 'supervisor' &&
        session.email.trim().toLowerCase() !== SUPER_ADMIN_EMAIL &&
        activeMosqueRef.current?.id
      ) {
        await markMosqueDeviceLoggedOut(activeMosqueRef.current.id, getOrCreateDeviceId());
      }

      saveForcedLogoutMessage(null);
      setForcedLogoutNotice(null);
      saveCachedSession(null);
      void clearAuthMetaForSW();
      await signOut(auth);
      setSession(null);
      setActiveMosque(null);
      setData(createEmptyAppDataState());
      setUnassignedSupervisorEmail(null);
    } catch {
      showToast('حدث خطأ أثناء تسجيل الخروج.', 'error');
    }
  }, [session?.role, session?.email, showToast]);

  const handleForceLogoutDevice = useCallback(
    async (mosqueId: string, device: DeviceDoc) => {
      try {
        await forceLogoutDeviceInFirestore(mosqueId, device.deviceId);
        showToast(
          `تم إرسال أمر إنهاء الجلسة للجهاز «${device.deviceName}».`,
          'info'
        );
      } catch {
        showToast('تعذّر إرسال أمر إنهاء الجلسة، يرجى المحاولة مرة أخرى.', 'error');
      }
    },
    [showToast]
  );

  const handleDeleteDeviceRecord = useCallback(
    async (mosqueId: string, device: DeviceDoc) => {
      try {
        await deleteDeviceRecordInFirestore(mosqueId, device.deviceId);
        showToast(`تم حذف سجل الجهاز «${device.deviceName}» من القائمة.`, 'info');
      } catch {
        showToast('تعذّر حذف سجل الجهاز.', 'error');
      }
    },
    [showToast]
  );

  const handleCopyMosqueCredentials = useCallback(
    async (mosque: MosqueDoc) => {
      const appUrl =
        typeof window !== 'undefined'
          ? `${window.location.origin}${window.location.pathname}`
          : '';
      const passwordLine = mosque.supervisorPassword
        ? `🔑 كلمة المرور: ${mosque.supervisorPassword}`
        : '🔑 كلمة المرور: (غير محفوظة — يرجى تحديثها من لوحة المشرف العام)';

      const message = [
        `🌙 *بيانات الدخول لتطبيق رجال الفجر*`,
        `🕌 *المسجد:* ${mosque.name}`,
        `🔗 *رابط التطبيق:* ${appUrl}`,
        `📧 *البريد الإلكتروني:* ${mosque.supervisorEmail}`,
        passwordLine,
        `━━━━━━━━━━━━━━━━━━━━`,
        `✨ نسأل الله لكم التوفيق والإعانة في متابعة رجال الفجر 🤲`,
      ].join('\n');

      const copied = await copyTextToClipboard(message);
      if (copied) {
        showToast(`تم نسخ بيانات الدخول الخاصة بـ «${mosque.name}».`, 'success');
      } else {
        showToast('تعذّر النسخ التلقائي، يرجى المحاولة مرة أخرى.', 'error');
      }
    },
    [showToast]
  );

  const handleConfirmDeleteMosque = useCallback(async () => {
    if (!deletingMosque) return;
    const target = deletingMosque;
    setIsDeletingMosque(true);

    try {
      // 1 & 2. Delete all subcollections (students, attendance) via writeBatch + mosque doc
      await deleteMosqueCompletely(target.id);

      // 3. Best-effort deletion of the supervisor's Firebase Auth account if password is saved
      if (target.supervisorPassword && (typeof navigator === 'undefined' || navigator.onLine)) {
        await deleteSupervisorAuthAccount(
          target.supervisorEmail,
          target.supervisorPassword
        );
      }

      setDeletingMosque(null);
      showToast(`تم حذف «${target.name}» وجميع طلابه وسجلاته نهائياً.`, 'info');
    } catch {
      showToast('حدث خطأ أثناء حذف المسجد، يرجى المحاولة مرة أخرى.', 'error');
    } finally {
      setIsDeletingMosque(false);
    }
  }, [deletingMosque, showToast]);

  const handleToggleMosqueMorningAdhkar = useCallback(
    async (mosque: MosqueDoc, enabled: boolean) => {
      setAllMosques((prev) =>
        prev.map((m) => (m.id === mosque.id ? { ...m, enableMorningAdhkar: enabled } : m))
      );
      if (activeMosqueRef.current?.id === mosque.id) {
        setActiveMosque((prev) => (prev ? { ...prev, enableMorningAdhkar: enabled } : prev));
      }
      try {
        await updateMosqueMorningAdhkar(mosque.id, enabled);
        showToast(
          enabled
            ? `تم تفعيل كشف أذكار الصباح لـ «${mosque.name}».`
            : `تم إيقاف كشف أذكار الصباح لـ «${mosque.name}».`,
          'info'
        );
      } catch {
        showToast('تعذّر تحديث إعداد أذكار الصباح، يرجى المحاولة مرة أخرى.', 'error');
      }
    },
    [showToast]
  );

  const handleToggleMosquePrizeWheel = useCallback(
    async (mosque: MosqueDoc, enabled: boolean) => {
      setAllMosques((prev) =>
        prev.map((m) => (m.id === mosque.id ? { ...m, enablePrizeWheel: enabled } : m))
      );
      if (activeMosqueRef.current?.id === mosque.id) {
        setActiveMosque((prev) => (prev ? { ...prev, enablePrizeWheel: enabled } : prev));
        if (!enabled) {
          setActiveTab((prev) => (prev === 'prize_wheel' ? 'today' : prev));
        }
      }
      try {
        await updateMosquePrizeWheel(mosque.id, enabled);
        showToast(
          enabled
            ? `تم تفعيل دولاب القرعة لـ «${mosque.name}».`
            : `تم إيقاف دولاب القرعة لـ «${mosque.name}».`,
          'info'
        );
      } catch {
        showToast('تعذّر تحديث إعداد دولاب القرعة، يرجى المحاولة مرة أخرى.', 'error');
      }
    },
    [showToast]
  );

  // =========================================================================
  // Automatic Continuous Multi-Supervisor Split (Outbox-Backed)
  // =========================================================================
  const activeAutoSplit = useMemo(
    () =>
      computeAutoSplit(
        data.students,
        getMosqueSupervisors(activeMosque),
        Boolean(activeMosque?.enableAutoSplit)
      ),
    [data.students, activeMosque]
  );

  const managingGroupsTarget = useMemo(() => {
    if (!managingGroupsMosqueId) return null;
    if (activeMosque?.id === managingGroupsMosqueId) {
      return {
        mosque: activeMosque,
        students: data.students,
      };
    }
    const matchedAgg = mosqueAggregates.find((a) => a.mosque.id === managingGroupsMosqueId);
    if (matchedAgg) {
      return {
        mosque: matchedAgg.mosque,
        students: matchedAgg.students,
      };
    }
    return null;
  }, [managingGroupsMosqueId, activeMosque, data.students, mosqueAggregates]);

  const applyMosqueAutoSplitUpdate = useCallback(
    (
      targetMosqueId: string,
      nextEnabled: boolean,
      nextSupervisors: MosqueGroup[],
      deletedSupervisorIds: string[],
      mosqueDisplayName?: string
    ) => {
      const now = Date.now();
      const effectiveSupervisors =
        nextSupervisors.length >= 2
          ? nextSupervisors
          : getMosqueSupervisors({ supervisors: nextSupervisors });

      // 1. Optimistically update mosque docs & cached session
      setAllMosques((prev) =>
        prev.map((m) =>
          m.id === targetMosqueId
            ? {
                ...m,
                enableAutoSplit: nextEnabled,
                supervisors: effectiveSupervisors,
              }
            : m
        )
      );

      if (activeMosqueRef.current?.id === targetMosqueId) {
        setActiveMosque((prev) =>
          prev
            ? {
                ...prev,
                enableAutoSplit: nextEnabled,
                supervisors: effectiveSupervisors,
              }
            : prev
        );
        setSession((prev) => {
          if (!prev || prev.mosqueId !== targetMosqueId) return prev;
          const updated: CachedSession = {
            ...prev,
            enableAutoSplit: nextEnabled,
            supervisors: effectiveSupervisors,
          };
          saveCachedSession(updated);
          return updated;
        });

        if (!nextEnabled || deletedSupervisorIds.includes(selectedTodayGroupId)) {
          setSelectedTodayGroupId(GROUP_FILTER_ALL);
          saveSelectedGroupForMosque(targetMosqueId, GROUP_FILTER_ALL);
        }
      }

      // 2. Enqueue durable outbox op for mosque auto-split settings
      enqueueAndSyncOp({
        mosqueId: targetMosqueId,
        type: 'update_mosque_auto_split',
        entityKey: 'mosque_auto_split',
        payload: {
          enableAutoSplit: nextEnabled,
          supervisors: effectiveSupervisors,
        },
      });

      // 3. If any supervisor was removed, clear pinnedSupervisorId on affected students (students stay intact)
      if (deletedSupervisorIds.length > 0) {
        const deletedSet = new Set(deletedSupervisorIds);
        const sourceStudents =
          activeMosqueRef.current?.id === targetMosqueId
            ? data.students
            : mosqueDataMap[targetMosqueId]?.students ??
              loadMosqueLocalCache(targetMosqueId).students;

        const affectedStudents: Student[] = [];
        const updatedStudents = sourceStudents.map((s) => {
          if (s.pinnedSupervisorId && deletedSet.has(s.pinnedSupervisorId)) {
            const { pinnedSupervisorId: _removed, ...rest } = s;
            const cleaned: Student = {
              ...rest,
              updatedAt: now,
              pendingSync: true,
            };
            affectedStudents.push(cleaned);
            return cleaned;
          }
          return s;
        });

        if (affectedStudents.length > 0) {
          if (activeMosqueRef.current?.id === targetMosqueId) {
            setData((prev) => {
              const next: AppDataState = { ...prev, students: updatedStudents };
              saveMosqueLocalCache(targetMosqueId, next);
              return next;
            });
          } else {
            setMosqueDataMap((prev) => {
              const current = prev[targetMosqueId] ?? loadMosqueLocalCache(targetMosqueId);
              const next: AppDataState = { ...current, students: updatedStudents };
              saveMosqueLocalCache(targetMosqueId, next);
              return { ...prev, [targetMosqueId]: next };
            });
          }

          enqueueAndSyncOpsBatch(
            affectedStudents.map((student) => ({
              mosqueId: targetMosqueId,
              type: 'upsert_student' as const,
              entityKey: `student:${student.id}`,
              payload: { student },
            }))
          );
        }
      }

      const nameSuffix = mosqueDisplayName ? ` لـ «${mosqueDisplayName}»` : '';
      showToast(
        nextEnabled
          ? `تم تفعيل التقسيم التلقائي بين المشرفين${nameSuffix} (${effectiveSupervisors.length} مشرفين).`
          : `تم إيقاف التقسيم التلقائي${nameSuffix} وإرجاع المسجد للوضع الافتراضي.`,
        nextEnabled ? 'success' : 'info'
      );
    },
    [selectedTodayGroupId, data.students, mosqueDataMap, showToast]
  );

  const handleSaveMosqueAutoSplit = useCallback(
    (nextEnabled: boolean, nextSupervisors: MosqueGroup[], deletedSupervisorIds: string[]) => {
      const targetMosqueId = managingGroupsMosqueId ?? activeMosqueRef.current?.id;
      if (!targetMosqueId) return;
      const targetName =
        managingGroupsTarget?.mosque.name ?? activeMosqueRef.current?.name ?? undefined;
      applyMosqueAutoSplitUpdate(
        targetMosqueId,
        nextEnabled,
        nextSupervisors,
        deletedSupervisorIds,
        targetName
      );
    },
    [managingGroupsMosqueId, managingGroupsTarget?.mosque.name, applyMosqueAutoSplitUpdate]
  );

  const handleToggleMosqueAutoSplit = useCallback(
    (mosque: MosqueDoc, enabled: boolean) => {
      const supervisors = getMosqueSupervisors(mosque);
      applyMosqueAutoSplitUpdate(mosque.id, enabled, supervisors, [], mosque.name);
    },
    [applyMosqueAutoSplitUpdate]
  );

  const handleAddPrizeWinner = useCallback(
    (winner: PrizeWinner) => {
      const mosqueId = activeMosqueRef.current?.id;
      if (!mosqueId) return;

      const enrichedWinner: PrizeWinner = {
        ...winner,
        updatedAt: Date.now(),
        pendingSync: true,
      };

      setData((prev) => {
        const next: AppDataState = {
          ...prev,
          prizeWinners: [enrichedWinner, ...(prev.prizeWinners ?? [])],
        };
        saveMosqueLocalCache(mosqueId, next);
        return next;
      });

      enqueueAndSyncOp({
        mosqueId,
        type: 'add_prize_winner',
        entityKey: `winner:${enrichedWinner.id}`,
        payload: { winner: enrichedWinner },
      });
      showToast(`تم اعتماد الفائز «${enrichedWinner.studentName}» وحفظه في السجل.`, 'success');
    },
    [showToast]
  );

  const handleDeletePrizeWinner = useCallback(
    (winnerId: string) => {
      const mosqueId = activeMosqueRef.current?.id;
      if (!mosqueId) return;

      setData((prev) => {
        const next: AppDataState = {
          ...prev,
          prizeWinners: (prev.prizeWinners ?? []).filter((w) => w.id !== winnerId),
        };
        saveMosqueLocalCache(mosqueId, next);
        return next;
      });

      enqueueAndSyncOp({
        mosqueId,
        type: 'delete_prize_winner',
        entityKey: `winner:${winnerId}`,
        payload: { winnerId },
      });
      showToast('تم حذف السجل من قائمة الفائزين.', 'info');
    },
    [showToast]
  );

  const handleClearPrizeWinners = useCallback(() => {
    const mosqueId = activeMosqueRef.current?.id;
    if (!mosqueId) return;

    const currentIds = (data.prizeWinners ?? []).map((w) => w.id);
    setData((prev) => {
      const next: AppDataState = {
        ...prev,
        prizeWinners: [],
      };
      saveMosqueLocalCache(mosqueId, next);
      return next;
    });

    enqueueAndSyncOp({
      mosqueId,
      type: 'clear_prize_winners',
      entityKey: 'winner_clear',
      payload: { winnerIds: currentIds },
    });
    showToast('تمت إعادة ضبط قائمة الفائزين بنجاح.', 'info');
  }, [data.prizeWinners, showToast]);

  // =========================================================================
  // Attendance & Morning Adhkar Actions (Optimistic Local + Durable IndexedDB Outbox)
  // =========================================================================
  const handleSetStatus = useCallback(
    (studentId: number, dateKey: string, status: AttendanceStatusValue) => {
      const mosqueId = activeMosqueRef.current?.id;
      if (!mosqueId) return;
      const now = Date.now();

      setData((prev) => {
        const existing = prev.attendance.find(
          (r) => r.studentId === studentId && r.dateKey === dateKey
        );
        const keepAdhkar = Boolean(existing?.morningAdhkar);
        const filtered = prev.attendance.filter(
          (r) => !(r.studentId === studentId && r.dateKey === dateKey)
        );
        const next: AppDataState =
          status === AttendanceStatus.EMPTY && !keepAdhkar
            ? { ...prev, attendance: filtered }
            : {
                ...prev,
                attendance: [
                  ...filtered,
                  {
                    studentId,
                    dateKey,
                    status,
                    ...(keepAdhkar ? { morningAdhkar: true } : {}),
                    updatedAt: now,
                    pendingSync: true,
                  },
                ],
              };
        saveMosqueLocalCache(mosqueId, next);
        return next;
      });

      enqueueAndSyncOp({
        mosqueId,
        type: 'set_attendance',
        entityKey: `att:${studentId}:${dateKey}`,
        payload: { studentId, dateKey, status },
      });
    },
    []
  );

  const handleToggleStudentMorningAdhkar = useCallback(
    (studentId: number, dateKey: string, enabled: boolean) => {
      const mosqueId = activeMosqueRef.current?.id;
      if (!mosqueId) return;
      const now = Date.now();

      setData((prev) => {
        const existing = prev.attendance.find(
          (r) => r.studentId === studentId && r.dateKey === dateKey
        );
        const existingStatus: AttendanceStatusValue =
          existing?.status ?? AttendanceStatus.EMPTY;
        const filtered = prev.attendance.filter(
          (r) => !(r.studentId === studentId && r.dateKey === dateKey)
        );
        const next: AppDataState =
          existingStatus === AttendanceStatus.EMPTY && !enabled
            ? { ...prev, attendance: filtered }
            : {
                ...prev,
                attendance: [
                  ...filtered,
                  {
                    studentId,
                    dateKey,
                    status: existingStatus,
                    ...(enabled ? { morningAdhkar: true } : {}),
                    updatedAt: now,
                    pendingSync: true,
                  },
                ],
              };
        saveMosqueLocalCache(mosqueId, next);
        return next;
      });

      enqueueAndSyncOp({
        mosqueId,
        type: 'set_morning_adhkar',
        entityKey: `adhkar:${studentId}:${dateKey}`,
        payload: { studentId, dateKey, enabled },
      });
    },
    []
  );

  const handleMarkAllPresent = useCallback(
    (targetStudentIds: number[], scopeKey: string = GROUP_FILTER_ALL) => {
      const mosqueId = activeMosqueRef.current?.id;
      if (!mosqueId || targetStudentIds.length === 0) return;
      const now = Date.now();
      const targetIdSet = new Set(targetStudentIds);

      setData((prev) => {
        const todayAdhkarSet = new Set(
          prev.attendance
            .filter((r) => r.dateKey === todayKey && r.morningAdhkar)
            .map((r) => r.studentId)
        );
        // Preserve ALL other dates AND other supervisors' students on todayKey!
        const preserved = prev.attendance.filter(
          (r) => !(r.dateKey === todayKey && targetIdSet.has(r.studentId))
        );
        const targetTodayRecords: AttendanceRecord[] = targetStudentIds.map((sid) => ({
          studentId: sid,
          dateKey: todayKey,
          status: AttendanceStatus.PRESENT,
          ...(todayAdhkarSet.has(sid) ? { morningAdhkar: true } : {}),
          updatedAt: now,
          pendingSync: true,
        }));
        const next: AppDataState = {
          ...prev,
          attendance: [...preserved, ...targetTodayRecords],
        };
        saveMosqueLocalCache(mosqueId, next);
        return next;
      });

      enqueueAndSyncOp({
        mosqueId,
        type: 'mark_all_present',
        entityKey: `mark_all:${todayKey}:${scopeKey}`,
        payload: { dateKey: todayKey, studentIds: targetStudentIds },
      });

      const isGroupScope = scopeKey !== GROUP_FILTER_ALL;
      const scopeLabel = getMosqueSupervisors(activeMosqueRef.current).find(
        (g) => g.id === scopeKey
      )?.name;

      showToast(
        isGroupScope && scopeLabel
          ? `تم تسجيل حضور طلاب «${scopeLabel}» (${targetStudentIds.length}) لليوم.`
          : `تم تسجيل حضور جميع الطلاب (${targetStudentIds.length}) لليوم.`,
        'success'
      );
    },
    [todayKey, showToast]
  );

  // =========================================================================
  // Student CRUD Actions (Collision-Free Unique ID + Permanent UUID + Outbox)
  // =========================================================================
  const handleOpenAddStudent = useCallback(() => {
    setEditingStudent(null);
    setIsStudentModalOpen(true);
  }, []);

  const handleOpenEditStudent = useCallback((student: Student) => {
    setEditingStudent(student);
    setIsStudentModalOpen(true);
  }, []);

  const handleSaveStudent = useCallback(
    (payload: { name: string; phone: string; note: string; pinnedSupervisorId?: string }) => {
      const mosqueId = activeMosqueRef.current?.id;
      if (!mosqueId) return;
      const now = Date.now();

      if (editingStudent) {
        const { pinnedSupervisorId: _prevPinned, ...restStudent } = editingStudent;
        const updatedStudent: Student = {
          ...restStudent,
          uuid: editingStudent.uuid ?? generateUUID(),
          name: payload.name,
          phone: payload.phone,
          note: payload.note,
          ...(payload.pinnedSupervisorId
            ? { pinnedSupervisorId: payload.pinnedSupervisorId }
            : {}),
          updatedAt: now,
          pendingSync: true,
        };
        setData((prev) => {
          const next: AppDataState = {
            ...prev,
            students: prev.students.map((s) =>
              s.id === editingStudent.id ? updatedStudent : s
            ),
          };
          saveMosqueLocalCache(mosqueId, next);
          return next;
        });
        enqueueAndSyncOp({
          mosqueId,
          type: 'upsert_student',
          entityKey: `student:${updatedStudent.id}`,
          payload: { student: updatedStudent },
        });
        showToast(`تم تحديث بيانات الطالب «${payload.name}».`, 'success');
      } else {
        const newStudent: Student = {
          id: generateUniqueNumericId(data.students.map((s) => s.id)),
          uuid: generateUUID(),
          name: payload.name,
          phone: payload.phone,
          note: payload.note,
          createdAt: now,
          updatedAt: now,
          pendingSync: true,
        };
        setData((prev) => {
          const next: AppDataState = {
            ...prev,
            students: [...prev.students, newStudent],
          };
          saveMosqueLocalCache(mosqueId, next);
          return next;
        });
        enqueueAndSyncOp({
          mosqueId,
          type: 'upsert_student',
          entityKey: `student:${newStudent.id}`,
          payload: { student: newStudent },
        });
        showToast(
          isOnline
            ? `تمت إضافة الطالب «${payload.name}».`
            : `تم حفظ الطالب «${payload.name}» محلياً وسيُرفع تلقائياً عند عودة الإنترنت.`,
          'success'
        );
      }
      setIsStudentModalOpen(false);
      setEditingStudent(null);
    },
    [editingStudent, data.students, isOnline, showToast]
  );

  const handleConfirmDeleteStudent = useCallback(() => {
    const mosqueId = activeMosqueRef.current?.id;
    if (!deletingStudent || !mosqueId) return;

    const removedName = deletingStudent.name;
    const removedId = deletingStudent.id;
    const affectedDates = Array.from(
      new Set(data.attendance.filter((r) => r.studentId === removedId).map((r) => r.dateKey))
    );

    setData((prev) => {
      const next: AppDataState = {
        ...prev,
        students: prev.students.filter((s) => s.id !== removedId),
        attendance: prev.attendance.filter((r) => r.studentId !== removedId),
      };
      saveMosqueLocalCache(mosqueId, next);
      return next;
    });

    enqueueAndSyncOp({
      mosqueId,
      type: 'delete_student',
      entityKey: `student:${removedId}`,
      payload: { studentId: removedId, affectedDateKeys: affectedDates },
    });
    setDeletingStudent(null);
    showToast(`تم حذف الطالب «${removedName}» وجميع سجلات حضوره.`, 'info');
  }, [deletingStudent, data.attendance, showToast]);

  // =========================================================================
  // Ambassadors (سفير الفجر) CRUD & Direct Total Count Actions (Outbox-Backed)
  // =========================================================================
  const handleOpenAddAmbassador = useCallback(() => {
    setEditingAmbassador(null);
    setIsAmbassadorModalOpen(true);
  }, []);

  const handleOpenEditAmbassador = useCallback((ambassador: Ambassador) => {
    setEditingAmbassador(ambassador);
    setIsAmbassadorModalOpen(true);
  }, []);

  const handleSaveAmbassador = useCallback(
    (payload: { name: string; studentId?: number; count: number; note: string }) => {
      const mosqueId = activeMosqueRef.current?.id;
      if (!mosqueId) return;
      const safeCount = Math.max(0, Math.min(99999, Math.trunc(payload.count)));
      const now = Date.now();

      if (editingAmbassador) {
        const updatedAmb: Ambassador = {
          ...editingAmbassador,
          uuid: editingAmbassador.uuid ?? generateUUID(),
          name: payload.name,
          ...(payload.studentId !== undefined ? { studentId: payload.studentId } : {}),
          count: safeCount,
          note: payload.note,
          updatedAt: now,
          pendingSync: true,
        };
        setData((prev) => {
          const next: AppDataState = {
            ...prev,
            ambassadors: prev.ambassadors.map((a) =>
              a.id === editingAmbassador.id ? updatedAmb : a
            ),
          };
          saveMosqueLocalCache(mosqueId, next);
          return next;
        });
        enqueueAndSyncOp({
          mosqueId,
          type: 'upsert_ambassador',
          entityKey: `amb:${updatedAmb.id}`,
          payload: { ambassador: updatedAmb },
        });
        showToast(`تم تحديث بيانات السفير «${payload.name}».`, 'success');
      } else {
        const newAmb: Ambassador = {
          id: generateUniqueNumericId(data.ambassadors.map((a) => a.id)),
          uuid: generateUUID(),
          name: payload.name,
          ...(payload.studentId !== undefined ? { studentId: payload.studentId } : {}),
          count: safeCount,
          note: payload.note,
          createdAt: now,
          updatedAt: now,
          pendingSync: true,
        };
        setData((prev) => {
          const next: AppDataState = {
            ...prev,
            ambassadors: [...prev.ambassadors, newAmb],
          };
          saveMosqueLocalCache(mosqueId, next);
          return next;
        });
        enqueueAndSyncOp({
          mosqueId,
          type: 'upsert_ambassador',
          entityKey: `amb:${newAmb.id}`,
          payload: { ambassador: newAmb },
        });
        showToast(`تمت إضافة «${payload.name}» إلى سفراء الفجر.`, 'success');
      }

      setIsAmbassadorModalOpen(false);
      setEditingAmbassador(null);
    },
    [editingAmbassador, data.ambassadors, showToast]
  );

  const handleConfirmDeleteAmbassador = useCallback(() => {
    const mosqueId = activeMosqueRef.current?.id;
    if (!deletingAmbassador || !mosqueId) return;

    const removedName = deletingAmbassador.name;
    const removedId = deletingAmbassador.id;

    setData((prev) => {
      const next: AppDataState = {
        ...prev,
        ambassadors: prev.ambassadors.filter((a) => a.id !== removedId),
      };
      saveMosqueLocalCache(mosqueId, next);
      return next;
    });

    enqueueAndSyncOp({
      mosqueId,
      type: 'delete_ambassador',
      entityKey: `amb:${removedId}`,
      payload: { ambassadorId: removedId },
    });
    setDeletingAmbassador(null);
    showToast(`تم حذف السفير «${removedName}» بنجاح.`, 'info');
  }, [deletingAmbassador, showToast]);

  const handleSetAmbassadorCount = useCallback(
    (ambassadorId: number, count: number) => {
      const mosqueId = activeMosqueRef.current?.id;
      if (!mosqueId) return;
      const safeCount = Math.max(0, Math.min(99999, Math.trunc(count)));
      const existing = data.ambassadors.find((a) => a.id === ambassadorId);
      if (!existing) return;

      const updatedTarget: Ambassador = {
        ...existing,
        count: safeCount,
        updatedAt: Date.now(),
        pendingSync: true,
      };

      setData((prev) => {
        const next: AppDataState = {
          ...prev,
          ambassadors: prev.ambassadors.map((amb) =>
            amb.id === ambassadorId ? updatedTarget : amb
          ),
        };
        saveMosqueLocalCache(mosqueId, next);
        return next;
      });

      enqueueAndSyncOp({
        mosqueId,
        type: 'upsert_ambassador',
        entityKey: `amb:${updatedTarget.id}`,
        payload: { ambassador: updatedTarget },
      });
    },
    [data.ambassadors]
  );

  const handleCopyAmbassadorsWhatsApp = useCallback(async () => {
    const text = buildWhatsAppAmbassadorsReport(data.ambassadors, activeMosque?.name);
    const copied = await copyTextToClipboard(text);
    if (copied) {
      showToast('تم نسخ ترتيب سفراء الفجر للواتساب بنجاح.', 'success');
    } else {
      showToast('تعذّر النسخ التلقائي، يرجى المحاولة مرة أخرى.', 'error');
    }
  }, [data.ambassadors, activeMosque?.name, showToast]);

  const handleExportAmbassadorsExcel = useCallback(async () => {
    try {
      const filename = await exportAmbassadorsExcel(data.ambassadors, activeMosque?.name);
      showToast(`تم تصدير كشف سفراء الفجر (${filename}) بنجاح.`, 'success');
    } catch {
      showToast('حدث خطأ أثناء إنشاء كشف سفراء الفجر.', 'error');
    }
  }, [data.ambassadors, activeMosque?.name, showToast]);

  // =========================================================================
  // Month Navigation
  // =========================================================================
  const handlePrevMonth = useCallback(() => {
    setSelectedMonth((m) => {
      if (m === 0) {
        setSelectedYear((y) => y - 1);
        return 11;
      }
      return m - 1;
    });
  }, []);

  const handleNextMonth = useCallback(() => {
    setSelectedMonth((m) => {
      if (m === 11) {
        setSelectedYear((y) => y + 1);
        return 0;
      }
      return m + 1;
    });
  }, []);

  const handleGoToTodayMonth = useCallback(() => {
    const fresh = getTodayDate();
    setTodayDate(fresh);
    setSelectedYear(fresh.getFullYear());
    setSelectedMonth(fresh.getMonth());
  }, []);

  // =========================================================================
  // Reports, Exports & Mosque JSON Backup/Restore
  // =========================================================================
  const handleCopyWhatsApp = useCallback(async () => {
    const text = buildWhatsAppDailyReport(
      data.students,
      data.attendance,
      todayDate,
      activeMosque?.name
    );
    const copied = await copyTextToClipboard(text);
    if (copied) {
      showToast('تم نسخ تقرير اليوم للواتساب بنجاح.', 'success');
    } else {
      showToast('تعذّر النسخ التلقائي، يرجى المحاولة مرة أخرى.', 'error');
    }
  }, [data.students, data.attendance, todayDate, activeMosque?.name, showToast]);

  const handleShareReport = useCallback(async () => {
    const text = buildWhatsAppDailyReport(
      data.students,
      data.attendance,
      todayDate,
      activeMosque?.name
    );
    const outcome = await shareOrCopyReport(text);
    if (outcome === 'copied') {
      showToast('تم نسخ التقرير إلى الحافظة للمشاركة.', 'success');
    } else if (outcome === 'failed') {
      showToast('تعذّرت مشاركة التقرير.', 'error');
    }
  }, [data.students, data.attendance, todayDate, activeMosque?.name, showToast]);

  const handleExportExcel = useCallback(
    async (scope: ExcelExportScope = 'all') => {
      try {
        const filename = await exportMonthlyExcel(
          data.students,
          data.attendance,
          selectedYear,
          selectedMonth,
          activeMosque?.name,
          scope,
          Boolean(activeMosque?.enableMorningAdhkar),
          Boolean(activeMosque?.enableAutoSplit),
          getMosqueSupervisors(activeMosque)
        );
        showToast(`تم تصدير ملف الإكسل (${filename}) بنجاح.`, 'success');
      } catch {
        showToast('حدث خطأ أثناء إنشاء ملف الإكسل.', 'error');
      }
    },
    [
      data.students,
      data.attendance,
      selectedYear,
      selectedMonth,
      activeMosque,
      showToast,
    ]
  );

  const handleExportAllMosquesExcel = useCallback(async () => {
    setIsExportingAllExcel(true);
    try {
      const filename = await exportAllMosquesExcel(
        mosqueAggregates,
        selectedYear,
        selectedMonth
      );
      showToast(`تم تصدير التقرير المجمّع (${filename}) بنجاح.`, 'success');
    } catch {
      showToast('حدث خطأ أثناء إنشاء التقرير المجمّع.', 'error');
    } finally {
      setIsExportingAllExcel(false);
    }
  }, [mosqueAggregates, selectedYear, selectedMonth, showToast]);

  const handleExportCsv = useCallback(() => {
    try {
      const filename = exportMonthlyCsv(
        data.students,
        data.attendance,
        selectedYear,
        selectedMonth,
        activeMosque?.name
      );
      showToast(`تم تصدير جدول الشهر (${filename}) بنجاح.`, 'success');
    } catch {
      showToast('حدث خطأ أثناء تصدير ملف CSV.', 'error');
    }
  }, [data.students, data.attendance, selectedYear, selectedMonth, activeMosque?.name, showToast]);

  const handleExportBackup = useCallback(() => {
    try {
      const filename = exportBackupJsonFile(data);
      showToast(`تم حفظ النسخة الاحتياطية (${filename}).`, 'success');
    } catch {
      showToast('تعذّر حفظ النسخة الاحتياطية.', 'error');
    }
  }, [data, showToast]);

  const handleRestoreBackupFile = useCallback(
    async (file: File) => {
      const mosqueId = activeMosqueRef.current?.id;
      if (!mosqueId) {
        showToast('يرجى فتح المسجد أولاً قبل استعادة النسخة الاحتياطية.', 'error');
        return;
      }

      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const result = validateAndParseBackup(parsed);
        if (!result.ok) {
          showToast(result.error ?? 'ملف النسخة الاحتياطية غير صالح.', 'error');
          return;
        }

        // Apply immediately to local UI & local cache, then push to Firestore
        setData(result.data);
        saveMosqueLocalCache(mosqueId, result.data);
        setIsSettingsOpen(false);

        await importBackupToMosqueFirestore(mosqueId, result.data);

        showToast(
          `تمت استعادة ورفع النسخة الاحتياطية إلى المسجد (${result.data.students.length} طالب و ${result.data.attendance.length} سجل).`,
          'success'
        );
      } catch {
        showToast('تعذّر قراءة ملف JSON أو رفعه، تأكد من اختيار نسخة احتياطية صالحة.', 'error');
      }
    },
    [showToast]
  );

  const handleSelectExcelFile = useCallback(
    async (file: File) => {
      const mosqueId = activeMosqueRef.current?.id;
      if (!mosqueId) {
        showToast('يرجى فتح المسجد أولاً قبل استيراد ملف الإكسل.', 'error');
        return;
      }

      try {
        const parsed = await parseExcelWorkbook(file);
        setIsSettingsOpen(false);
        setParsedExcelWorkbook(parsed);
      } catch (err) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'تعذّر قراءة ملف الإكسل، تأكد من أنه ملف .xlsx أو .xls صالح.';
        showToast(msg, 'error');
      }
    },
    [showToast]
  );

  const handleConfirmExcelImport = useCallback(
    async (preview: ExcelPreviewSummary, options: ExcelImportOptions) => {
      const mosqueId = activeMosqueRef.current?.id;
      if (!mosqueId) {
        showToast('يرجى فتح المسجد أولاً قبل حفظ البيانات.', 'error');
        return;
      }

      setIsImportingExcel(true);
      try {
        const merged = buildFinalImportState(data, preview, options.saveMode);

        // Apply immediately to local UI & per-mosque offline cache
        setData(merged.nextState);
        saveMosqueLocalCache(mosqueId, merged.nextState);

        if (options.saveMode === 'replace') {
          await importBackupToMosqueFirestore(mosqueId, merged.nextState);
        } else {
          await mergeImportToMosqueFirestore(
            mosqueId,
            merged.affectedStudents,
            merged.nextState.attendance,
            merged.affectedDateKeys,
            merged.affectedAmbassadors
          );
        }

        setParsedExcelWorkbook(null);

        const ambSummary =
          preview.ambassadorCount > 0
            ? ` + ${preview.ambassadorCount} سفير فجر (${preview.ambassadorTotalInvitees} مدعو)`
            : '';

        if (options.saveMode === 'replace') {
          showToast(
            `تم استبدال بيانات المسجد بنجاح (${merged.nextState.students.length} طالب و ${merged.importedRecordsCount} سجل حضور${ambSummary}).`,
            'success'
          );
        } else {
          showToast(
            `تم استيراد ودمج بيانات الإكسل بنجاح (${merged.addedStudentsCount} طالب جديد، ${merged.updatedStudentsCount} محدّث، و ${merged.importedRecordsCount} سجل حضور${ambSummary}).`,
            'success'
          );
        }
      } catch {
        showToast('حدث خطأ أثناء حفظ بيانات الإكسل ومزامنتها، يرجى المحاولة مرة أخرى.', 'error');
      } finally {
        setIsImportingExcel(false);
      }
    },
    [data, showToast]
  );

  // =========================================================================
  // Auth / Role Screen Routing
  // =========================================================================
  if (!authResolved && !session) {
    return (
      <div
        className="flex min-h-dvh items-center justify-center p-6"
        style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
      >
        <div className="text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-3 border-[#F5C249] border-t-transparent" />
          <p className="font-display mt-3 text-sm font-bold" style={{ color: 'var(--text-muted)' }}>
            جاري تهيئة رجال الفجر...
          </p>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <LoginView
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        forcedLogoutNotice={forcedLogoutNotice}
        onClearNotice={() => {
          saveForcedLogoutMessage(null);
          setForcedLogoutNotice(null);
        }}
      />
    );
  }

  // Supervisor signed in, but no mosque matched in Firestore
  if (session.role === 'supervisor' && !activeMosque) {
    return (
      <div
        className="flex min-h-dvh flex-col"
        style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
      >
        <TopBar
          todayDateLabel={todayDateLabel}
          mosqueName={null}
          isSuperAdminDashboard={false}
          presentToday={0}
          totalStudents={0}
          todayPercent={0}
          isOnline={isOnline}
          hasPendingWrites={hasPendingWrites}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onSignOut={handleSignOut}
        />

        <main className="mx-auto flex w-full max-w-lg flex-1 items-center justify-center p-6">
          <div
            className="w-full rounded-3xl border p-8 text-center shadow-lg"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <Building2 className="mx-auto h-12 w-12" style={{ color: 'var(--gold)' }} />
            <h2 className="font-display mt-4 text-lg font-extrabold">
              {unassignedSupervisorEmail
                ? 'لا يوجد مسجد مرتبط بهذا الحساب'
                : 'جاري تحميل بيانات المسجد...'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {unassignedSupervisorEmail
                ? `الحساب (${unassignedSupervisorEmail}) غير مرتبط بأي مسجد حالياً. يرجى التواصل مع المشرف العام لإضافته.`
                : 'يرجى الانتظار لحظات لمزامنة بيانات مسجدك.'}
            </p>
            <button
              type="button"
              onClick={handleSignOut}
              className="font-display mt-6 inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-bold text-white"
              style={{ backgroundColor: 'var(--absent)' }}
            >
              <LogOut className="h-4 w-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </main>
        <Toast toast={toast} />
      </div>
    );
  }

  // Super Admin Dashboard view (no mosque opened yet)
  const showingAdminDashboard = isSuperAdmin && !activeMosque;

  if (showingAdminDashboard) {
    return (
      <div
        className="min-h-dvh flex flex-col transition-colors duration-200"
        style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
      >
        <TopBar
          todayDateLabel={todayDateLabel}
          mosqueName={null}
          isSuperAdminDashboard={true}
          presentToday={0}
          totalStudents={0}
          todayPercent={0}
          isOnline={isOnline}
          hasPendingWrites={hasPendingWrites}
          pendingSyncCount={syncStatus.pendingCount}
          failedSyncCount={syncStatus.failedCount}
          isSyncing={syncStatus.isSyncing}
          onRetrySync={handleRetrySync}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onSignOut={handleSignOut}
        />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-5 pb-12 sm:px-6">
          <SuperAdminDashboard
            aggregates={mosqueAggregates}
            year={selectedYear}
            monthIndex={selectedMonth}
            todayKey={todayKey}
            todayDateLabel={todayDateLabel}
            onPrevMonth={handlePrevMonth}
            onNextMonth={handleNextMonth}
            onSelectMosque={handleSelectMosque}
            onOpenAddMosque={() => setIsAddMosqueOpen(true)}
            onEditMosque={(m) => setEditingMosque(m)}
            onDeleteMosque={(m) => setDeletingMosque(m)}
            onCopyMosqueCredentials={handleCopyMosqueCredentials}
            onOpenMosqueDevices={(m) => setViewingDevicesMosqueId(m.id)}
            onToggleMorningAdhkar={handleToggleMosqueMorningAdhkar}
            onTogglePrizeWheel={handleToggleMosquePrizeWheel}
            onToggleAutoSplit={handleToggleMosqueAutoSplit}
            onManageMosqueGroups={(m) => setManagingGroupsMosqueId(m.id)}
            onExportAllExcel={handleExportAllMosquesExcel}
            isExportingExcel={isExportingAllExcel}
          />
        </main>

        <AddMosqueModal
          isOpen={isAddMosqueOpen}
          onClose={() => setIsAddMosqueOpen(false)}
          onCreated={(created) => {
            setIsAddMosqueOpen(false);
            showToast(`تم إنشاء «${created.name}» وحساب المشرف بنجاح.`, 'success');
          }}
        />

        <EditMosqueModal
          mosque={editingMosque}
          onClose={() => setEditingMosque(null)}
          onSaved={(updatedName) => {
            setEditingMosque(null);
            showToast(`تم حفظ تعديلات «${updatedName}» بنجاح.`, 'success');
          }}
        />

        <MosqueDevicesModal
          mosque={viewingDevicesAggregate?.mosque ?? null}
          devices={viewingDevicesAggregate?.devices ?? []}
          onClose={() => setViewingDevicesMosqueId(null)}
          onForceLogout={handleForceLogoutDevice}
          onDeleteDevice={handleDeleteDeviceRecord}
        />

        <ManageGroupsModal
          isOpen={Boolean(managingGroupsTarget)}
          mosqueName={managingGroupsTarget?.mosque.name}
          enableAutoSplit={Boolean(managingGroupsTarget?.mosque.enableAutoSplit)}
          supervisors={getMosqueSupervisors(managingGroupsTarget?.mosque)}
          students={managingGroupsTarget?.students ?? []}
          onClose={() => setManagingGroupsMosqueId(null)}
          onSaveAutoSplit={handleSaveMosqueAutoSplit}
        />

        <ConfirmDialog
          isOpen={Boolean(deletingMosque)}
          title="تأكيد حذف المسجد نهائياً"
          message={
            deletingMosque
              ? `تحذير: حذف «${deletingMosque.name}» سيزيل المسجد وجميع طلابه وسجلات الحضور والأجهزة الخاصة به نهائياً ولا يمكن التراجع عن هذا الإجراء.`
              : ''
          }
          confirmLabel="تأكيد الحذف النهائي"
          isLoading={isDeletingMosque}
          onConfirm={handleConfirmDeleteMosque}
          onCancel={() => !isDeletingMosque && setDeletingMosque(null)}
        />

        <Toast toast={toast} />
      </div>
    );
  }

  // Mosque Workspace (for Supervisor OR Super Admin viewing a specific Mosque)
  return (
    <div
      className="min-h-dvh flex flex-col transition-colors duration-200"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
    >
      <TopBar
        todayDateLabel={todayDateLabel}
        mosqueName={activeMosque?.name ?? null}
        isSuperAdminDashboard={false}
        presentToday={todayStats.present}
        totalStudents={todayStats.total}
        todayPercent={todayStats.percent}
        isOnline={isOnline}
        hasPendingWrites={hasPendingWrites}
        pendingSyncCount={syncStatus.pendingCount}
        failedSyncCount={syncStatus.failedCount}
        isSyncing={syncStatus.isSyncing}
        onRetrySync={handleRetrySync}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onSignOut={handleSignOut}
      />

      {/* Super Admin Back-to-Dashboard Strip */}
      {isSuperAdmin && activeMosque && (
        <div
          className="border-b px-4 py-2.5 sm:px-6"
          style={{
            backgroundColor: 'var(--gold-container)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <div
              className="font-display flex items-center gap-2 text-xs font-bold sm:text-sm"
              style={{ color: 'var(--on-gold-container)' }}
            >
              <Building2 className="h-4 w-4 shrink-0" />
              <span>أنت تستعرض حالياً: {activeMosque.name}</span>
            </div>

            <button
              type="button"
              onClick={handleBackToAdminDashboard}
              className="font-display flex h-9 items-center gap-1.5 rounded-xl bg-[#0B182E] px-3.5 text-xs font-extrabold text-[#F5C249] transition-transform active:scale-95 whitespace-nowrap"
            >
              <ArrowRight className="h-4 w-4 shrink-0" />
              <span>العودة للوحة المشرف العام</span>
            </button>
          </div>
        </div>
      )}

      {/* Responsive Body: Right Nav Rail (>=700px) + Main Content */}
      <div className="mx-auto flex w-full max-w-7xl flex-1">
        <NavigationBar
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          studentCount={data.students.length}
          ambassadorCount={data.ambassadors.length}
          enablePrizeWheel={Boolean(activeMosque?.enablePrizeWheel)}
          theme={theme}
        />

        <main className="min-w-0 flex-1 px-4 pt-5 pb-24 sm:px-6 min-[700px]:pb-10">
          {activeTab === 'today' && (
            <TodayView
              students={data.students}
              autoSplit={activeAutoSplit}
              selectedGroupId={selectedTodayGroupId}
              onSelectGroup={handleSelectTodayGroup}
              attendanceIndex={attendanceIndex}
              morningAdhkarIndex={morningAdhkarIndex}
              enableMorningAdhkar={Boolean(activeMosque?.enableMorningAdhkar)}
              todayKey={todayKey}
              todayDateLabel={todayDateLabel}
              todayReferenceDate={todayDate}
              onSetStatus={handleSetStatus}
              onToggleMorningAdhkar={handleToggleStudentMorningAdhkar}
              onMarkAllPresent={handleMarkAllPresent}
              onCopyWhatsApp={handleCopyWhatsApp}
              onShareReport={handleShareReport}
              onAddStudent={handleOpenAddStudent}
            />
          )}

          {activeTab === 'month' && (
            <MonthlyTableView
              students={data.students}
              autoSplit={activeAutoSplit}
              attendanceIndex={attendanceIndex}
              year={selectedYear}
              monthIndex={selectedMonth}
              todayKey={todayKey}
              todayReferenceDate={todayDate}
              onPrevMonth={handlePrevMonth}
              onNextMonth={handleNextMonth}
              onGoToTodayMonth={handleGoToTodayMonth}
              onSetStatus={handleSetStatus}
              onExportExcel={handleExportExcel}
              onExportCsv={handleExportCsv}
            />
          )}

          {activeTab === 'heroes' && (
            <LeaderboardView
              students={data.students}
              autoSplit={activeAutoSplit}
              attendanceIndex={attendanceIndex}
              todayReferenceDate={todayDate}
              onDeleteStudent={setDeletingStudent}
            />
          )}

          {activeTab === 'ambassadors' && (
            <AmbassadorsView
              ambassadors={data.ambassadors}
              autoSplit={activeAutoSplit}
              onAddAmbassador={handleOpenAddAmbassador}
              onEditAmbassador={handleOpenEditAmbassador}
              onDeleteAmbassador={setDeletingAmbassador}
              onSetAmbassadorCount={handleSetAmbassadorCount}
              onCopyWhatsApp={handleCopyAmbassadorsWhatsApp}
              onExportExcel={handleExportAmbassadorsExcel}
            />
          )}

          {activeTab === 'prize_wheel' && Boolean(activeMosque?.enablePrizeWheel) && (
            <PrizeWheelView
              mosqueName={activeMosque?.name ?? 'المسجد'}
              students={data.students}
              autoSplit={activeAutoSplit}
              attendanceIndex={attendanceIndex}
              todayKey={todayKey}
              todayReferenceDate={todayDate}
              prizeWinners={data.prizeWinners ?? []}
              onAddWinner={handleAddPrizeWinner}
              onDeleteWinner={handleDeletePrizeWinner}
              onClearWinners={handleClearPrizeWinners}
            />
          )}

          {activeTab === 'students' && (
            <StudentsView
              students={data.students}
              autoSplit={activeAutoSplit}
              attendanceIndex={attendanceIndex}
              todayReferenceDate={todayDate}
              onAddStudent={handleOpenAddStudent}
              onEditStudent={handleOpenEditStudent}
              onDeleteStudent={setDeletingStudent}
              onManageGroups={() =>
                activeMosque?.id && setManagingGroupsMosqueId(activeMosque.id)
              }
            />
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <StudentModal
        isOpen={isStudentModalOpen}
        editingStudent={editingStudent}
        enableAutoSplit={Boolean(activeMosque?.enableAutoSplit)}
        supervisorInfoList={activeAutoSplit.supervisorInfoList}
        onClose={() => {
          setIsStudentModalOpen(false);
          setEditingStudent(null);
        }}
        onSave={handleSaveStudent}
      />

      <ManageGroupsModal
        isOpen={Boolean(managingGroupsTarget)}
        mosqueName={managingGroupsTarget?.mosque.name}
        enableAutoSplit={Boolean(managingGroupsTarget?.mosque.enableAutoSplit)}
        supervisors={getMosqueSupervisors(managingGroupsTarget?.mosque)}
        students={managingGroupsTarget?.students ?? []}
        onClose={() => setManagingGroupsMosqueId(null)}
        onSaveAutoSplit={handleSaveMosqueAutoSplit}
      />

      <AmbassadorModal
        isOpen={isAmbassadorModalOpen}
        editingAmbassador={editingAmbassador}
        students={data.students}
        existingAmbassadors={data.ambassadors}
        onClose={() => {
          setIsAmbassadorModalOpen(false);
          setEditingAmbassador(null);
        }}
        onSave={handleSaveAmbassador}
      />

      <ConfirmDialog
        isOpen={Boolean(deletingStudent)}
        title="تأكيد حذف الطالب"
        message={
          deletingStudent
            ? `هل أنت متأكد من حذف الطالب «${deletingStudent.name}»؟ سيتم حذف جميع سجلات حضوره وغيابه نهائياً.`
            : ''
        }
        confirmLabel="نعم، احذف الطالب"
        onConfirm={handleConfirmDeleteStudent}
        onCancel={() => setDeletingStudent(null)}
      />

      <ConfirmDialog
        isOpen={Boolean(deletingAmbassador)}
        title="تأكيد حذف السفير"
        message={
          deletingAmbassador
            ? `هل أنت متأكد من حذف «${deletingAmbassador.name}» من قائمة سفراء الفجر نهائياً؟`
            : ''
        }
        confirmLabel="نعم، احذف السفير"
        onConfirm={handleConfirmDeleteAmbassador}
        onCancel={() => setDeletingAmbassador(null)}
      />

      <SettingsDrawer
        isOpen={isSettingsOpen}
        monthLabel={monthLabel}
        studentCount={data.students.length}
        recordCount={data.attendance.length}
        enableAutoSplit={Boolean(activeMosque?.enableAutoSplit)}
        supervisors={getMosqueSupervisors(activeMosque)}
        onClose={() => setIsSettingsOpen(false)}
        onToggleAutoSplit={(enabled) =>
          activeMosque && handleToggleMosqueAutoSplit(activeMosque, enabled)
        }
        onManageGroups={() =>
          activeMosque?.id && setManagingGroupsMosqueId(activeMosque.id)
        }
        onCopyWhatsApp={handleCopyWhatsApp}
        onShareReport={handleShareReport}
        onExportExcel={handleExportExcel}
        onExportCsv={handleExportCsv}
        onExportBackup={handleExportBackup}
        onRestoreBackupFile={handleRestoreBackupFile}
        onSelectExcelFile={handleSelectExcelFile}
      />

      <ExcelImportModal
        parsedWorkbook={parsedExcelWorkbook}
        mosqueName={activeMosque?.name ?? 'المسجد'}
        existingStudentCount={data.students.length}
        isImporting={isImportingExcel}
        onClose={() => !isImportingExcel && setParsedExcelWorkbook(null)}
        onConfirm={handleConfirmExcelImport}
      />

      <Toast toast={toast} />
    </div>
  );
}
