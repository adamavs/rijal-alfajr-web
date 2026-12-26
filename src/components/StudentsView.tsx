import React, { useMemo, useState } from 'react';
import {
  Flame,
  FolderKanban,
  Pencil,
  Phone,
  Pin,
  Search,
  StickyNote,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { Student } from '../types';
import { AutoSplitResult } from '../utils/autoSplit';
import { calculateStudentAllTimeStats, getArabicFirstLetter } from '../utils/stats';
import { GROUP_FILTER_ALL, GroupFilterBar } from './GroupFilterBar';

interface StudentsViewProps {
  students: Student[];
  autoSplit: AutoSplitResult;
  attendanceIndex: Map<number, Map<string, 1 | 2 | 3>>;
  todayReferenceDate: Date;
  onAddStudent: () => void;
  onEditStudent: (student: Student) => void;
  onDeleteStudent: (student: Student) => void;
  onManageGroups: () => void;
}

export const StudentsView: React.FC<StudentsViewProps> = ({
  students,
  autoSplit,
  attendanceIndex,
  todayReferenceDate,
  onAddStudent,
  onEditStudent,
  onDeleteStudent,
  onManageGroups,
}) => {
  const [query, setQuery] = useState('');
  const [selectedSupervisorId, setSelectedSupervisorId] = useState<string>(GROUP_FILTER_ALL);

  const isSplitActive = autoSplit.isActive;

  const effectiveSupervisorId = useMemo(() => {
    if (!isSplitActive) return GROUP_FILTER_ALL;
    if (selectedSupervisorId === GROUP_FILTER_ALL) return GROUP_FILTER_ALL;
    return autoSplit.supervisorById.has(selectedSupervisorId)
      ? selectedSupervisorId
      : GROUP_FILTER_ALL;
  }, [isSplitActive, selectedSupervisorId, autoSplit.supervisorById]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((s) => {
      if (isSplitActive && effectiveSupervisorId !== GROUP_FILTER_ALL) {
        const assignedId = autoSplit.studentToSupervisorId.get(s.id);
        if (assignedId !== effectiveSupervisorId) return false;
      }
      if (!q) return true;
      const assignedId = autoSplit.studentToSupervisorId.get(s.id);
      const supName = assignedId ? autoSplit.supervisorById.get(assignedId)?.name ?? '' : '';
      return (
        s.name.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        s.note.toLowerCase().includes(q) ||
        supName.toLowerCase().includes(q)
      );
    });
  }, [
    students,
    query,
    isSplitActive,
    effectiveSupervisorId,
    autoSplit.studentToSupervisorId,
    autoSplit.supervisorById,
  ]);

  return (
    <div className="space-y-5">
      {/* Header Toolbar: Search + Count + Add */}
      <section
        className="flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
            style={{
              backgroundColor: 'var(--primary-container)',
              color: 'var(--on-primary-container)',
            }}
          >
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-extrabold" style={{ color: 'var(--text)' }}>
              إدارة الطلاب
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              إجمالي المسجلين:{' '}
              <strong className="font-display tabular-nums" style={{ color: 'var(--text)' }}>
                {students.length}
              </strong>{' '}
              طالب · ملخص شامل لجميع الشهور
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSplitActive && (
            <button
              type="button"
              onClick={onManageGroups}
              className="font-display flex h-11 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-transform active:scale-[0.98] whitespace-nowrap sm:text-sm"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text)',
              }}
            >
              <FolderKanban className="h-4 w-4 shrink-0" style={{ color: 'var(--gold)' }} />
              <span>المشرفون</span>
            </button>
          )}

          <button
            type="button"
            onClick={onAddStudent}
            className="font-display flex h-11 flex-1 items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold transition-transform active:scale-[0.98] whitespace-nowrap sm:flex-none"
            style={{
              backgroundColor: 'var(--primary)',
              color: 'var(--bg)',
            }}
          >
            <UserPlus className="h-4 w-4 shrink-0" />
            <span>إضافة طالب</span>
          </button>
        </div>
      </section>

      {/* Automatic Continuous Split Filter Chips with Letter Ranges & Counts (only when enabled) */}
      {isSplitActive && (
        <GroupFilterBar
          groups={autoSplit.supervisors}
          selectedGroupId={effectiveSupervisorId}
          onSelectGroup={setSelectedSupervisorId}
          counts={autoSplit.counts}
          rangeLabelsById={autoSplit.rangeLabelsById}
          showUnassigned={false}
          label="التقسيم التلقائي:"
        />
      )}

      {/* Search Bar */}
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2"
          style={{ color: 'var(--text-muted)' }}
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ابحث عن طالب بالاسم أو الجوال أو الملاحظة..."
          className="h-12 w-full rounded-2xl border pr-10 pl-4 text-sm outline-none"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text)',
          }}
        />
      </div>

      {/* Students Grid */}
      {students.length === 0 ? (
        <div
          className="rounded-3xl border p-10 text-center"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <p className="font-display text-lg font-bold" style={{ color: 'var(--text)' }}>
            قائمة الطلاب فارغة
          </p>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            اضغط على زر «إضافة طالب» لإضافة طلاب حلقة الفجر.
          </p>
        </div>
      ) : filtered.length === 0 ? (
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
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {filtered.map((student) => {
            const stats = calculateStudentAllTimeStats(
              student,
              attendanceIndex,
              todayReferenceDate
            );

            const commitmentColor =
              stats.commitment >= 80
                ? 'var(--present)'
                : stats.commitment >= 50
                ? 'var(--excused)'
                : 'var(--absent)';

            const assignedSupId = isSplitActive
              ? autoSplit.studentToSupervisorId.get(student.id)
              : undefined;
            const assignedSup = assignedSupId
              ? autoSplit.supervisorById.get(assignedSupId)
              : undefined;
            const isPinned = Boolean(
              isSplitActive &&
                student.pinnedSupervisorId &&
                student.pinnedSupervisorId === assignedSupId
            );

            return (
              <article
                key={student.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border p-4"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className="font-display flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-lg font-extrabold"
                      style={{
                        backgroundColor: 'var(--card-elevated)',
                        color: 'var(--secondary)',
                      }}
                    >
                      {getArabicFirstLetter(student.name)}
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3
                          className="font-display truncate text-base font-bold"
                          style={{ color: 'var(--text)' }}
                        >
                          {student.name}
                        </h3>
                        {assignedSup && (
                          <span
                            className="font-display inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-extrabold"
                            style={{
                              backgroundColor: 'var(--gold-container)',
                              color: 'var(--on-gold-container)',
                            }}
                            title={
                              isPinned
                                ? `مثبّت يدوياً عند ${assignedSup.name}`
                                : `موزّع تلقائياً عند ${assignedSup.displayLabel}`
                            }
                          >
                            {isPinned && <Pin className="h-2.5 w-2.5 shrink-0" />}
                            <span>{assignedSup.name}</span>
                          </span>
                        )}
                      </div>

                      {student.phone && (
                        <div
                          className="mt-1 flex items-center gap-1.5 text-xs tabular-nums"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Phone className="h-3.5 w-3.5 shrink-0" />
                          <span dir="ltr">{student.phone}</span>
                        </div>
                      )}

                      {student.note && (
                        <div
                          className="mt-1 flex items-center gap-1.5 text-xs"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <StickyNote className="h-3.5 w-3.5 shrink-0" />
                          <span className="line-clamp-2">{student.note}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Edit & Delete Actions */}
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onEditStudent(student)}
                      title="تعديل بيانات الطالب"
                      aria-label={`تعديل ${student.name}`}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border transition-colors active:scale-95"
                      style={{
                        backgroundColor: 'var(--card-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--secondary)',
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteStudent(student)}
                      title="حذف الطالب"
                      aria-label={`حذف ${student.name}`}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border transition-colors active:scale-95"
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

                {/* Monthly Summary Footer Strip */}
                <div
                  className="grid grid-cols-4 gap-2 rounded-xl p-2.5 text-center"
                  style={{ backgroundColor: 'var(--card-elevated)' }}
                >
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      حضور
                    </div>
                    <div
                      className="font-display tabular-nums text-sm font-extrabold"
                      style={{ color: 'var(--present)' }}
                    >
                      {stats.present}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      غياب
                    </div>
                    <div
                      className="font-display tabular-nums text-sm font-extrabold"
                      style={{ color: 'var(--absent)' }}
                    >
                      {stats.absent}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      الالتزام
                    </div>
                    <div
                      className="font-display tabular-nums text-sm font-extrabold"
                      style={{ color: commitmentColor }}
                    >
                      {stats.commitment}%
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      السلسلة
                    </div>
                    <div
                      className="font-display tabular-nums inline-flex items-center justify-center gap-0.5 text-sm font-extrabold"
                      style={{ color: 'var(--gold)' }}
                    >
                      <Flame className="h-3.5 w-3.5 fill-current" />
                      <span>{stats.currentStreak}</span>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
