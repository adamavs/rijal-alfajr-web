import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  FileSpreadsheet,
  GitMerge,
  Info,
  Layers,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Star,
  Users,
  X,
} from 'lucide-react';
import {
  buildExcelPreview,
  ExcelDayPattern,
  ExcelImportOptions,
  ExcelPreviewSummary,
  ParsedExcelWorkbook,
} from '../utils/excelImport';

function getDayPatternLabel(pattern: ExcelDayPattern): string {
  switch (pattern) {
    case 'day_number':
      return 'صيغة يوم + رقم';
    case 'weekday':
      return 'أسماء أيام الأسبوع';
    case 'explicit_date':
      return 'تواريخ مباشرة من الجدول';
    case 'numeric_seq':
      return 'أرقام أيام متسلسلة';
    case 'none':
    default:
      return 'قائمة أسماء فقط';
  }
}

interface ExcelImportModalProps {
  parsedWorkbook: ParsedExcelWorkbook | null;
  mosqueName: string;
  existingStudentCount: number;
  isImporting: boolean;
  onClose: () => void;
  onConfirm: (preview: ExcelPreviewSummary, options: ExcelImportOptions) => Promise<void>;
}

const DEFAULT_DAY_ONE_DATE = '2026-11-29';

export const ExcelImportModal: React.FC<ExcelImportModalProps> = ({
  parsedWorkbook,
  mosqueName,
  existingStudentCount,
  isImporting,
  onClose,
  onConfirm,
}) => {
  const [startDateKey, setStartDateKey] = useState(DEFAULT_DAY_ONE_DATE);
  const [lastRecordedDay, setLastRecordedDay] = useState(1);
  const [treatEmptyAsAbsent, setTreatEmptyAsAbsent] = useState(true);
  const [treatNotesAsExcused, setTreatNotesAsExcused] = useState(true);
  const [mergeDuplicates, setMergeDuplicates] = useState(true);
  const [saveMode, setSaveMode] = useState<'merge' | 'replace'>('merge');

  // Reset defaults whenever a new Excel file is parsed
  useEffect(() => {
    if (!parsedWorkbook) return;
    setStartDateKey(DEFAULT_DAY_ONE_DATE);
    setLastRecordedDay(parsedWorkbook.isNamesOnly ? 0 : parsedWorkbook.detectedLastDay);
    setTreatEmptyAsAbsent(true);
    setTreatNotesAsExcused(true);
    setMergeDuplicates(true);
    setSaveMode('merge');
  }, [parsedWorkbook]);

  const options = useMemo<ExcelImportOptions>(
    () => ({
      startDateKey,
      lastRecordedDay,
      treatEmptyAsAbsent,
      treatNotesAsExcused,
      mergeDuplicates,
      saveMode,
    }),
    [
      startDateKey,
      lastRecordedDay,
      treatEmptyAsAbsent,
      treatNotesAsExcused,
      mergeDuplicates,
      saveMode,
    ]
  );

  const preview = useMemo<ExcelPreviewSummary | null>(() => {
    if (!parsedWorkbook) return null;
    return buildExcelPreview(parsedWorkbook, options);
  }, [parsedWorkbook, options]);

  if (!parsedWorkbook || !preview) return null;

  const clampDay = (val: number) => {
    if (parsedWorkbook.isNamesOnly || parsedWorkbook.maxDayColumn <= 0) return 0;
    return Math.max(1, Math.min(Math.trunc(val || 1), parsedWorkbook.maxDayColumn));
  };

  const handleLastDayInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = Number.parseInt(e.target.value, 10);
    if (!Number.isFinite(raw)) {
      setLastRecordedDay(parsedWorkbook.isNamesOnly ? 0 : 1);
      return;
    }
    setLastRecordedDay(clampDay(raw));
  };

  const handleConfirmClick = async () => {
    if (isImporting || (preview.totalStudents === 0 && preview.ambassadorCount === 0)) return;
    await onConfirm(preview, options);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="excel-import-modal-title"
      onClick={() => !isImporting && onClose()}
    >
      <div
        className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border shadow-2xl sm:max-w-xl sm:rounded-3xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Handle */}
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-slate-500/30 sm:hidden" />

        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex min-w-0 items-start gap-3">
            <span
              className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
              style={{
                backgroundColor: 'var(--present-bg)',
                color: 'var(--present)',
              }}
            >
              <FileSpreadsheet className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="excel-import-modal-title"
                className="font-display text-base font-extrabold sm:text-lg"
                style={{ color: 'var(--text)' }}
              >
                معاينة الاستيراد من إكسل
              </h2>
              <p
                className="mt-0.5 truncate text-xs"
                style={{ color: 'var(--text-muted)' }}
                title={parsedWorkbook.fileName}
              >
                {mosqueName} · {parsedWorkbook.fileName}
              </p>
              <p className="mt-1 text-[11px]" style={{ color: 'var(--primary)' }}>
                الأوراق المقروءة: {parsedWorkbook.sheetNamesUsed.join(' ، ')} ·{' '}
                {getDayPatternLabel(parsedWorkbook.detectedDayPattern)}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            aria-label="إغلاق نافذة الاستيراد"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors disabled:opacity-50"
            style={{
              backgroundColor: 'var(--card-elevated)',
              color: 'var(--text-muted)',
            }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="fajr-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* 1. Instant Live Preview Summary */}
          <section
            className="space-y-3 rounded-2xl border p-4"
            style={{
              backgroundColor: 'var(--card-elevated)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-display flex items-center gap-2 text-sm font-extrabold">
                <Users className="h-4 w-4" style={{ color: 'var(--primary)' }} />
                <span>ملخص المعاينة الفوري</span>
              </div>
              <span
                className="font-display tabular-nums text-xs font-bold"
                style={{ color: 'var(--primary)' }}
              >
                {preview.totalStudents} طالب · {preview.totalRecords} سجل
              </span>
            </div>

            {/* Branch Breakdown + Duplicates */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {parsedWorkbook.hasCompetitionBranches ? (
                <>
                  <div
                    className="rounded-xl border px-3 py-2"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      فرع تحت 18
                    </div>
                    <div className="font-display tabular-nums mt-0.5 text-lg font-extrabold">
                      {preview.under18Count}
                    </div>
                  </div>
                  <div
                    className="rounded-xl border px-3 py-2"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      فرع فوق 18
                    </div>
                    <div className="font-display tabular-nums mt-0.5 text-lg font-extrabold">
                      {preview.over18Count}
                    </div>
                  </div>
                </>
              ) : (
                <div
                  className="rounded-xl border px-3 py-2 sm:col-span-2"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    إجمالي الطلاب المكتشفين
                  </div>
                  <div className="font-display tabular-nums mt-0.5 text-lg font-extrabold">
                    {preview.totalStudents}
                  </div>
                </div>
              )}

              <div
                className="col-span-2 rounded-xl border px-3 py-2 sm:col-span-1"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  مكررين سيتم دمجهم
                </div>
                <div
                  className="font-display tabular-nums mt-0.5 text-lg font-extrabold"
                  style={{
                    color: preview.duplicatesMerged > 0 ? 'var(--primary)' : 'var(--text)',
                  }}
                >
                  {preview.duplicatesMerged}
                </div>
              </div>
            </div>

            {parsedWorkbook.isNamesOnly ? (
              <div
                className="flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
                style={{
                  backgroundColor: 'var(--gold-container)',
                  borderColor: 'var(--gold)',
                  color: 'var(--on-gold-container)',
                }}
              >
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  لم يُعثر على أعمدة أيام حضور داخل هذا الملف؛ سيتم استيراد قائمة أسماء الطلاب
                  بنجاح (0 سجل حضور) ويمكنك بدء التحضير مباشرةً بعد الحفظ.
                </span>
              </div>
            ) : (
              /* Attendance Records Counts */
              <div className="grid grid-cols-3 gap-2">
                <div
                  className="rounded-xl border px-3 py-2 text-center"
                  style={{
                    backgroundColor: 'var(--present-bg)',
                    borderColor: 'transparent',
                    color: 'var(--present)',
                  }}
                >
                  <div className="flex items-center justify-center gap-1 text-[11px] font-bold">
                    <Check className="h-3.5 w-3.5" />
                    <span>حاضر</span>
                  </div>
                  <div className="font-display tabular-nums mt-0.5 text-lg font-extrabold">
                    {preview.presentCount}
                  </div>
                </div>

                <div
                  className="rounded-xl border px-3 py-2 text-center"
                  style={{
                    backgroundColor: 'var(--absent-bg)',
                    borderColor: 'transparent',
                    color: 'var(--absent)',
                  }}
                >
                  <div className="flex items-center justify-center gap-1 text-[11px] font-bold">
                    <X className="h-3.5 w-3.5" />
                    <span>غائب</span>
                  </div>
                  <div className="font-display tabular-nums mt-0.5 text-lg font-extrabold">
                    {preview.absentCount}
                  </div>
                </div>

                <div
                  className="rounded-xl border px-3 py-2 text-center"
                  style={{
                    backgroundColor: 'var(--excused-bg)',
                    borderColor: 'transparent',
                    color: 'var(--excused)',
                  }}
                >
                  <div className="flex items-center justify-center gap-1 text-[11px] font-bold">
                    <Clock className="h-3.5 w-3.5" />
                    <span>بعذر</span>
                  </div>
                  <div className="font-display tabular-nums mt-0.5 text-lg font-extrabold">
                    {preview.excusedCount}
                  </div>
                </div>
              </div>
            )}

            {preview.ambassadorCount > 0 && (
              <div
                className="flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
                style={{
                  backgroundColor: 'var(--gold-container)',
                  borderColor: 'var(--gold)',
                  color: 'var(--on-gold-container)',
                }}
              >
                <Star className="mt-0.5 h-4 w-4 shrink-0 fill-current" />
                <span>
                  <strong className="font-display font-extrabold">سفير الفجر:</strong> تم اكتشاف{' '}
                  <strong className="font-display tabular-nums">{preview.ambassadorCount}</strong>{' '}
                  سفير بإجمالي{' '}
                  <strong className="font-display tabular-nums">
                    {preview.ambassadorTotalInvitees}
                  </strong>{' '}
                  مدعو سيتم استيرادهم تلقائياً.
                </span>
              </div>
            )}

            {parsedWorkbook.mergedCellsExpanded > 0 && (
              <div
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--surface)',
                  color: 'var(--text-muted)',
                }}
              >
                <Layers className="h-4 w-4 shrink-0" style={{ color: 'var(--secondary)' }} />
                <span>
                  تمت معالجة وفك دمج{' '}
                  <strong className="font-display tabular-nums" style={{ color: 'var(--text)' }}>
                    {parsedWorkbook.mergedCellsExpanded}
                  </strong>{' '}
                  خلية مدمجة داخل أعمدة الأيام تلقائياً.
                </span>
              </div>
            )}
          </section>

          {/* 2. Date of Day 1 & Last Recorded Day (shown only when attendance day columns exist) */}
          {!parsedWorkbook.isNamesOnly && (
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div
                className="rounded-2xl border p-3.5"
                style={{
                  backgroundColor: 'var(--card-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <label
                  htmlFor="excel-start-date"
                  className="font-display mb-2 flex items-center gap-1.5 text-xs font-bold"
                  style={{ color: 'var(--text)' }}
                >
                  <Calendar className="h-3.5 w-3.5" style={{ color: 'var(--primary)' }} />
                  <span>
                    {parsedWorkbook.hasExplicitDates ? 'السنة المرجعية / تاريخ البداية' : 'تاريخ يوم 1'}
                  </span>
                </label>
                <input
                  id="excel-start-date"
                  type="date"
                  value={startDateKey}
                  disabled={isImporting}
                  onChange={(e) => {
                    if (e.target.value) setStartDateKey(e.target.value);
                  }}
                  dir="ltr"
                  className="font-display tabular-nums h-11 w-full rounded-xl border px-3 text-sm font-bold outline-none transition-colors focus:ring-2"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                />
                <p
                  className="mt-2 text-[11px] leading-relaxed"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {parsedWorkbook.hasExplicitDates
                    ? 'التواريخ المقروءة من الملف: '
                    : 'نطاق التواريخ الناتج: '}
                  <span
                    className="font-display tabular-nums font-bold"
                    style={{ color: 'var(--primary)' }}
                    dir="ltr"
                  >
                    {preview.startDateKey} → {preview.endDateKey}
                  </span>
                </p>
              </div>

              {!parsedWorkbook.isNamesOnly && (
                <div
                  className="rounded-2xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--card-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <label
                    htmlFor="excel-last-day"
                    className="font-display mb-2 flex items-center justify-between gap-2 text-xs font-bold"
                    style={{ color: 'var(--text)' }}
                  >
                    <span>آخر يوم مرصود</span>
                    <span className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                      (من 1 إلى {parsedWorkbook.maxDayColumn})
                    </span>
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isImporting || lastRecordedDay <= 1}
                      onClick={() => setLastRecordedDay((d) => clampDay(d - 1))}
                      aria-label="تقليل آخر يوم مرصود"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-transform active:scale-95 disabled:opacity-40"
                      style={{
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                      }}
                    >
                      <Minus className="h-4 w-4" />
                    </button>

                    <input
                      id="excel-last-day"
                      type="number"
                      min={1}
                      max={parsedWorkbook.maxDayColumn}
                      value={lastRecordedDay}
                      disabled={isImporting}
                      onChange={handleLastDayInputChange}
                      dir="ltr"
                      className="font-display tabular-nums h-11 min-w-0 flex-1 rounded-xl border px-3 text-center text-base font-extrabold outline-none focus:ring-2"
                      style={{
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                      }}
                    />

                    <button
                      type="button"
                      disabled={isImporting || lastRecordedDay >= parsedWorkbook.maxDayColumn}
                      onClick={() => setLastRecordedDay((d) => clampDay(d + 1))}
                      aria-label="زيادة آخر يوم مرصود"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-transform active:scale-95 disabled:opacity-40"
                      style={{
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                      }}
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>

                  <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    تم اكتشافه تلقائياً:{' '}
                    <strong className="font-display tabular-nums" style={{ color: 'var(--text)' }}>
                      يوم {parsedWorkbook.detectedLastDay}
                    </strong>
                  </p>
                </div>
              )}
            </section>
          )}

          {/* 3. Quick Options */}
          <section className="space-y-2">
            <h3
              className="font-display text-xs font-extrabold"
              style={{ color: 'var(--text-muted)' }}
            >
              خيارات التحويل والدمج
            </h3>

            {!parsedWorkbook.isNamesOnly && (
              <>
                <label
                  className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-2xl border px-3.5 py-2.5 transition-colors"
                  style={{
                    backgroundColor: 'var(--card-elevated)',
                    borderColor: treatEmptyAsAbsent ? 'var(--border)' : 'var(--border-subtle)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={treatEmptyAsAbsent}
                    disabled={isImporting}
                    onChange={(e) => setTreatEmptyAsAbsent(e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-[#F5C249]"
                  />
                  <span className="text-xs font-medium leading-relaxed sm:text-sm">
                    اعتبار الخانات الفارغة (ضمن الأيام المرصودة) كـ «غائب»
                  </span>
                </label>

                <label
                  className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-2xl border px-3.5 py-2.5 transition-colors"
                  style={{
                    backgroundColor: 'var(--card-elevated)',
                    borderColor: treatNotesAsExcused ? 'var(--border)' : 'var(--border-subtle)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={treatNotesAsExcused}
                    disabled={isImporting}
                    onChange={(e) => setTreatNotesAsExcused(e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-[#F5C249]"
                  />
                  <span className="text-xs font-medium leading-relaxed sm:text-sm">
                    اعتبار الملاحظات النصية والمدمجة (مثل «لم يدري بأمر الحملة») كـ «بعذر»
                  </span>
                </label>
              </>
            )}

            <label
              className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-2xl border px-3.5 py-2.5 transition-colors"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: mergeDuplicates ? 'var(--border)' : 'var(--border-subtle)',
              }}
            >
              <input
                type="checkbox"
                checked={mergeDuplicates}
                disabled={isImporting}
                onChange={(e) => setMergeDuplicates(e.target.checked)}
                className="h-5 w-5 shrink-0 accent-[#F5C249]"
              />
              <span className="text-xs font-medium leading-relaxed sm:text-sm">
                دمج الأسماء المكررة تلقائياً (أولوية: حاضر ← بعذر ← غائب)
              </span>
            </label>
          </section>

          {/* 4. Save Mode Selection */}
          <section className="space-y-2">
            <h3
              className="font-display text-xs font-extrabold"
              style={{ color: 'var(--text-muted)' }}
            >
              طريقة الحفظ في المسجد
            </h3>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={isImporting}
                onClick={() => setSaveMode('merge')}
                className="flex items-start gap-2.5 rounded-2xl border p-3.5 text-right transition-all"
                style={
                  saveMode === 'merge'
                    ? {
                        backgroundColor: 'var(--gold-container)',
                        borderColor: 'var(--primary)',
                        color: 'var(--on-gold-container)',
                      }
                    : {
                        backgroundColor: 'var(--card-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text)',
                      }
                }
              >
                <GitMerge
                  className="mt-0.5 h-5 w-5 shrink-0"
                  style={{
                    color: saveMode === 'merge' ? 'var(--primary)' : 'var(--text-muted)',
                  }}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-display text-sm font-extrabold">
                    دمج مع البيانات الحالية
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed opacity-85">
                    يضيف الطلاب الجدد ويحدّث الأيام المستوردة دون حذف أي طالب مسجل مسبقاً.
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={isImporting}
                onClick={() => setSaveMode('replace')}
                className="flex items-start gap-2.5 rounded-2xl border p-3.5 text-right transition-all"
                style={
                  saveMode === 'replace'
                    ? {
                        backgroundColor: 'var(--absent-bg)',
                        borderColor: 'var(--absent)',
                        color: 'var(--absent)',
                      }
                    : {
                        backgroundColor: 'var(--card-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text)',
                      }
                }
              >
                <RefreshCw
                  className="mt-0.5 h-5 w-5 shrink-0"
                  style={{
                    color: saveMode === 'replace' ? 'var(--absent)' : 'var(--text-muted)',
                  }}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-display text-sm font-extrabold">
                    استبدال كامل بيانات المسجد
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed opacity-85">
                    يحذف جميع الطلاب والسجلات الحالية ويعتمد ملف الإكسل فقط.
                  </p>
                </div>
              </button>
            </div>

            {saveMode === 'replace' && (
              <div
                className="flex items-start gap-2.5 rounded-2xl border p-3.5 text-xs leading-relaxed"
                style={{
                  backgroundColor: 'var(--absent-bg)',
                  borderColor: 'var(--absent)',
                  color: 'var(--absent)',
                }}
                role="alert"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <strong className="font-display block font-extrabold">
                    تحذير هام قبل الاستبدال الكامل
                  </strong>
                  <span>
                    سيتم حذف جميع بيانات المسجد الحالية
                    {existingStudentCount > 0 ? ` (${existingStudentCount} طالب وسجلاتهم)` : ''}{' '}
                    نهائياً واستبدالها ببيانات ملف الإكسل فقط.
                  </span>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Sticky Footer */}
        <div
          className="flex flex-col-reverse gap-2.5 border-t px-5 py-4 sm:flex-row sm:items-center sm:justify-end"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            className="font-display flex h-12 items-center justify-center rounded-xl border px-5 text-sm font-bold transition-colors disabled:opacity-50"
            style={{
              backgroundColor: 'var(--card-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text)',
            }}
          >
            إلغاء
          </button>

          <button
            type="button"
            disabled={isImporting || (preview.totalStudents === 0 && preview.ambassadorCount === 0)}
            onClick={handleConfirmClick}
            className="font-display flex h-12 items-center justify-center gap-2 rounded-xl px-6 text-sm font-extrabold shadow-md transition-transform active:scale-[0.98] disabled:opacity-55"
            style={
              saveMode === 'replace'
                ? { backgroundColor: 'var(--absent)', color: '#FFFFFF' }
                : { backgroundColor: '#F5C249', color: '#0B182E' }
            }
          >
            {isImporting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>جاري الاستيراد والمزامنة...</span>
              </>
            ) : (
              <>
                <Check className="h-4 w-4" />
                <span>تأكيد الاستيراد والحفظ</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
