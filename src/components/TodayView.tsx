import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  Check,
  CheckCheck,
  Clock,
  Copy,
  Flame,
  Phone,
  Search,
  Share2,
  Sun,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AttendanceStatus,
  AttendanceStatusValue,
  Student,
  StudentMonthStats,
} from '../types';
import { AutoSplitResult } from '../utils/autoSplit';
import {
  calculateStudentAllTimeStats,
  compareTodayAttendanceOrder,
  getArabicFirstLetter,
  getMorningAdhkarFromIndex,
  getStatusFromIndex,
} from '../utils/stats';
import { GROUP_FILTER_ALL, GroupFilterBar } from './GroupFilterBar';

type AttendanceGroup = 'unmarked' | 'marked';

const GROUP_MOVE_DELAY_MS = 180;

interface TodayViewProps {
  students: Student[];
  autoSplit: AutoSplitResult;
  selectedGroupId: string;
  onSelectGroup: (groupId: string) => void;
  attendanceIndex: Map<number, Map<string, 1 | 2 | 3>>;
  morningAdhkarIndex: Map<number, Set<string>>;
  enableMorningAdhkar: boolean;
  todayKey: string;
  todayDateLabel: string;
  todayReferenceDate: Date;
  onSetStatus: (studentId: number, dateKey: string, status: AttendanceStatusValue) => void;
  onToggleMorningAdhkar: (studentId: number, dateKey: string, enabled: boolean) => void;
  onMarkAllPresent: (targetStudentIds: number[], scopeKey: string) => void;
  onCopyWhatsApp: () => void;
  onShareReport: () => void;
  onAddStudent: () => void;
}

export const TodayView: React.FC<TodayViewProps> = ({
  students,
  autoSplit,
  selectedGroupId,
  onSelectGroup,
  attendanceIndex,
  morningAdhkarIndex,
  enableMorningAdhkar,
  todayKey,
  todayDateLabel,
  todayReferenceDate,
  onSetStatus,
  onToggleMorningAdhkar,
  onMarkAllPresent,
  onCopyWhatsApp,
  onShareReport,
  onAddStudent,
}) => {
  const [query, setQuery] = useState('');
  const [holdingGroups, setHoldingGroups] = useState<Record<number, AttendanceGroup>>({});
  const moveTimersRef = useRef<Map<number, number>>(new Map());

  const clearAllMoveTimers = useCallback(() => {
    moveTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    moveTimersRef.current.clear();
  }, []);

  useEffect(() => {
    clearAllMoveTimers();
    setHoldingGroups({});
  }, [todayKey, clearAllMoveTimers]);

  useEffect(() => {
    return () => {
      clearAllMoveTimers();
    };
  }, [clearAllMoveTimers]);

  const isSplitActive = autoSplit.isActive;

  const effectiveGroupId = useMemo(() => {
    if (!isSplitActive) return GROUP_FILTER_ALL;
    if (selectedGroupId === GROUP_FILTER_ALL) return GROUP_FILTER_ALL;
    return autoSplit.supervisorById.has(selectedGroupId) ? selectedGroupId : GROUP_FILTER_ALL;
  }, [isSplitActive, selectedGroupId, autoSplit.supervisorById]);

  const activeGroupLabel = useMemo(() => {
    if (!isSplitActive || effectiveGroupId === GROUP_FILTER_ALL) return null;
    return autoSplit.supervisorById.get(effectiveGroupId)?.displayLabel ?? null;
  }, [isSplitActive, effectiveGroupId, autoSplit.supervisorById]);

  const groupFilteredStudents = useMemo(() => {
    if (!isSplitActive || effectiveGroupId === GROUP_FILTER_ALL) return students;
    return students.filter(
      (s) => autoSplit.studentToSupervisorId.get(s.id) === effectiveGroupId
    );
  }, [students, isSplitActive, effectiveGroupId, autoSplit.studentToSupervisorId]);

  const summary = useMemo(() => {
    let present = 0;
    let absent = 0;
    let excused = 0;
    let unrecorded = 0;

    for (const s of groupFilteredStudents) {
      const st = getStatusFromIndex(attendanceIndex, s.id, todayKey);
      if (st === AttendanceStatus.PRESENT) present++;
      else if (st === AttendanceStatus.ABSENT) absent++;
      else if (st === AttendanceStatus.EXCUSED) excused++;
      else unrecorded++;
    }

    const total = groupFilteredStudents.length;
    const percent = total > 0 ? Math.floor((present * 100) / total) : 0;
    return { present, absent, excused, unrecorded, total, percent };
  }, [groupFilteredStudents, attendanceIndex, todayKey]);

  const sortedStudentStats = useMemo<StudentMonthStats[]>(() => {
    return groupFilteredStudents
      .map((s) => calculateStudentAllTimeStats(s, attendanceIndex, todayReferenceDate))
      .sort(compareTodayAttendanceOrder);
  }, [groupFilteredStudents, attendanceIndex, todayReferenceDate]);

  const filteredStudents = useMemo<StudentMonthStats[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sortedStudentStats;
    return sortedStudentStats.filter(
      ({ student: s }) =>
        s.name.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        s.note.toLowerCase().includes(q)
    );
  }, [sortedStudentStats, query]);

  const { unmarkedStudents, markedStudents } = useMemo(() => {
    const unmarked: StudentMonthStats[] = [];
    const marked: StudentMonthStats[] = [];

    for (const item of filteredStudents) {
      const heldGroup = holdingGroups[item.student.id];
      if (heldGroup === 'unmarked') {
        unmarked.push(item);
      } else if (heldGroup === 'marked') {
        marked.push(item);
      } else {
        const st = getStatusFromIndex(attendanceIndex, item.student.id, todayKey);
        if (st === AttendanceStatus.EMPTY) {
          unmarked.push(item);
        } else {
          marked.push(item);
        }
      }
    }

    return { unmarkedStudents: unmarked, markedStudents: marked };
  }, [filteredStudents, holdingGroups, attendanceIndex, todayKey]);

  const handleStatusToggle = useCallback(
    (studentId: number, currentStatus: AttendanceStatusValue, target: 1 | 2 | 3) => {
      const next: AttendanceStatusValue =
        currentStatus === target ? AttendanceStatus.EMPTY : target;

      const currentDisplayedGroup: AttendanceGroup =
        holdingGroups[studentId] ??
        (currentStatus === AttendanceStatus.EMPTY ? 'unmarked' : 'marked');
      const targetGroup: AttendanceGroup =
        next === AttendanceStatus.EMPTY ? 'unmarked' : 'marked';

      const existingTimer = moveTimersRef.current.get(studentId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        moveTimersRef.current.delete(studentId);
      }

      if (currentDisplayedGroup !== targetGroup) {
        setHoldingGroups((prev) =>
          prev[studentId] === currentDisplayedGroup
            ? prev
            : { ...prev, [studentId]: currentDisplayedGroup }
        );

        const timerId = window.setTimeout(() => {
          moveTimersRef.current.delete(studentId);
          setHoldingGroups((prev) => {
            if (!(studentId in prev)) return prev;
            const updated = { ...prev };
            delete updated[studentId];
            return updated;
          });
        }, GROUP_MOVE_DELAY_MS);

        moveTimersRef.current.set(studentId, timerId);
      } else if (studentId in holdingGroups) {
        setHoldingGroups((prev) => {
          if (!(studentId in prev)) return prev;
          const updated = { ...prev };
          delete updated[studentId];
          return updated;
        });
      }

      onSetStatus(studentId, todayKey, next);
    },
    [holdingGroups, onSetStatus, todayKey]
  );

  const handleMarkAllPresent = useCallback(() => {
    clearAllMoveTimers();
    setHoldingGroups({});
    const targetIds = groupFilteredStudents.map((s) => s.id);
    if (targetIds.length === 0) return;
    onMarkAllPresent(targetIds, effectiveGroupId);
  }, [clearAllMoveTimers, groupFilteredStudents, effectiveGroupId, onMarkAllPresent]);

  const showAllMarkedBanner =
    summary.total > 0 && summary.unrecorded === 0 && unmarkedStudents.length === 0;

  const renderStudentCard = (stats: StudentMonthStats) => {
    const { student } = stats;
    const status = getStatusFromIndex(attendanceIndex, student.id, todayKey);
    const hasMorningAdhkar =
      enableMorningAdhkar &&
      getMorningAdhkarFromIndex(morningAdhkarIndex, student.id, todayKey);
    const streak = stats.currentStreak;
    const initial = getArabicFirstLetter(student.name);

    const avatarBg =
      status === AttendanceStatus.PRESENT
        ? 'var(--present-bg)'
        : status === AttendanceStatus.ABSENT
        ? 'var(--absent-bg)'
        : status === AttendanceStatus.EXCUSED
        ? 'var(--excused-bg)'
        : 'var(--card-elevated)';

    const avatarColor =
      status === AttendanceStatus.PRESENT
        ? 'var(--present)'
        : status === AttendanceStatus.ABSENT
        ? 'var(--absent)'
        : status === AttendanceStatus.EXCUSED
        ? 'var(--excused)'
        : 'var(--secondary)';

    return (
      <motion.article
        key={student.id}
        layout="position"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98 }}
        transition={{
          layout: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
          opacity: { duration: 0.16 },
          y: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
          scale: { duration: 0.16 },
        }}
        className="flex flex-col justify-between gap-4 rounded-2xl border p-4 transition-colors"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor:
            status === AttendanceStatus.PRESENT
              ? 'var(--present)'
              : status === AttendanceStatus.ABSENT
              ? 'var(--absent)'
              : status === AttendanceStatus.EXCUSED
              ? 'var(--excused)'
              : 'var(--border-subtle)',
        }}
      >
        {/* Top Student Info Row */}
        <div className="flex items-start gap-3">
          <div
            className="font-display flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-lg font-extrabold transition-colors"
            style={{ backgroundColor: avatarBg, color: avatarColor }}
          >
            {initial}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <h3
                className="font-display truncate text-base font-bold"
                style={{ color: 'var(--text)' }}
              >
                {student.name}
              </h3>

              <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                <span
                  className="font-display tabular-nums inline-flex items-center rounded-lg px-2 py-0.5 text-[11px] font-bold"
                  style={{
                    backgroundColor:
                      stats.present > 0 ? 'var(--present-bg)' : 'var(--card-elevated)',
                    color: stats.present > 0 ? 'var(--present)' : 'var(--text-muted)',
                  }}
                  title={`إجمالي الحضور الشامل: ${stats.present} يوم`}
                >
                  {stats.present} حضور
                </span>

                {streak > 0 && (
                  <span
                    className="font-display tabular-nums flex items-center gap-0.5 text-xs font-extrabold"
                    style={{ color: 'var(--gold)' }}
                    title={`سلسلة حضور متتالية: ${streak} يوم`}
                  >
                    <Flame className="h-3.5 w-3.5 fill-current" />
                    <span>{streak} يوم</span>
                  </span>
                )}
              </div>
            </div>

            {(student.phone ||
              student.note ||
              (isSplitActive && effectiveGroupId === GROUP_FILTER_ALL)) && (
              <div
                className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
                style={{ color: 'var(--text-muted)' }}
              >
                {isSplitActive && effectiveGroupId === GROUP_FILTER_ALL && (() => {
                  const supId = autoSplit.studentToSupervisorId.get(student.id);
                  const supInfo = supId ? autoSplit.supervisorById.get(supId) : undefined;
                  if (!supInfo) return null;
                  return (
                    <span
                      className="font-display inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                      style={{
                        backgroundColor: 'var(--gold-container)',
                        color: 'var(--on-gold-container)',
                      }}
                    >
                      {supInfo.name}
                    </span>
                  );
                })()}
                {student.phone && (
                  <span className="inline-flex items-center gap-1 tabular-nums" dir="ltr">
                    <Phone className="h-3 w-3 shrink-0" />
                    {student.phone}
                  </span>
                )}
                {student.phone && student.note && <span aria-hidden="true">·</span>}
                {student.note && <span className="truncate">{student.note}</span>}
              </div>
            )}
          </div>
        </div>

        {/* Morning Adhkar Toggle Chip + 3 Attendance Buttons */}
        <div className="space-y-2.5">
          {enableMorningAdhkar && (
            <button
              type="button"
              onClick={() => onToggleMorningAdhkar(student.id, todayKey, !hasMorningAdhkar)}
              aria-pressed={hasMorningAdhkar}
              className="font-display flex min-h-[38px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all active:scale-[0.98]"
              style={
                hasMorningAdhkar
                  ? {
                      backgroundColor: 'var(--gold-container)',
                      borderColor: 'var(--gold)',
                      color: 'var(--on-gold-container)',
                    }
                  : {
                      backgroundColor: 'var(--card-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }
              }
            >
              <span className="inline-flex items-center gap-1.5">
                <Sun
                  className="h-4 w-4 shrink-0"
                  style={{
                    color: hasMorningAdhkar ? 'var(--gold)' : 'var(--text-muted)',
                  }}
                />
                <span>أذكار الصباح</span>
              </span>

              <span
                className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-extrabold"
                style={
                  hasMorningAdhkar
                    ? {
                        backgroundColor: '#F5C249',
                        color: '#0B182E',
                      }
                    : {
                        backgroundColor: 'var(--surface)',
                        color: 'var(--text-muted)',
                      }
                }
              >
                {hasMorningAdhkar ? (
                  <>
                    <Check className="h-3 w-3 shrink-0" />
                    <span>تمت القراءة</span>
                  </>
                ) : (
                  <span>لم تُقرأ</span>
                )}
              </span>
            </button>
          )}

          {/* 3 Large Clear Status Buttons */}
          <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => handleStatusToggle(student.id, status, AttendanceStatus.PRESENT)}
            aria-pressed={status === AttendanceStatus.PRESENT}
            className="font-display flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border text-sm font-bold transition-all active:scale-[0.97]"
            style={
              status === AttendanceStatus.PRESENT
                ? {
                    backgroundColor: 'var(--present)',
                    borderColor: 'var(--present)',
                    color: '#FFFFFF',
                  }
                : {
                    backgroundColor: 'var(--present-bg)',
                    borderColor: 'transparent',
                    color: 'var(--present)',
                  }
            }
          >
            <Check className="h-4 w-4 shrink-0" />
            <span>حاضر</span>
          </button>

          <button
            type="button"
            onClick={() => handleStatusToggle(student.id, status, AttendanceStatus.ABSENT)}
            aria-pressed={status === AttendanceStatus.ABSENT}
            className="font-display flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border text-sm font-bold transition-all active:scale-[0.97]"
            style={
              status === AttendanceStatus.ABSENT
                ? {
                    backgroundColor: 'var(--absent)',
                    borderColor: 'var(--absent)',
                    color: '#FFFFFF',
                  }
                : {
                    backgroundColor: 'var(--absent-bg)',
                    borderColor: 'transparent',
                    color: 'var(--absent)',
                  }
            }
          >
            <X className="h-4 w-4 shrink-0" />
            <span>غائب</span>
          </button>

          <button
            type="button"
            onClick={() => handleStatusToggle(student.id, status, AttendanceStatus.EXCUSED)}
            aria-pressed={status === AttendanceStatus.EXCUSED}
            className="font-display flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border text-sm font-bold transition-all active:scale-[0.97]"
            style={
              status === AttendanceStatus.EXCUSED
                ? {
                    backgroundColor: 'var(--excused)',
                    borderColor: 'var(--excused)',
                    color: '#FFFFFF',
                  }
                : {
                    backgroundColor: 'var(--excused-bg)',
                    borderColor: 'transparent',
                    color: 'var(--excused)',
                  }
            }
          >
            <Clock className="h-4 w-4 shrink-0" />
            <span>بعذر</span>
          </button>
          </div>
        </div>
      </motion.article>
    );
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-5">
        {/* Top Supervisor Quick-Switch Bar (only when auto-split is enabled) */}
        {isSplitActive && (
          <GroupFilterBar
            groups={autoSplit.supervisors}
            selectedGroupId={effectiveGroupId}
            onSelectGroup={(gid) => {
              clearAllMoveTimers();
              setHoldingGroups({});
              onSelectGroup(gid);
            }}
            counts={autoSplit.counts}
            rangeLabelsById={autoSplit.rangeLabelsById}
            showUnassigned={false}
            label="قائمة المشرف:"
          />
        )}

        {/* Dawn Horizon Hero Banner */}
        <section className="fajr-banner-gradient relative overflow-hidden rounded-3xl p-5 text-white shadow-lg sm:p-6">
          {/* Subtle decorative dawn arc & mosque silhouette */}
          <svg
            className="pointer-events-none absolute -bottom-2 -left-6 h-36 w-52 opacity-[0.12]"
            viewBox="0 0 240 160"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="170" cy="40" r="24" fill="#FFE199" />
            <circle cx="182" cy="34" r="21" fill="#14355E" />
            <path
              d="M20 160V116C20 82 54 60 88 48C122 60 156 82 156 116V160H20Z"
              fill="#FFE199"
            />
            <rect x="174" y="72" width="16" height="88" fill="#FFE199" />
            <path d="M174 72L182 52L190 72H174Z" fill="#FFE199" />
          </svg>

          <div className="relative z-10 space-y-5">
            {/* Header Row */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-display text-xs font-semibold text-[#FFE199]">
                  {activeGroupLabel
                    ? `تحضير صلاة الفجر اليوم · ${activeGroupLabel}`
                    : 'تحضير صلاة الفجر اليوم'}
                </p>
                <h2 className="font-display mt-0.5 text-xl font-extrabold text-white sm:text-2xl">
                  {todayDateLabel}
                </h2>
              </div>

              <div className="text-left">
                <div className="font-display tabular-nums text-3xl font-extrabold leading-none text-[#F5C249] sm:text-4xl">
                  {summary.percent}%
                </div>
                <p className="mt-1 text-xs text-white/80">
                  نسبة حضور اليوم ({summary.present} من {summary.total})
                </p>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${summary.percent}%`,
                  background: 'linear-gradient(90deg, #F5C249 0%, #34D399 100%)',
                }}
              />
            </div>

            {/* 4 Mini Stat Counters */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-2xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                <div className="text-xs text-white/75">حاضر</div>
                <div className="font-display tabular-nums mt-0.5 text-2xl font-extrabold text-[#34D399]">
                  {summary.present}
                </div>
              </div>
              <div className="rounded-2xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                <div className="text-xs text-white/75">غائب</div>
                <div className="font-display tabular-nums mt-0.5 text-2xl font-extrabold text-[#FCA5A5]">
                  {summary.absent}
                </div>
              </div>
              <div className="rounded-2xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                <div className="text-xs text-white/75">بعذر</div>
                <div className="font-display tabular-nums mt-0.5 text-2xl font-extrabold text-[#FCD34D]">
                  {summary.excused}
                </div>
              </div>
              <div className="rounded-2xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                <div className="text-xs text-white/75">لم يُسجّل</div>
                <div className="font-display tabular-nums mt-0.5 text-2xl font-extrabold text-white">
                  {summary.unrecorded}
                </div>
              </div>
            </div>

            {/* Banner Quick Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onCopyWhatsApp}
                className="font-display flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#F5C249] px-4 py-2.5 text-sm font-extrabold text-[#0B182E] shadow-md transition-transform hover:brightness-105 active:scale-[0.98] sm:flex-none whitespace-nowrap"
              >
                <Copy className="h-4 w-4 shrink-0" />
                <span>نسخ تقرير اليوم للواتساب</span>
              </button>

              <button
                type="button"
                onClick={onShareReport}
                className="font-display flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/12 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-white/20 active:scale-[0.98] whitespace-nowrap"
              >
                <Share2 className="h-4 w-4 shrink-0" />
                <span>مشاركة التقرير</span>
              </button>

              <button
                type="button"
                onClick={handleMarkAllPresent}
                disabled={groupFilteredStudents.length === 0}
                className="font-display flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#34D399]/40 bg-[#0E3829]/70 px-4 py-2.5 text-sm font-bold text-[#6EE7B7] transition-colors hover:bg-[#0E3829] disabled:opacity-45 active:scale-[0.98] whitespace-nowrap"
              >
                <CheckCheck className="h-4 w-4 shrink-0" />
                <span>{activeGroupLabel ? 'تحضير المجموعة' : 'تحضير الكل'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* Search Bar + Add Student Action */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="بحث بالاسم أو رقم الجوال أو الملاحظة..."
              className="h-12 w-full rounded-2xl border pr-10 pl-4 text-sm outline-none transition-colors focus:ring-2"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text)',
              }}
            />
          </div>

          <button
            type="button"
            onClick={onAddStudent}
            className="font-display flex h-12 shrink-0 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-bold transition-transform active:scale-[0.98] whitespace-nowrap"
            style={{
              backgroundColor: 'var(--primary)',
              color: 'var(--bg)',
            }}
          >
            <UserPlus className="h-4 w-4 shrink-0" />
            <span>إضافة طالب</span>
          </button>
        </div>

        {/* Student Quick Attendance Cards */}
        {students.length === 0 ? (
          <div
            className="rounded-3xl border p-10 text-center"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <p className="font-display text-lg font-bold" style={{ color: 'var(--text)' }}>
              لا يوجد طلاب مسجلون بعد
            </p>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
              ابدأ بإضافة أول طالب لتسجيل حضوره في صلاة الفجر يومياً.
            </p>
            <button
              type="button"
              onClick={onAddStudent}
              className="font-display mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--bg)' }}
            >
              <UserPlus className="h-4 w-4" />
              <span>إضافة طالب جديد</span>
            </button>
          </div>
        ) : filteredStudents.length === 0 ? (
          <div
            className="rounded-3xl border p-8 text-center"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <p className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
              لا توجد نتائج مطابقة للبحث
            </p>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
              جرّب البحث باسم آخر أو امسح عبارة البحث.
            </p>
          </div>
        ) : (
          <div className="space-y-4" style={{ overflowAnchor: 'none' }}>
            {/* Encouraging All-Done Banner */}
            <AnimatePresence initial={false}>
              {showAllMarkedBanner && (
                <motion.div
                  key="all-marked-banner"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  role="status"
                  className="font-display flex items-center justify-center rounded-2xl border px-4 py-3 text-center text-sm font-bold sm:text-base"
                  style={{
                    backgroundColor: 'var(--present-bg)',
                    borderColor: 'var(--present)',
                    color: 'var(--present)',
                  }}
                >
                  <span>
                    {activeGroupLabel
                      ? `✓ تم تحضير جميع طلاب (${activeGroupLabel}) لهذا اليوم`
                      : '✓ تم تحضير جميع طلاب المسجد لهذا اليوم'}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Top Group: Unmarked Students */}
            {unmarkedStudents.length > 0 && (
              <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
                <AnimatePresence initial={false} mode="popLayout">
                  {unmarkedStudents.map((student) => renderStudentCard(student))}
                </AnimatePresence>
              </div>
            )}

            {/* Divider & Bottom Group: Marked Students */}
            {markedStudents.length > 0 && (
              <div className="space-y-3.5">
                <div
                  className="flex items-center gap-3 pt-1"
                  role="separator"
                  aria-label={`تم تحضيرهم (${markedStudents.length})`}
                >
                  <div
                    className="h-px flex-1"
                    style={{ backgroundColor: 'var(--border-subtle)' }}
                  />
                  <span
                    className="font-display tabular-nums inline-flex items-center gap-1.5 text-xs font-bold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <CheckCheck
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: 'var(--primary)' }}
                    />
                    <span>تم تحضيرهم ({markedStudents.length})</span>
                  </span>
                  <div
                    className="h-px flex-1"
                    style={{ backgroundColor: 'var(--border-subtle)' }}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
                  <AnimatePresence initial={false} mode="popLayout">
                    {markedStudents.map((student) => renderStudentCard(student))}
                  </AnimatePresence>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </MotionConfig>
  );
};

