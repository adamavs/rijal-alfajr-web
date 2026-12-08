import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActiveTab,
  AttendanceStatus,
  AttendanceStatusValue,
  Student,
  ThemeMode,
} from './types';
import {
  formatArabicFullDate,
  formatArabicMonthYear,
  getTodayDate,
  toDateKey,
} from './utils/dates';
import { buildAttendanceIndex, getStatusFromIndex } from './utils/stats';
import {
  AppDataState,
  exportBackupJsonFile,
  loadAppData,
  loadThemeMode,
  saveAppData,
  saveThemeMode,
  validateAndParseBackup,
} from './utils/storage';
import {
  buildWhatsAppDailyReport,
  copyTextToClipboard,
  exportMonthlyCsv,
  shareOrCopyReport,
} from './utils/reports';
import { exportMonthlyExcel } from './utils/excelExport';
import { TopBar } from './components/TopBar';
import { NavigationBar } from './components/NavigationBar';
import { TodayView } from './components/TodayView';
import { MonthlyTableView } from './components/MonthlyTableView';
import { LeaderboardView } from './components/LeaderboardView';
import { StudentsView } from './components/StudentsView';
import { StudentModal } from './components/StudentModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { SettingsDrawer } from './components/SettingsDrawer';
import { Toast, ToastMessage } from './components/Toast';

export default function App() {
  const [data, setData] = useState<AppDataState>(() => loadAppData());
  const [theme, setTheme] = useState<ThemeMode>(() => loadThemeMode());
  const [activeTab, setActiveTab] = useState<ActiveTab>('today');

  // Keep reference to today's date (refreshes automatically if date rolls over while open)
  const [todayDate, setTodayDate] = useState<Date>(() => getTodayDate());
  const todayKey = useMemo(() => toDateKey(todayDate), [todayDate]);
  const todayDateLabel = useMemo(() => formatArabicFullDate(todayDate), [todayDate]);

  // Selected Gregorian month for Monthly Table, Leaderboard, and Exports
  const [selectedYear, setSelectedYear] = useState<number>(() => todayDate.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(() => todayDate.getMonth());

  // Modals & Drawer state
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isStudentModalOpen, setIsStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [deletingStudent, setDeletingStudent] = useState<Student | null>(null);

  // Toast feedback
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

  // Persist app data on every change
  useEffect(() => {
    saveAppData(data);
  }, [data]);

  // Apply and persist theme class + theme-color meta tag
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

  // Periodically check for midnight date change if app stays open overnight
  useEffect(() => {
    const timer = window.setInterval(() => {
      const fresh = getTodayDate();
      if (toDateKey(fresh) !== todayKey) {
        setTodayDate(fresh);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [todayKey]);

  // Attendance lookup index
  const attendanceIndex = useMemo(
    () => buildAttendanceIndex(data.attendance),
    [data.attendance]
  );

  // Today's summary for Top Bar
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
  // Attendance Actions
  // =========================================================================
  const handleSetStatus = useCallback(
    (studentId: number, dateKey: string, status: AttendanceStatusValue) => {
      setData((prev) => {
        const filtered = prev.attendance.filter(
          (r) => !(r.studentId === studentId && r.dateKey === dateKey)
        );
        if (status === AttendanceStatus.EMPTY) {
          return { ...prev, attendance: filtered };
        }
        return {
          ...prev,
          attendance: [...filtered, { studentId, dateKey, status }],
        };
      });
    },
    []
  );

  const handleMarkAllPresent = useCallback(() => {
    if (data.students.length === 0) return;
    setData((prev) => {
      const remaining = prev.attendance.filter((r) => r.dateKey !== todayKey);
      const todayRecords = prev.students.map((s) => ({
        studentId: s.id,
        dateKey: todayKey,
        status: AttendanceStatus.PRESENT,
      }));
      return {
        ...prev,
        attendance: [...remaining, ...todayRecords],
      };
    });
    showToast(`تم تسجيل حضور جميع الطلاب (${data.students.length}) لليوم.`, 'success');
  }, [data.students.length, todayKey, showToast]);

  // =========================================================================
  // Student CRUD Actions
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
    (payload: { name: string; phone: string; note: string }) => {
      if (editingStudent) {
        setData((prev) => ({
          ...prev,
          students: prev.students.map((s) =>
            s.id === editingStudent.id
              ? { ...s, name: payload.name, phone: payload.phone, note: payload.note }
              : s
          ),
        }));
        showToast(`تم تحديث بيانات الطالب «${payload.name}».`, 'success');
      } else {
        setData((prev) => {
          const maxId = prev.students.reduce((m, s) => (s.id > m ? s.id : m), 0);
          const newStudent: Student = {
            id: maxId + 1,
            name: payload.name,
            phone: payload.phone,
            note: payload.note,
            createdAt: Date.now(),
          };
          return {
            ...prev,
            students: [...prev.students, newStudent],
          };
        });
        showToast(`تمت إضافة الطالب «${payload.name}».`, 'success');
      }
      setIsStudentModalOpen(false);
      setEditingStudent(null);
    },
    [editingStudent, showToast]
  );

  const handleConfirmDeleteStudent = useCallback(() => {
    if (!deletingStudent) return;
    const removedName = deletingStudent.name;
    const removedId = deletingStudent.id;
    setData((prev) => ({
      students: prev.students.filter((s) => s.id !== removedId),
      attendance: prev.attendance.filter((r) => r.studentId !== removedId),
    }));
    setDeletingStudent(null);
    showToast(`تم حذف الطالب «${removedName}» وجميع سجلات حضوره.`, 'info');
  }, [deletingStudent, showToast]);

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
  // Reports, Exports & Backup/Restore
  // =========================================================================
  const handleCopyWhatsApp = useCallback(async () => {
    const text = buildWhatsAppDailyReport(data.students, data.attendance, todayDate);
    const copied = await copyTextToClipboard(text);
    if (copied) {
      showToast('تم نسخ تقرير اليوم للواتساب بنجاح.', 'success');
    } else {
      showToast('تعذّر النسخ التلقائي، يرجى المحاولة مرة أخرى.', 'error');
    }
  }, [data.students, data.attendance, todayDate, showToast]);

  const handleShareReport = useCallback(async () => {
    const text = buildWhatsAppDailyReport(data.students, data.attendance, todayDate);
    const outcome = await shareOrCopyReport(text);
    if (outcome === 'copied') {
      showToast('تم نسخ التقرير إلى الحافظة للمشاركة.', 'success');
    } else if (outcome === 'failed') {
      showToast('تعذّرت مشاركة التقرير.', 'error');
    }
  }, [data.students, data.attendance, todayDate, showToast]);

  const handleExportExcel = useCallback(async () => {
    try {
      const filename = await exportMonthlyExcel(
        data.students,
        data.attendance,
        selectedYear,
        selectedMonth
      );
      showToast(`تم تصدير ملف الإكسل (${filename}) بنجاح.`, 'success');
    } catch {
      showToast('حدث خطأ أثناء إنشاء ملف الإكسل.', 'error');
    }
  }, [data.students, data.attendance, selectedYear, selectedMonth, showToast]);

  const handleExportCsv = useCallback(() => {
    try {
      const filename = exportMonthlyCsv(
        data.students,
        data.attendance,
        selectedYear,
        selectedMonth
      );
      showToast(`تم تصدير جدول الشهر (${filename}) بنجاح.`, 'success');
    } catch {
      showToast('حدث خطأ أثناء تصدير ملف CSV.', 'error');
    }
  }, [data.students, data.attendance, selectedYear, selectedMonth, showToast]);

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
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const result = validateAndParseBackup(parsed);
        if (!result.ok) {
          showToast(result.error ?? 'ملف النسخة الاحتياطية غير صالح.', 'error');
          return;
        }
        setData(result.data);
        try {
          localStorage.setItem('rijal_al_fajr_seeded', 'true');
        } catch {
          // ignore
        }
        setIsSettingsOpen(false);
        showToast(
          `تمت استعادة النسخة الاحتياطية بنجاح (${result.data.students.length} طالب و ${result.data.attendance.length} سجل).`,
          'success'
        );
      } catch {
        showToast('تعذّر قراءة ملف JSON، تأكد من اختيار نسخة احتياطية صالحة.', 'error');
      }
    },
    [showToast]
  );

  return (
    <div
      className="min-h-dvh flex flex-col transition-colors duration-200"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
    >
      {/* Top Sticky App Bar */}
      <TopBar
        todayDateLabel={todayDateLabel}
        presentToday={todayStats.present}
        totalStudents={todayStats.total}
        todayPercent={todayStats.percent}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      {/* Responsive Body: Right Nav Rail (>=700px) + Main Content */}
      <div className="mx-auto flex w-full max-w-7xl flex-1">
        <NavigationBar
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          studentCount={data.students.length}
          theme={theme}
        />

        <main className="min-w-0 flex-1 px-4 pt-5 pb-24 sm:px-6 min-[700px]:pb-10">
          {activeTab === 'today' && (
            <TodayView
              students={data.students}
              attendanceIndex={attendanceIndex}
              todayKey={todayKey}
              todayDateLabel={todayDateLabel}
              todayReferenceDate={todayDate}
              onSetStatus={handleSetStatus}
              onMarkAllPresent={handleMarkAllPresent}
              onCopyWhatsApp={handleCopyWhatsApp}
              onShareReport={handleShareReport}
              onAddStudent={handleOpenAddStudent}
            />
          )}

          {activeTab === 'month' && (
            <MonthlyTableView
              students={data.students}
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
              attendanceIndex={attendanceIndex}
              year={selectedYear}
              monthIndex={selectedMonth}
              todayReferenceDate={todayDate}
              onPrevMonth={handlePrevMonth}
              onNextMonth={handleNextMonth}
            />
          )}

          {activeTab === 'students' && (
            <StudentsView
              students={data.students}
              attendanceIndex={attendanceIndex}
              year={selectedYear}
              monthIndex={selectedMonth}
              todayReferenceDate={todayDate}
              onAddStudent={handleOpenAddStudent}
              onEditStudent={handleOpenEditStudent}
              onDeleteStudent={setDeletingStudent}
            />
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <StudentModal
        isOpen={isStudentModalOpen}
        editingStudent={editingStudent}
        onClose={() => {
          setIsStudentModalOpen(false);
          setEditingStudent(null);
        }}
        onSave={handleSaveStudent}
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

      <SettingsDrawer
        isOpen={isSettingsOpen}
        monthLabel={monthLabel}
        studentCount={data.students.length}
        recordCount={data.attendance.length}
        onClose={() => setIsSettingsOpen(false)}
        onCopyWhatsApp={handleCopyWhatsApp}
        onShareReport={handleShareReport}
        onExportExcel={handleExportExcel}
        onExportCsv={handleExportCsv}
        onExportBackup={handleExportBackup}
        onRestoreBackupFile={handleRestoreBackupFile}
      />

      {/* Toast & Offline Banner */}
      <Toast toast={toast} />
    </div>
  );
}
