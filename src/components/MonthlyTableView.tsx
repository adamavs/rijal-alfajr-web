import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  Flame,
  Search,
  X,
} from 'lucide-react';
import { AttendanceStatus, AttendanceStatusValue, Student } from '../types';
import { AutoSplitResult } from '../utils/autoSplit';
import { formatArabicMonthYear, getMonthDays } from '../utils/dates';
import {
  calculateStudentMonthStats,
  getNextCycledStatus,
  getStatusFromIndex,
} from '../utils/stats';
import { GROUP_FILTER_ALL, GroupFilterBar } from './GroupFilterBar';

interface MonthlyTableViewProps {
  students: Student[];
  autoSplit?: AutoSplitResult;
  attendanceIndex: Map<number, Map<string, 1 | 2 | 3>>;
  year: number;
  monthIndex: number;
  todayKey: string;
  todayReferenceDate: Date;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onGoToTodayMonth: () => void;
  onSetStatus: (studentId: number, dateKey: string, status: AttendanceStatusValue) => void;
  onExportExcel: (scope?: 'all' | 'month') => void;
  onExportCsv: () => void;
}

export const MonthlyTableView: React.FC<MonthlyTableViewProps> = ({
  students,
  autoSplit,
  attendanceIndex,
  year,
  monthIndex,
  todayKey,
  todayReferenceDate,
  onPrevMonth,
  onNextMonth,
  onGoToTodayMonth,
  onSetStatus,
  onExportExcel,
  onExportCsv,
}) => {
  const [query, setQuery] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string>(GROUP_FILTER_ALL);
  const [scrollRequest, setScrollRequest] = useState(0);
  const todayColRef = useRef<HTMLTableCellElement | null>(null);

  const isSplitActive = Boolean(autoSplit?.isActive);

  const effectiveGroupId = useMemo(() => {
    if (!isSplitActive || !autoSplit) return GROUP_FILTER_ALL;
    if (selectedGroupId === GROUP_FILTER_ALL) return GROUP_FILTER_ALL;
    return autoSplit.supervisorById.has(selectedGroupId) ? selectedGroupId : GROUP_FILTER_ALL;
  }, [isSplitActive, autoSplit, selectedGroupId]);

  const days = useMemo(
    () => getMonthDays(year, monthIndex, todayKey),
    [year, monthIndex, todayKey]
  );

  const monthLabel = useMemo(() => formatArabicMonthYear(year, monthIndex), [year, monthIndex]);

  const filteredStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((s) => {
      if (isSplitActive && autoSplit && effectiveGroupId !== GROUP_FILTER_ALL) {
        if (autoSplit.studentToSupervisorId.get(s.id) !== effectiveGroupId) {
          return false;
        }
      }
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        s.note.toLowerCase().includes(q)
      );
    });
  }, [students, query, isSplitActive, autoSplit, effectiveGroupId]);

  // Auto-scroll to today's column when mounted on current month or when "اليوم" button clicked
  useEffect(() => {
    if (todayColRef.current) {
      todayColRef.current.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [year, monthIndex, scrollRequest]);

  const handleJumpToday = () => {
    onGoToTodayMonth();
    setScrollRequest((n) => n + 1);
  };

  return (
    <div className="space-y-4">
      {/* Month Navigation + Quick Export Toolbar */}
      <section
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5 sm:p-4"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* Month Stepper */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onPrevMonth}
            aria-label="الشهر السابق"
            title="الشهر السابق"
            className="flex h-11 w-11 items-center justify-center rounded-xl border transition-colors active:scale-95"
            style={{
              backgroundColor: 'var(--card-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text)',
            }}
          >
            <ChevronRight className="h-5 w-5" />
          </button>

          <div className="min-w-[130px] text-center">
            <h2
              className="font-display text-base font-extrabold sm:text-lg"
              style={{ color: 'var(--text)' }}
            >
              {monthLabel}
            </h2>
          </div>

          <button
            type="button"
            onClick={onNextMonth}
            aria-label="الشهر التالي"
            title="الشهر التالي"
            className="flex h-11 w-11 items-center justify-center rounded-xl border transition-colors active:scale-95"
            style={{
              backgroundColor: 'var(--card-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text)',
            }}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={handleJumpToday}
            className="font-display flex h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-transform active:scale-95 whitespace-nowrap sm:text-sm"
            style={{
              backgroundColor: 'var(--gold-container)',
              borderColor: 'var(--gold)',
              color: 'var(--on-gold-container)',
            }}
          >
            <Calendar className="h-4 w-4 shrink-0" />
            <span>اليوم</span>
          </button>
        </div>

        {/* Quick Export Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onExportExcel('all')}
            title="تصدير تقرير إكسل الشامل لكامل الشهور"
            className="font-display flex h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-transform active:scale-95 whitespace-nowrap sm:text-sm"
            style={{
              backgroundColor: 'var(--present-bg)',
              borderColor: 'var(--present)',
              color: 'var(--present)',
            }}
          >
            <FileSpreadsheet className="h-4 w-4 shrink-0" />
            <span>تصدير إكسل</span>
          </button>

          <button
            type="button"
            onClick={onExportCsv}
            className="font-display flex h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-transform active:scale-95 whitespace-nowrap sm:text-sm"
            style={{
              backgroundColor: 'var(--secondary-container)',
              borderColor: 'var(--secondary)',
              color: 'var(--secondary)',
            }}
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>CSV</span>
          </button>
        </div>
      </section>

      {/* Optional Lightweight Supervisor Filter (only when auto-split is enabled) */}
      {isSplitActive && autoSplit && (
        <GroupFilterBar
          groups={autoSplit.supervisors}
          selectedGroupId={effectiveGroupId}
          onSelectGroup={setSelectedGroupId}
          counts={autoSplit.counts}
          rangeLabelsById={autoSplit.rangeLabelsById}
          showUnassigned={false}
          label="المشرف:"
          compact
        />
      )}

      {/* Search + Status Legend */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-md">
          <Search
            className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="تصفية الطلاب في الجدول..."
            className="h-11 w-full rounded-2xl border pr-10 pl-4 text-sm outline-none"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text)',
            }}
          />
        </div>

        {/* Color Legend */}
        <div
          className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border px-4 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          <span className="font-display font-bold" style={{ color: 'var(--text)' }}>
            دليل الحالات:
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="flex h-5 w-5 items-center justify-center rounded-md"
              style={{ backgroundColor: 'var(--present-bg)', color: 'var(--present)' }}
            >
              <Check className="h-3.5 w-3.5" />
            </span>
            <span>حاضر</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="flex h-5 w-5 items-center justify-center rounded-md"
              style={{ backgroundColor: 'var(--absent-bg)', color: 'var(--absent)' }}
            >
              <X className="h-3.5 w-3.5" />
            </span>
            <span>غائب</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="flex h-5 w-5 items-center justify-center rounded-md"
              style={{ backgroundColor: 'var(--excused-bg)', color: 'var(--excused)' }}
            >
              <Clock className="h-3.5 w-3.5" />
            </span>
            <span>بعذر</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="flex h-5 w-5 items-center justify-center rounded-md border text-[10px]"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              —
            </span>
            <span>فارغ (اضغط للتغيير)</span>
          </span>
        </div>
      </div>

      {/* Interactive Monthly Attendance Matrix */}
      <div
        className="overflow-hidden rounded-2xl border shadow-sm"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="fajr-scroll overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr
                style={{
                  backgroundColor: 'var(--card-elevated)',
                  borderBottom: '1px solid var(--border)',
                }}
              >
                {/* Sticky Right Student Column */}
                <th
                  scope="col"
                  className="sticky right-0 z-20 min-w-[168px] max-w-[200px] border-l px-3.5 py-3 text-right text-xs font-extrabold sm:min-w-[200px]"
                  style={{
                    backgroundColor: 'var(--card-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  اسم الطالب
                </th>

                {/* Day Columns */}
                {days.map((d) => (
                  <th
                    key={d.dateKey}
                    ref={d.isToday ? todayColRef : undefined}
                    scope="col"
                    className="min-w-[46px] px-1 py-2 text-center align-bottom"
                    style={
                      d.isToday
                        ? {
                            backgroundColor: 'var(--gold-container)',
                            borderTop: '3px solid var(--gold-bright)',
                            color: 'var(--on-gold-container)',
                          }
                        : {
                            color: d.isFriday ? 'var(--secondary)' : 'var(--text-muted)',
                          }
                    }
                  >
                    {d.isToday && (
                      <div
                        className="font-display text-[10px] font-extrabold leading-none"
                        style={{ color: 'var(--gold)' }}
                      >
                        اليوم
                      </div>
                    )}
                    <div
                      className="font-display tabular-nums mt-0.5 text-sm font-extrabold leading-tight"
                      style={{ color: d.isToday ? 'var(--on-gold-container)' : 'var(--text)' }}
                    >
                      {d.day}
                    </div>
                    <div className="text-[10px] font-medium leading-tight opacity-85">
                      {d.weekdayShort}
                    </div>
                  </th>
                ))}

                {/* 3 Statistical Columns */}
                <th
                  scope="col"
                  className="min-w-[58px] border-r px-2 py-3 text-center text-xs font-extrabold"
                  style={{
                    borderColor: 'var(--border)',
                    color: 'var(--present)',
                  }}
                >
                  حضور
                </th>
                <th
                  scope="col"
                  className="min-w-[58px] px-2 py-3 text-center text-xs font-extrabold"
                  style={{ color: 'var(--absent)' }}
                >
                  غياب
                </th>
                <th
                  scope="col"
                  className="min-w-[76px] px-2 py-3 text-center text-xs font-extrabold"
                  style={{ color: 'var(--text)' }}
                >
                  الالتزام
                </th>
              </tr>
            </thead>

            <tbody>
              {filteredStudents.length === 0 ? (
                <tr>
                  <td
                    colSpan={days.length + 4}
                    className="px-6 py-10 text-center text-sm"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    لا يوجد طلاب لعرضهم في جدول هذا الشهر.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((student) => {
                  const stats = calculateStudentMonthStats(
                    student,
                    attendanceIndex,
                    year,
                    monthIndex,
                    todayReferenceDate
                  );

                  const commitmentStyle =
                    stats.commitment >= 80
                      ? { backgroundColor: 'var(--present-bg)', color: 'var(--present)' }
                      : stats.commitment >= 50
                      ? { backgroundColor: 'var(--excused-bg)', color: 'var(--excused)' }
                      : { backgroundColor: 'var(--absent-bg)', color: 'var(--absent)' };

                  return (
                    <tr
                      key={student.id}
                      className="border-b transition-colors"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      {/* Sticky Student Name + Streak */}
                      <td
                        className="sticky right-0 z-10 border-l px-3.5 py-2.5 text-right"
                        style={{
                          backgroundColor: 'var(--surface)',
                          borderColor: 'var(--border)',
                        }}
                      >
                        <div
                          className="font-display truncate text-xs font-bold sm:text-sm"
                          style={{ color: 'var(--text)' }}
                          title={student.name}
                        >
                          {student.name}
                        </div>
                        {stats.currentStreak > 0 && (
                          <div
                            className="font-display tabular-nums mt-0.5 inline-flex items-center gap-1 text-[11px] font-bold"
                            style={{ color: 'var(--gold)' }}
                          >
                            <Flame className="h-3 w-3 fill-current" />
                            <span>سلسلة {stats.currentStreak} يوم</span>
                          </div>
                        )}
                      </td>

                      {/* Interactive Day Cells */}
                      {days.map((d) => {
                        const status = getStatusFromIndex(attendanceIndex, student.id, d.dateKey);
                        const nextStatus = getNextCycledStatus(status);

                        let cellBg = 'transparent';
                        let cellColor = 'var(--text-muted)';
                        let label = 'فارغ';

                        if (status === AttendanceStatus.PRESENT) {
                          cellBg = 'var(--present-bg)';
                          cellColor = 'var(--present)';
                          label = 'حاضر';
                        } else if (status === AttendanceStatus.ABSENT) {
                          cellBg = 'var(--absent-bg)';
                          cellColor = 'var(--absent)';
                          label = 'غائب';
                        } else if (status === AttendanceStatus.EXCUSED) {
                          cellBg = 'var(--excused-bg)';
                          cellColor = 'var(--excused)';
                          label = 'بعذر';
                        }

                        return (
                          <td
                            key={d.dateKey}
                            className="p-1 text-center"
                            style={
                              d.isToday
                                ? {
                                    backgroundColor:
                                      'color-mix(in srgb, var(--gold-container) 45%, transparent)',
                                  }
                                : undefined
                            }
                          >
                            <button
                              type="button"
                              onClick={() => onSetStatus(student.id, d.dateKey, nextStatus)}
                              aria-label={`${student.name} — ${d.day} ${monthLabel}: ${label}`}
                              title={`${student.name} (${d.day}/${monthIndex + 1}): ${label} — اضغط للتغيير`}
                              className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl border text-xs font-bold transition-transform active:scale-90"
                              style={{
                                backgroundColor: cellBg,
                                borderColor:
                                  status === AttendanceStatus.EMPTY
                                    ? 'var(--border-subtle)'
                                    : 'transparent',
                                color: cellColor,
                              }}
                            >
                              {status === AttendanceStatus.PRESENT && (
                                <Check className="h-4 w-4 stroke-[2.6]" />
                              )}
                              {status === AttendanceStatus.ABSENT && (
                                <X className="h-4 w-4 stroke-[2.6]" />
                              )}
                              {status === AttendanceStatus.EXCUSED && (
                                <Clock className="h-4 w-4 stroke-[2.3]" />
                              )}
                              {status === AttendanceStatus.EMPTY && (
                                <span className="opacity-35">·</span>
                              )}
                            </button>
                          </td>
                        );
                      })}

                      {/* Present Total */}
                      <td
                        className="font-display tabular-nums border-r px-2 py-2 text-center text-sm font-extrabold"
                        style={{
                          borderColor: 'var(--border)',
                          color: 'var(--present)',
                        }}
                      >
                        {stats.present}
                      </td>

                      {/* Absent Total */}
                      <td
                        className="font-display tabular-nums px-2 py-2 text-center text-sm font-extrabold"
                        style={{ color: 'var(--absent)' }}
                      >
                        {stats.absent}
                      </td>

                      {/* Commitment % Capsule */}
                      <td className="px-2 py-2 text-center">
                        <span
                          className="font-display tabular-nums inline-flex min-w-[52px] items-center justify-center rounded-full px-2.5 py-1 text-xs font-extrabold"
                          style={commitmentStyle}
                        >
                          {stats.commitment}%
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
