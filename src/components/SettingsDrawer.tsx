import React, { useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  FolderKanban,
  HardDriveUpload,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { ExcelExportScope } from '../utils/excelExport';

interface SettingsDrawerProps {
  isOpen: boolean;
  monthLabel: string;
  studentCount: number;
  recordCount: number;
  enableAutoSplit: boolean;
  supervisors: Array<{ id: string; name: string }>;
  onClose: () => void;
  onToggleAutoSplit: (enabled: boolean) => void;
  onManageGroups: () => void;
  onCopyWhatsApp: () => void;
  onShareReport: () => void;
  onExportExcel: (scope?: ExcelExportScope) => void;
  onExportCsv: () => void;
  onExportBackup: () => void;
  onRestoreBackupFile: (file: File) => void;
  onSelectExcelFile: (file: File) => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  isOpen,
  monthLabel,
  studentCount,
  recordCount,
  enableAutoSplit,
  supervisors,
  onClose,
  onToggleAutoSplit,
  onManageGroups,
  onCopyWhatsApp,
  onShareReport,
  onExportExcel,
  onExportCsv,
  onExportBackup,
  onRestoreBackupFile,
  onSelectExcelFile,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [excelScope, setExcelScope] = useState<ExcelExportScope>('all');

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onRestoreBackupFile(file);
    }
    e.target.value = '';
  };

  const handleExcelFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectExcelFile(file);
    }
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-stretch sm:justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-drawer-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border shadow-2xl sm:h-full sm:max-h-none sm:max-w-md sm:rounded-none sm:rounded-r-3xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag affordance */}
        <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-slate-500/30 sm:hidden" />

        {/* Drawer Header */}
        <div
          className="flex items-center justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2
              id="settings-drawer-title"
              className="font-display text-lg font-extrabold"
              style={{ color: 'var(--text)' }}
            >
              التقارير وحفظ البيانات
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {studentCount} طالب · {recordCount} سجل حضور · شهر {monthLabel}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق القائمة"
            className="flex h-10 w-10 items-center justify-center rounded-xl transition-colors"
            style={{
              backgroundColor: 'var(--card-elevated)',
              color: 'var(--text-muted)',
            }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Drawer Content */}
        <div className="fajr-scroll flex-1 space-y-5 overflow-y-auto p-5">
          {/* Group 1: Daily Reports */}
          <div className="space-y-2.5">
            <h3
              className="font-display text-xs font-extrabold"
              style={{ color: 'var(--text-muted)' }}
            >
              تقرير اليوم السريع
            </h3>

            <button
              type="button"
              onClick={() => {
                onCopyWhatsApp();
                onClose();
              }}
              className="flex w-full items-center gap-3 rounded-2xl border p-3.5 text-right transition-transform active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--gold-container)',
                borderColor: 'var(--gold)',
                color: 'var(--on-gold-container)',
              }}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F5C249] text-[#0B182E]">
                <Copy className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-extrabold">
                  نسخ تقرير اليوم للواتساب
                </div>
                <div className="text-xs opacity-80">
                  تقرير منسّق بالأسماء والملخص وجاهز للإرسال
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                onShareReport();
                onClose();
              }}
              className="flex w-full items-center gap-3 rounded-2xl border p-3.5 text-right transition-transform active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text)',
              }}
            >
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: 'var(--secondary-container)',
                  color: 'var(--secondary)',
                }}
              >
                <Share2 className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-bold">مشاركة التقرير</div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  مشاركة مباشرة عبر تطبيقات الجهاز أو النسخ التلقائي
                </div>
              </div>
            </button>
          </div>

          {/* Group 1.5: Optional Automatic Multi-Supervisor Split */}
          <div className="space-y-2.5">
            <h3
              className="font-display text-xs font-extrabold"
              style={{ color: 'var(--text-muted)' }}
            >
              إعدادات المسجد (اختياري)
            </h3>

            <div
              className="space-y-3 rounded-2xl border p-3.5 transition-colors"
              style={{
                backgroundColor: enableAutoSplit ? 'var(--gold-container)' : 'var(--card-elevated)',
                borderColor: enableAutoSplit ? 'var(--gold)' : 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: enableAutoSplit ? '#F5C249' : 'var(--surface)',
                      color: enableAutoSplit ? '#0B182E' : 'var(--gold)',
                    }}
                  >
                    <FolderKanban className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div
                      className="font-display text-sm font-bold"
                      style={{ color: enableAutoSplit ? 'var(--on-gold-container)' : 'var(--text)' }}
                    >
                      تقسيم الطلاب تلقائياً بين المشرفين
                    </div>
                    <div
                      className="text-xs"
                      style={{
                        color: enableAutoSplit ? 'var(--on-gold-container)' : 'var(--text-muted)',
                        opacity: enableAutoSplit ? 0.82 : 1,
                      }}
                    >
                      {enableAutoSplit
                        ? 'مفعّل · توزيع أبجدي متساوٍ وتلقائي'
                        : 'اختياري للمساجد التي تضم أكثر من مشرف'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  dir="ltr"
                  aria-checked={enableAutoSplit}
                  aria-label="تقسيم الطلاب تلقائياً بين المشرفين"
                  onClick={() => onToggleAutoSplit(!enableAutoSplit)}
                  className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 focus:outline-none"
                  style={{
                    backgroundColor: enableAutoSplit ? '#F5C249' : 'var(--surface)',
                    borderColor: enableAutoSplit ? '#F5C249' : 'var(--border)',
                  }}
                >
                  <span
                    className="inline-block h-4 w-4 rounded-full shadow-xs transition-transform duration-200"
                    style={{
                      backgroundColor: enableAutoSplit ? '#0B182E' : 'var(--text-muted)',
                      transform: enableAutoSplit ? 'translateX(23px)' : 'translateX(3px)',
                    }}
                  />
                </button>
              </div>

              {enableAutoSplit && (
                <div
                  className="flex items-center justify-between gap-2 border-t pt-2.5"
                  style={{ borderColor: 'rgba(245, 194, 73, 0.25)' }}
                >
                  <div
                    className="font-display truncate text-xs font-bold"
                    style={{ color: 'var(--on-gold-container)' }}
                  >
                    {supervisors.map((s) => s.name).join(' • ')}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onManageGroups();
                    }}
                    className="font-display shrink-0 rounded-lg bg-[#0B182E] px-2.5 py-1 text-[11px] font-extrabold text-[#F5C249] transition-transform active:scale-95"
                  >
                    تعديل الأسماء
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Group 2: Excel & Table Exports */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3
                className="font-display text-xs font-extrabold"
                style={{ color: 'var(--text-muted)' }}
              >
                تصدير تقارير الحضور
              </h3>

              {/* Scope Toggle: All Months (Default) vs Current Month Only */}
              <div
                className="inline-flex rounded-xl border p-0.5 text-[11px]"
                style={{
                  backgroundColor: 'var(--card-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
                role="group"
                aria-label="نطاق تصدير الإكسل"
              >
                <button
                  type="button"
                  onClick={() => setExcelScope('all')}
                  className="font-display rounded-lg px-2.5 py-1 font-bold transition-colors"
                  style={
                    excelScope === 'all'
                      ? { backgroundColor: 'var(--primary)', color: 'var(--bg)' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  كامل الشهور
                </button>
                <button
                  type="button"
                  onClick={() => setExcelScope('month')}
                  className="font-display rounded-lg px-2.5 py-1 font-bold transition-colors"
                  style={
                    excelScope === 'month'
                      ? { backgroundColor: 'var(--primary)', color: 'var(--bg)' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  الشهر الحالي فقط
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onExportExcel(excelScope);
                onClose();
              }}
              className="flex w-full items-center gap-3 rounded-2xl border p-3.5 text-right transition-transform active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text)',
              }}
            >
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: 'var(--present-bg)',
                  color: 'var(--present)',
                }}
              >
                <FileSpreadsheet className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-bold">
                  {excelScope === 'all'
                    ? 'تصدير تقرير إكسل الشامل (كامل الشهور)'
                    : `تصدير تقرير إكسل (${monthLabel})`}
                </div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {excelScope === 'all'
                    ? 'ورقة واحدة أفقية RTL بدون تجميد تشمل جميع الأيام المسجّلة'
                    : 'ورقة واحدة أفقية RTL بدون تجميد لأيام الشهر المحدّد فقط'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                onExportCsv();
                onClose();
              }}
              className="flex w-full items-center gap-3 rounded-2xl border p-3.5 text-right transition-transform active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text)',
              }}
            >
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: 'var(--secondary-container)',
                  color: 'var(--secondary)',
                }}
              >
                <Download className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-bold">
                  تصدير جدول الشهر (CSV)
                </div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  ملف نصي متوافق مع إكسل بترميز UTF-8 العربي
                </div>
              </div>
            </button>
          </div>

          {/* Group 3: Backup & Restore (100% Android Compatible) */}
          <div className="space-y-2.5">
            <h3
              className="font-display text-xs font-extrabold"
              style={{ color: 'var(--text-muted)' }}
            >
              النسخ الاحتياطي (متوافق مع تطبيق الأندرويد)
            </h3>

            <button
              type="button"
              onClick={() => {
                onExportBackup();
                onClose();
              }}
              className="flex w-full items-center gap-3 rounded-2xl border p-3.5 text-right transition-transform active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text)',
              }}
            >
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: 'var(--primary-container)',
                  color: 'var(--on-primary-container)',
                }}
              >
                <FileJson className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-bold">
                  حفظ نسخة احتياطية (JSON)
                </div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  تنزيل كافة الطلاب وسجلات الحضور بنسخة قابلة للاستعادة
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full items-center gap-3 rounded-2xl border p-3.5 text-right transition-transform active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text)',
              }}
            >
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: 'var(--excused-bg)',
                  color: 'var(--excused)',
                }}
              >
                <HardDriveUpload className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-bold">
                  استعادة نسخة احتياطية (JSON)
                </div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  استيراد ملف نسخة احتياطية من الأندرويد أو الويب
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => excelInputRef.current?.click()}
              className="flex w-full items-center gap-3 rounded-2xl border p-3.5 text-right transition-transform active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--present)',
                color: 'var(--text)',
              }}
            >
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: 'var(--present-bg)',
                  color: 'var(--present)',
                }}
              >
                <FileSpreadsheet className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-bold">
                  استيراد من ملف إكسل (Excel)
                </div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  قراءة ذكية لأوراق المسابقة (تحت/فوق 18) ومعاينة قبل الحفظ
                </div>
              </div>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleFileChange}
            />

            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              className="hidden"
              onChange={handleExcelFileChange}
            />
          </div>

          {/* Group 4: In-App PWA Install */}
          {!isInstalled && (isInstallable || isIOS) && (
            <div className="space-y-2.5">
              <h3
                className="font-display text-xs font-extrabold"
                style={{ color: 'var(--text-muted)' }}
              >
                تثبيت التطبيق على الجهاز
              </h3>

              {isInstallable ? (
                <button
                  type="button"
                  onClick={async () => {
                    await install();
                    onClose();
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl border p-3.5 text-right transition-transform active:scale-[0.98]"
                  style={{
                    backgroundColor: 'var(--primary-container)',
                    borderColor: 'var(--primary)',
                    color: 'var(--on-primary-container)',
                  }}
                >
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: 'var(--primary)', color: 'var(--bg)' }}
                  >
                    <Smartphone className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-display text-sm font-extrabold">
                      تثبيت «رجال الفجر» كتطبيق مستقل
                    </div>
                    <div className="text-xs opacity-85">
                      يعمل بدون إنترنت وبوصول فوري من الشاشة الرئيسية
                    </div>
                  </div>
                </button>
              ) : (
                <div
                  className="rounded-2xl border p-4 text-right"
                  style={{
                    backgroundColor: 'var(--card-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide((v) => !v)}
                    className="flex w-full items-center justify-between gap-2"
                  >
                    <span className="font-display flex items-center gap-2 text-sm font-bold">
                      <Smartphone className="h-4 w-4" style={{ color: 'var(--gold)' }} />
                      <span>طريقة التثبيت على آيفون / آيباد</span>
                    </span>
                    <span className="text-xs" style={{ color: 'var(--secondary)' }}>
                      {showIOSGuide ? 'إخفاء' : 'عرض الخطوات'}
                    </span>
                  </button>
                  {showIOSGuide && (
                    <ol
                      className="mt-3 list-decimal space-y-1.5 pr-5 text-xs leading-relaxed"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <li>اضغط على زر «مشاركة» (Share) في شريط متصفح Safari السفلي.</li>
                      <li>اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).</li>
                      <li>اضغط «إضافة» ليعمل التطبيق بشكل مستقل وبدون إنترنت.</li>
                    </ol>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
