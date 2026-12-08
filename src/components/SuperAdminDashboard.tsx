import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Mail,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import { AttendanceStatus, MosqueAggregate, MosqueDoc } from '../types';
import { formatArabicMonthYear, getMonthPrefix } from '../utils/dates';
import { buildAttendanceIndex, getStatusFromIndex } from '../utils/stats';

interface SuperAdminDashboardProps {
  aggregates: MosqueAggregate[];
  year: number;
  monthIndex: number;
  todayKey: string;
  todayDateLabel: string;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onSelectMosque: (mosque: MosqueDoc) => void;
  onOpenAddMosque: () => void;
  onExportAllExcel: () => void;
  isExportingExcel: boolean;
}

function formatSyncTimestamp(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return 'لم تتم المزامنة بعد';
  try {
    const dt = new Date(ms);
    const now = new Date();
    const isSameDay =
      dt.getFullYear() === now.getFullYear() &&
      dt.getMonth() === now.getMonth() &&
      dt.getDate() === now.getDate();

    const hours = dt.getHours();
    const minutes = String(dt.getMinutes()).padStart(2, '0');
    const period = hours >= 12 ? 'م' : 'ص';
    const hour12 = hours % 12 === 0 ? 12 : hours % 12;

    if (isSameDay) {
      return `اليوم ${hour12}:${minutes} ${period}`;
    }
    const day = dt.getDate();
    const month = dt.getMonth() + 1;
    const year = dt.getFullYear();
    return `${day}/${month}/${year} · ${hour12}:${minutes} ${period}`;
  } catch {
    return '—';
  }
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  aggregates,
  year,
  monthIndex,
  todayKey,
  todayDateLabel,
  onPrevMonth,
  onNextMonth,
  onSelectMosque,
  onOpenAddMosque,
  onExportAllExcel,
  isExportingExcel,
}) => {
  const [query, setQuery] = useState('');
  const monthLabel = useMemo(() => formatArabicMonthYear(year, monthIndex), [year, monthIndex]);
  const monthPrefix = useMemo(() => getMonthPrefix(year, monthIndex), [year, monthIndex]);

  const mosqueMetrics = useMemo(() => {
    return aggregates.map((agg) => {
      const index = buildAttendanceIndex(agg.attendance);
      const totalStudents = agg.students.length;

      let presentToday = 0;
      for (const s of agg.students) {
        if (getStatusFromIndex(index, s.id, todayKey) === AttendanceStatus.PRESENT) {
          presentToday++;
        }
      }

      let monthPresent = 0;
      let monthAbsent = 0;
      let monthExcused = 0;

      for (const rec of agg.attendance) {
        if (!rec.dateKey.startsWith(monthPrefix)) continue;
        if (rec.status === AttendanceStatus.PRESENT) monthPresent++;
        else if (rec.status === AttendanceStatus.ABSENT) monthAbsent++;
        else if (rec.status === AttendanceStatus.EXCUSED) monthExcused++;
      }

      const monthRecorded = monthPresent + monthAbsent + monthExcused;
      const commitment =
        monthRecorded > 0 ? Math.floor((monthPresent * 100) / monthRecorded) : 0;
      const todayPercent =
        totalStudents > 0 ? Math.floor((presentToday * 100) / totalStudents) : 0;

      return {
        mosque: agg.mosque,
        totalStudents,
        presentToday,
        todayPercent,
        monthPresent,
        monthAbsent,
        monthExcused,
        monthRecorded,
        commitment,
      };
    });
  }, [aggregates, todayKey, monthPrefix]);

  const totals = useMemo(() => {
    let totalStudents = 0;
    let totalPresentToday = 0;
    let totalMonthPresent = 0;
    let totalMonthRecorded = 0;

    for (const m of mosqueMetrics) {
      totalStudents += m.totalStudents;
      totalPresentToday += m.presentToday;
      totalMonthPresent += m.monthPresent;
      totalMonthRecorded += m.monthRecorded;
    }

    const overallCommitment =
      totalMonthRecorded > 0 ? Math.floor((totalMonthPresent * 100) / totalMonthRecorded) : 0;

    return {
      totalMosques: mosqueMetrics.length,
      totalStudents,
      totalPresentToday,
      overallCommitment,
    };
  }, [mosqueMetrics]);

  const filteredMosques = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return mosqueMetrics;
    return mosqueMetrics.filter(
      (m) =>
        m.mosque.name.toLowerCase().includes(q) ||
        m.mosque.supervisorEmail.toLowerCase().includes(q)
    );
  }, [mosqueMetrics, query]);

  return (
    <div className="space-y-6">
      {/* Super Admin Hero Banner */}
      <section className="fajr-banner-gradient relative overflow-hidden rounded-3xl p-5 text-white shadow-lg sm:p-6">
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
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-display text-xs font-semibold text-[#FFE199]">
                لوحة المشرف العام
              </p>
              <h2 className="font-display mt-0.5 text-xl font-extrabold text-white sm:text-2xl">
                إدارة ومتابعة جميع المساجد
              </h2>
              <p className="mt-1 text-xs text-white/80">
                {todayDateLabel} · إحصائيات شهر {monthLabel}
              </p>
            </div>

            {/* Month Switcher */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onPrevMonth}
                aria-label="الشهر السابق"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/20"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <span className="font-display min-w-[100px] text-center text-xs font-bold text-white">
                {monthLabel}
              </span>
              <button
                type="button"
                onClick={onNextMonth}
                aria-label="الشهر التالي"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/20"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 4 Global Summary Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-xs">
              <div className="text-xs text-white/75">إجمالي المساجد</div>
              <div className="font-display tabular-nums mt-1 text-2xl font-extrabold text-[#F5C249] sm:text-3xl">
                {totals.totalMosques}
              </div>
            </div>

            <div className="rounded-2xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-xs">
              <div className="text-xs text-white/75">إجمالي الطلاب</div>
              <div className="font-display tabular-nums mt-1 text-2xl font-extrabold text-[#63BCEB] sm:text-3xl">
                {totals.totalStudents}
              </div>
            </div>

            <div className="rounded-2xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-xs">
              <div className="text-xs text-white/75">إجمالي حضور اليوم</div>
              <div className="font-display tabular-nums mt-1 text-2xl font-extrabold text-[#34D399] sm:text-3xl">
                {totals.totalPresentToday}
              </div>
            </div>

            <div className="rounded-2xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-xs">
              <div className="text-xs text-white/75">نسبة الالتزام العامة</div>
              <div className="font-display tabular-nums mt-1 text-2xl font-extrabold text-white sm:text-3xl">
                {totals.overallCommitment}%
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onOpenAddMosque}
              className="font-display flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#F5C249] px-5 py-2.5 text-sm font-extrabold text-[#0B182E] shadow-md transition-transform hover:brightness-105 active:scale-[0.98] whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>إضافة مسجد جديد</span>
            </button>

            <button
              type="button"
              onClick={onExportAllExcel}
              disabled={isExportingExcel || totals.totalMosques === 0}
              className="font-display flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#34D399]/40 bg-[#0E3829]/75 px-5 py-2.5 text-sm font-bold text-[#6EE7B7] transition-colors hover:bg-[#0E3829] disabled:opacity-50 active:scale-[0.98] whitespace-nowrap"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0" />
              <span>
                {isExportingExcel
                  ? 'جاري تجهيز التقرير...'
                  : `تصدير تقرير إكسل مجمّع (${monthLabel})`}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Search Bar */}
      {aggregates.length > 0 && (
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="بحث عن مسجد"
            className="h-12 w-full rounded-2xl border pr-10 pl-4 text-sm outline-none"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text)',
            }}
          />
        </div>
      )}

      {/* Mosques Cards Grid */}
      {aggregates.length === 0 ? (
        <div
          className="rounded-3xl border p-10 text-center"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <Building2
            className="mx-auto h-10 w-10"
            style={{ color: 'var(--gold)' }}
          />
          <p
            className="font-display mt-3 text-lg font-bold"
            style={{ color: 'var(--text)' }}
          >
            لا توجد مساجد مضافة بعد
          </p>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            ابدأ بإضافة أول مسجد وإنشاء حساب مشرف له لمتابعة حضور الطلاب.
          </p>
          <button
            type="button"
            onClick={onOpenAddMosque}
            className="font-display mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F5C249] px-5 py-2.5 text-sm font-extrabold text-[#0B182E]"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة مسجد جديد</span>
          </button>
        </div>
      ) : filteredMosques.length === 0 ? (
        <div
          className="rounded-3xl border p-8 text-center"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <p className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
            لا توجد مساجد مطابقة للبحث
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredMosques.map((item) => {
            const commitmentStyle =
              item.commitment >= 80
                ? { backgroundColor: 'var(--present-bg)', color: 'var(--present)' }
                : item.commitment >= 50
                ? { backgroundColor: 'var(--excused-bg)', color: 'var(--excused)' }
                : { backgroundColor: 'var(--absent-bg)', color: 'var(--absent)' };

            return (
              <article
                key={item.mosque.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border p-5 transition-colors"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="space-y-3">
                  {/* Card Top Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                        style={{
                          backgroundColor: 'var(--gold-container)',
                          color: 'var(--gold)',
                        }}
                      >
                        <Building2 className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h3
                          className="font-display truncate text-base font-extrabold"
                          style={{ color: 'var(--text)' }}
                          title={item.mosque.name}
                        >
                          {item.mosque.name}
                        </h3>
                        <div
                          className="mt-0.5 flex items-center gap-1.5 truncate text-xs"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Mail className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate" dir="ltr">
                            {item.mosque.supervisorEmail}
                          </span>
                        </div>
                      </div>
                    </div>

                    <span
                      className="font-display tabular-nums shrink-0 rounded-full px-2.5 py-1 text-xs font-extrabold"
                      style={commitmentStyle}
                    >
                      {item.commitment}%
                    </span>
                  </div>

                  {/* Stats Grid */}
                  <div
                    className="grid grid-cols-3 gap-2 rounded-xl p-3 text-center"
                    style={{ backgroundColor: 'var(--card-elevated)' }}
                  >
                    <div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        الطلاب
                      </div>
                      <div
                        className="font-display tabular-nums mt-0.5 flex items-center justify-center gap-1 text-sm font-extrabold"
                        style={{ color: 'var(--text)' }}
                      >
                        <Users className="h-3.5 w-3.5" style={{ color: 'var(--secondary)' }} />
                        <span>{item.totalStudents}</span>
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        حضور اليوم
                      </div>
                      <div
                        className="font-display tabular-nums mt-0.5 text-sm font-extrabold"
                        style={{ color: 'var(--present)' }}
                      >
                        {item.presentToday} / {item.totalStudents}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        الالتزام
                      </div>
                      <div
                        className="font-display tabular-nums mt-0.5 text-sm font-extrabold"
                        style={{ color: commitmentStyle.color }}
                      >
                        {item.commitment}%
                      </div>
                    </div>
                  </div>

                  {/* Last Sync Timestamp */}
                  <div
                    className="flex items-center gap-1.5 text-xs"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    <span>آخر مزامنة:</span>
                    <span className="font-display tabular-nums font-semibold">
                      {formatSyncTimestamp(item.mosque.lastSyncAt)}
                    </span>
                  </div>
                </div>

                {/* Enter Mosque Button */}
                <button
                  type="button"
                  onClick={() => onSelectMosque(item.mosque)}
                  className="font-display flex h-11 w-full items-center justify-center gap-2 rounded-xl border text-sm font-bold transition-transform active:scale-[0.98]"
                  style={{
                    backgroundColor: 'var(--primary-container)',
                    borderColor: 'var(--border)',
                    color: 'var(--on-primary-container)',
                  }}
                >
                  <span>الدخول إلى المسجد والمتابعة</span>
                  <ArrowLeft className="h-4 w-4 shrink-0" />
                </button>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
