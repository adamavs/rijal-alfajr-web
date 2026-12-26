import React, { useMemo, useState } from 'react';
import { Award, Flame, Medal, Trash2, Trophy } from 'lucide-react';
import { Student } from '../types';
import { AutoSplitResult } from '../utils/autoSplit';
import { getArabicFirstLetter, getRankedAllTimeStats } from '../utils/stats';
import { GROUP_FILTER_ALL, GroupFilterBar } from './GroupFilterBar';

interface LeaderboardViewProps {
  students: Student[];
  autoSplit?: AutoSplitResult;
  attendanceIndex: Map<number, Map<string, 1 | 2 | 3>>;
  todayReferenceDate: Date;
  onDeleteStudent: (student: Student) => void;
}

const PODIUM_STYLES = [
  {
    rankLabel: 'المركز الأول',
    color: '#F5B935',
    bgTint: 'rgba(245, 185, 53, 0.14)',
    border: 'rgba(245, 185, 53, 0.55)',
  },
  {
    rankLabel: 'المركز الثاني',
    color: '#B8C7D9',
    bgTint: 'rgba(184, 199, 217, 0.14)',
    border: 'rgba(184, 199, 217, 0.55)',
  },
  {
    rankLabel: 'المركز الثالث',
    color: '#D98A4E',
    bgTint: 'rgba(217, 138, 78, 0.14)',
    border: 'rgba(217, 138, 78, 0.55)',
  },
] as const;

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  students,
  autoSplit,
  attendanceIndex,
  todayReferenceDate,
  onDeleteStudent,
}) => {
  const [selectedGroupId, setSelectedGroupId] = useState<string>(GROUP_FILTER_ALL);

  const isSplitActive = Boolean(autoSplit?.isActive);

  const effectiveGroupId = useMemo(() => {
    if (!isSplitActive || !autoSplit) return GROUP_FILTER_ALL;
    if (selectedGroupId === GROUP_FILTER_ALL) return GROUP_FILTER_ALL;
    return autoSplit.supervisorById.has(selectedGroupId) ? selectedGroupId : GROUP_FILTER_ALL;
  }, [isSplitActive, autoSplit, selectedGroupId]);

  const scopedStudents = useMemo(() => {
    if (!isSplitActive || !autoSplit || effectiveGroupId === GROUP_FILTER_ALL) return students;
    return students.filter((s) => autoSplit.studentToSupervisorId.get(s.id) === effectiveGroupId);
  }, [students, isSplitActive, autoSplit, effectiveGroupId]);

  const ranked = useMemo(
    () => getRankedAllTimeStats(scopedStudents, attendanceIndex, todayReferenceDate),
    [scopedStudents, attendanceIndex, todayReferenceDate]
  );

  const overallMetrics = useMemo(() => {
    if (ranked.length === 0) {
      return { avgCommitment: 0, topStreak: 0, totalPresent: 0 };
    }
    const recordedStudents = ranked.filter((r) => r.recorded > 0);
    const avgCommitment =
      recordedStudents.length > 0
        ? Math.floor(
            recordedStudents.reduce((sum, r) => sum + r.commitment, 0) /
              recordedStudents.length
          )
        : 0;
    const topStreak = ranked.reduce((max, r) => Math.max(max, r.bestStreak, r.currentStreak), 0);
    const totalPresent = ranked.reduce((sum, r) => sum + r.present, 0);
    return { avgCommitment, topStreak, totalPresent };
  }, [ranked]);

  const topThree = ranked.slice(0, 3);

  return (
    <div className="space-y-6">
      {/* All-Time Stats Banner */}
      <section className="fajr-banner-gradient relative overflow-hidden rounded-3xl p-5 text-white shadow-lg sm:p-6">
        <div className="relative z-10 space-y-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/12 text-[#F5C249]">
              <Trophy className="h-6 w-6" />
            </div>
            <div>
              <p className="font-display text-xs font-semibold text-[#FFE199]">
                الترتيب الشامل · جميع الشهور
              </p>
              <h2 className="font-display text-xl font-extrabold text-white sm:text-2xl">
                أبطال الفجر
              </h2>
            </div>
          </div>

          {/* 3 Key All-Time Metrics */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-xs">
              <div className="text-xs text-white/75">متوسط الالتزام</div>
              <div className="font-display tabular-nums mt-1 text-3xl font-extrabold text-[#34D399]">
                {overallMetrics.avgCommitment}%
              </div>
            </div>

            <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-xs">
              <div className="text-xs text-white/75">أعلى سلسلة متتالية</div>
              <div className="font-display tabular-nums mt-1 flex items-baseline gap-1.5 text-3xl font-extrabold text-[#F5C249]">
                <span>{overallMetrics.topStreak}</span>
                <span className="text-sm font-semibold text-[#FFE199]">يوم</span>
              </div>
            </div>

            <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-xs">
              <div className="text-xs text-white/75">إجمالي الحضور الشامل</div>
              <div className="font-display tabular-nums mt-1 flex items-baseline gap-1.5 text-3xl font-extrabold text-[#63BCEB]">
                <span>{overallMetrics.totalPresent}</span>
                <span className="text-sm font-semibold text-white/80">حضور</span>
              </div>
            </div>
          </div>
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

      {ranked.length === 0 ? (
        <div
          className="rounded-3xl border p-10 text-center"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <p className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
            لا توجد بيانات إحصائية بعد
          </p>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            أضف الطلاب وابدأ بتسجيل حضورهم لتظهر لوحة الشرف هنا.
          </p>
        </div>
      ) : (
        <>
          {/* Section 1: Top 3 Heroes of Fajr */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Award className="h-5 w-5" style={{ color: 'var(--gold)' }} />
              <h3 className="font-display text-lg font-extrabold" style={{ color: 'var(--text)' }}>
                أبطال الفجر الثلاثة
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {topThree.map((item, idx) => {
                const medal = PODIUM_STYLES[idx];
                return (
                  <article
                    key={item.student.id}
                    className="relative flex flex-col justify-between rounded-2xl border p-5 transition-colors"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: medal.border,
                    }}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className="font-display flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-lg font-extrabold"
                          style={{
                            backgroundColor: medal.bgTint,
                            color: medal.color,
                          }}
                        >
                          {getArabicFirstLetter(item.student.name)}
                        </div>
                        <div className="min-w-0">
                          <div
                            className="font-display flex items-center gap-1.5 text-xs font-extrabold"
                            style={{ color: medal.color }}
                          >
                            <Medal className="h-4 w-4 shrink-0" />
                            <span>{medal.rankLabel}</span>
                          </div>
                          <h4
                            className="font-display mt-0.5 truncate text-base font-extrabold"
                            style={{ color: 'var(--text)' }}
                            title={item.student.name}
                          >
                            {item.student.name}
                          </h4>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <div
                          className="font-display tabular-nums text-xl font-extrabold sm:text-2xl"
                          style={{ color: medal.color }}
                        >
                          {item.commitment}%
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteStudent(item.student);
                          }}
                          title="حذف الطالب"
                          aria-label={`حذف ${item.student.name}`}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors active:scale-95"
                          style={{
                            backgroundColor: 'var(--absent-bg)',
                            borderColor: 'transparent',
                            color: 'var(--absent)',
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div
                      className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span>
                          حضور:{' '}
                          <strong
                            className="font-display tabular-nums"
                            style={{ color: 'var(--present)' }}
                          >
                            {item.present}
                          </strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          غياب:{' '}
                          <strong
                            className="font-display tabular-nums"
                            style={{ color: 'var(--absent)' }}
                          >
                            {item.absent}
                          </strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          أطول سلسلة:{' '}
                          <strong
                            className="font-display tabular-nums"
                            style={{ color: 'var(--text)' }}
                          >
                            {item.bestStreak}
                          </strong>
                        </span>
                      </div>

                      <div
                        className="font-display tabular-nums inline-flex items-center gap-1 font-extrabold"
                        style={{ color: item.currentStreak > 0 ? 'var(--gold)' : 'var(--text-muted)' }}
                      >
                        <Flame className="h-3.5 w-3.5 fill-current" />
                        <span>{item.currentStreak} يوم متتالي</span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Section 2: Full Commitment Ranking */}
          <section className="space-y-3">
            <h3 className="font-display text-lg font-extrabold" style={{ color: 'var(--text)' }}>
              ترتيب الالتزام الكامل
            </h3>

            <div
              className="divide-y overflow-hidden rounded-2xl border"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {ranked.map((item, idx) => {
                const rank = idx + 1;
                const barColor =
                  item.commitment >= 80
                    ? 'var(--present)'
                    : item.commitment >= 50
                    ? 'var(--excused)'
                    : 'var(--absent)';

                const medalColor =
                  rank === 1
                    ? '#F5B935'
                    : rank === 2
                    ? '#B8C7D9'
                    : rank === 3
                    ? '#D98A4E'
                    : 'var(--text-muted)';

                return (
                  <div
                    key={item.student.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div
                        className="font-display tabular-nums flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold"
                        style={{
                          backgroundColor: 'var(--card-elevated)',
                          color: medalColor,
                        }}
                      >
                        {rank}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4
                            className="font-display truncate text-sm font-bold sm:text-base"
                            style={{ color: 'var(--text)' }}
                          >
                            {item.student.name}
                          </h4>

                          <div className="flex items-center gap-3 text-xs">
                            {item.currentStreak > 0 && (
                              <span
                                className="font-display tabular-nums inline-flex items-center gap-1 font-bold"
                                style={{ color: 'var(--gold)' }}
                              >
                                <Flame className="h-3.5 w-3.5 fill-current" />
                                <span>{item.currentStreak}</span>
                              </span>
                            )}
                            <span
                              className="font-display tabular-nums text-sm font-extrabold"
                              style={{ color: barColor }}
                            >
                              {item.commitment}%
                            </span>
                          </div>
                        </div>

                        {/* Colored Progress Bar */}
                        <div
                          className="mt-2 h-2 w-full overflow-hidden rounded-full"
                          style={{ backgroundColor: 'var(--card-elevated)' }}
                        >
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${item.commitment}%`,
                              backgroundColor: barColor,
                            }}
                          />
                        </div>

                        {/* Unboxed Metadata Details */}
                        <div
                          className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs tabular-nums"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <span>
                            حضور:{' '}
                            <strong style={{ color: 'var(--present)' }}>{item.present}</strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            غياب:{' '}
                            <strong style={{ color: 'var(--absent)' }}>{item.absent}</strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            بعذر:{' '}
                            <strong style={{ color: 'var(--excused)' }}>{item.excused}</strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>أطول سلسلة: {item.bestStreak} يوم</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteStudent(item.student);
                        }}
                        title="حذف الطالب"
                        aria-label={`حذف ${item.student.name}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors active:scale-95"
                        style={{
                          backgroundColor: 'var(--absent-bg)',
                          borderColor: 'transparent',
                          color: 'var(--absent)',
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
