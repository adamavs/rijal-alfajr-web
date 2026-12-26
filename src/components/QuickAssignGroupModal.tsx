import React, { useEffect, useMemo, useState } from 'react';
import { Check, CheckSquare, Search, Square, Users, X } from 'lucide-react';
import { MosqueGroup, Student } from '../types';

interface QuickAssignGroupModalProps {
  isOpen: boolean;
  groups: MosqueGroup[];
  students: Student[];
  onClose: () => void;
  onApplyAssign: (studentIds: number[], targetGroupId: string | undefined) => void;
}

export const QuickAssignGroupModal: React.FC<QuickAssignGroupModalProps> = ({
  isOpen,
  groups,
  students,
  onClose,
  onApplyAssign,
}) => {
  const [targetGroupId, setTargetGroupId] = useState<string>('');
  const [viewFilter, setViewFilter] = useState<'all' | 'unassigned'>('unassigned');
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (isOpen) {
      setTargetGroupId(groups[0]?.id ?? '');
      const hasUnassigned = students.some((s) => !s.groupId);
      setViewFilter(hasUnassigned ? 'unassigned' : 'all');
      setQuery('');
      setSelectedIds(new Set());
    }
  }, [isOpen, groups, students]);

  const groupNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      map.set(g.id, g.name);
    }
    return map;
  }, [groups]);

  const visibleStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students
      .filter((s) => {
        if (viewFilter === 'unassigned' && s.groupId && groupNameById.has(s.groupId)) {
          return false;
        }
        if (q) {
          return (
            s.name.toLowerCase().includes(q) ||
            s.phone.toLowerCase().includes(q) ||
            s.note.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [students, viewFilter, query, groupNameById]);

  if (!isOpen || groups.length === 0) return null;

  const allVisibleSelected =
    visibleStudents.length > 0 && visibleStudents.every((s) => selectedIds.has(s.id));

  const toggleStudent = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const s of visibleStudents) next.delete(s.id);
      } else {
        for (const s of visibleStudents) next.add(s.id);
      }
      return next;
    });
  };

  const handleApply = () => {
    if (selectedIds.size === 0) return;
    const cleanTarget = targetGroupId.trim() ? targetGroupId.trim() : undefined;
    onApplyAssign(Array.from(selectedIds), cleanTarget);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-assign-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border shadow-2xl sm:rounded-3xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--gold-container)',
                color: 'var(--gold)',
              }}
            >
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h3
                id="quick-assign-title"
                className="font-display text-base font-extrabold"
                style={{ color: 'var(--text)' }}
              >
                توزيع سريع للطلاب على المجموعات
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                اختر المجموعة ثم حدّد الطلاب لنقلهم دفعة واحدة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-10 w-10 items-center justify-center rounded-xl"
            style={{
              backgroundColor: 'var(--card-elevated)',
              color: 'var(--text-muted)',
            }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Target Group & Filter Controls */}
        <div
          className="space-y-3 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <label
              htmlFor="quick-assign-target"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              المجموعة / المشرف المستهدف
            </label>
            <select
              id="quick-assign-target"
              value={targetGroupId}
              onChange={(e) => setTargetGroupId(e.target.value)}
              className="font-display h-11 w-full rounded-xl border px-3 text-sm font-bold outline-none"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--gold)',
                color: 'var(--text)',
              }}
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
              <option value="">بدون مجموعة (غير مصنّف)</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[160px]">
              <Search
                className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="بحث عن طالب..."
                className="h-10 w-full rounded-xl border pr-9 pl-3 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--card-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text)',
                }}
              />
            </div>

            <div
              className="inline-flex rounded-xl border p-0.5 text-xs"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => setViewFilter('unassigned')}
                className="font-display rounded-lg px-2.5 py-1.5 font-bold transition-colors"
                style={
                  viewFilter === 'unassigned'
                    ? { backgroundColor: 'var(--primary)', color: 'var(--bg)' }
                    : { color: 'var(--text-muted)' }
                }
              >
                غير المصنّفين
              </button>
              <button
                type="button"
                onClick={() => setViewFilter('all')}
                className="font-display rounded-lg px-2.5 py-1.5 font-bold transition-colors"
                style={
                  viewFilter === 'all'
                    ? { backgroundColor: 'var(--primary)', color: 'var(--bg)' }
                    : { color: 'var(--text-muted)' }
                }
              >
                الكل ({students.length})
              </button>
            </div>
          </div>

          {visibleStudents.length > 0 && (
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={toggleSelectAllVisible}
                className="font-display inline-flex items-center gap-1.5 font-bold"
                style={{ color: 'var(--gold)' }}
              >
                {allVisibleSelected ? (
                  <CheckSquare className="h-4 w-4" />
                ) : (
                  <Square className="h-4 w-4" />
                )}
                <span>{allVisibleSelected ? 'إلغاء تحديد الظاهر' : 'تحديد الكل الظاهر'}</span>
              </button>

              <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                المحدّد: <strong style={{ color: 'var(--text)' }}>{selectedIds.size}</strong> طالب
              </span>
            </div>
          )}
        </div>

        {/* Student Checklist */}
        <div className="fajr-scroll flex-1 space-y-1.5 overflow-y-auto p-4">
          {visibleStudents.length === 0 ? (
            <div
              className="rounded-2xl border p-6 text-center"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <p className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                {viewFilter === 'unassigned'
                  ? 'جميع الطلاب مصنّفون ضمن مجموعات'
                  : 'لا توجد نتائج مطابقة للبحث'}
              </p>
              {viewFilter === 'unassigned' && (
                <button
                  type="button"
                  onClick={() => setViewFilter('all')}
                  className="font-display mt-2 text-xs font-bold underline"
                  style={{ color: 'var(--gold)' }}
                >
                  عرض جميع الطلاب لإعادة التوزيع
                </button>
              )}
            </div>
          ) : (
            visibleStudents.map((student) => {
              const isSelected = selectedIds.has(student.id);
              const currentGroupName = student.groupId
                ? groupNameById.get(student.groupId)
                : undefined;

              return (
                <button
                  key={student.id}
                  type="button"
                  onClick={() => toggleStudent(student.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-right transition-colors"
                  style={
                    isSelected
                      ? {
                          backgroundColor: 'var(--gold-container)',
                          borderColor: 'var(--gold)',
                        }
                      : {
                          backgroundColor: 'var(--card-elevated)',
                          borderColor: 'var(--border-subtle)',
                        }
                  }
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border"
                      style={
                        isSelected
                          ? {
                              backgroundColor: '#F5C249',
                              borderColor: '#F5C249',
                              color: '#0B182E',
                            }
                          : {
                              backgroundColor: 'var(--surface)',
                              borderColor: 'var(--border)',
                              color: 'transparent',
                            }
                      }
                    >
                      <Check className="h-3.5 w-3.5" />
                    </span>
                    <span
                      className="font-display truncate text-sm font-bold"
                      style={{ color: 'var(--text)' }}
                    >
                      {student.name}
                    </span>
                  </div>

                  <span
                    className="shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-bold"
                    style={{
                      backgroundColor: currentGroupName
                        ? 'var(--surface)'
                        : 'rgba(148, 163, 184, 0.14)',
                      color: currentGroupName ? 'var(--secondary)' : 'var(--text-muted)',
                    }}
                  >
                    {currentGroupName ?? 'غير مصنّف'}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div
          className="flex items-center gap-2.5 border-t px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={handleApply}
            disabled={selectedIds.size === 0}
            className="font-display h-12 flex-1 rounded-xl text-sm font-extrabold transition-transform active:scale-[0.98] disabled:opacity-45"
            style={{
              backgroundColor: 'var(--primary)',
              color: 'var(--bg)',
            }}
          >
            تطبيق التوزيع ({selectedIds.size})
          </button>
          <button
            type="button"
            onClick={onClose}
            className="font-display h-12 rounded-xl border px-5 text-sm font-bold"
            style={{
              backgroundColor: 'var(--card-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text)',
            }}
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
};
