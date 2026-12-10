import React, { useEffect, useMemo, useState } from 'react';
import { Check, Minus, Plus, Search, UserPlus, Users, X } from 'lucide-react';
import { Ambassador, Student } from '../types';
import { normalizeDigits, normalizeText } from '../utils/excelImport';
import { getArabicFirstLetter } from '../utils/stats';

interface AmbassadorModalProps {
  isOpen: boolean;
  editingAmbassador: Ambassador | null;
  students: Student[];
  existingAmbassadors: Ambassador[];
  onClose: () => void;
  onSave: (payload: { name: string; studentId?: number; count: number; note: string }) => void;
}

export const AmbassadorModal: React.FC<AmbassadorModalProps> = ({
  isOpen,
  editingAmbassador,
  students,
  existingAmbassadors,
  onClose,
  onSave,
}) => {
  const [mode, setMode] = useState<'student' | 'manual'>('student');
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [countText, setCountText] = useState('1');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (editingAmbassador) {
      setMode('manual');
      setName(editingAmbassador.name);
      setCountText(String(Math.max(0, Math.trunc(editingAmbassador.count ?? 0))));
      setNote(editingAmbassador.note ?? '');
      setSelectedStudentId(editingAmbassador.studentId ?? null);
    } else {
      setMode(students.length > 0 ? 'student' : 'manual');
      setName('');
      setCountText('1');
      setNote('');
      setSelectedStudentId(null);
    }
    setStudentSearch('');
    setError('');
  }, [isOpen, editingAmbassador, students.length]);

  const existingIds = useMemo(() => {
    const byStudentId = new Set<number>();
    const byNormName = new Set<string>();
    for (const amb of existingAmbassadors) {
      if (editingAmbassador && amb.id === editingAmbassador.id) continue;
      if (amb.studentId) byStudentId.add(amb.studentId);
      byNormName.add(normalizeText(amb.name));
    }
    return { byStudentId, byNormName };
  }, [existingAmbassadors, editingAmbassador]);

  const filteredStudents = useMemo(() => {
    const q = normalizeText(studentSearch);
    if (!q) return students;
    return students.filter(
      (s) => normalizeText(s.name).includes(q) || normalizeText(s.note).includes(q)
    );
  }, [students, studentSearch]);

  if (!isOpen) return null;

  const parseSafeCount = (raw: string): number => {
    const cleaned = normalizeDigits(raw).trim();
    if (!cleaned) return 0;
    const parsed = Number.parseInt(cleaned, 10);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return Math.min(parsed, 99999);
  };

  const currentCountNum = parseSafeCount(countText);

  const handleStepCount = (delta: number) => {
    const next = Math.max(0, Math.min(99999, currentCountNum + delta));
    setCountText(String(next));
  };

  const handleSelectStudent = (student: Student) => {
    setSelectedStudentId(student.id);
    setName(student.name);
    if (!note.trim() && student.note) {
      setNote(student.note);
    }
    setError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const safeCount = parseSafeCount(countText);

    if (!editingAmbassador && mode === 'student') {
      const picked = students.find((s) => s.id === selectedStudentId);
      if (!picked) {
        setError('يرجى اختيار طالب من القائمة أولاً.');
        return;
      }
      if (
        existingIds.byStudentId.has(picked.id) ||
        existingIds.byNormName.has(normalizeText(picked.name))
      ) {
        setError('هذا الطالب مسجّل بالفعل ضمن قائمة سفراء الفجر.');
        return;
      }
      onSave({
        name: picked.name.trim(),
        studentId: picked.id,
        count: safeCount,
        note: note.trim(),
      });
      return;
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('يرجى إدخال اسم السفير.');
      return;
    }

    const norm = normalizeText(trimmedName);
    if (existingIds.byNormName.has(norm)) {
      setError('يوجد سفير مسجّل بنفس هذا الاسم بالفعل.');
      return;
    }

    const matchedStudent =
      editingAmbassador?.studentId ??
      students.find((s) => normalizeText(s.name) === norm)?.id;

    onSave({
      name: trimmedName,
      studentId: matchedStudent,
      count: safeCount,
      note: note.trim(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ambassador-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border shadow-2xl sm:rounded-3xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-slate-500/30 sm:hidden" />

        <div
          className="flex items-center justify-between gap-3 border-b px-6 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <h3
            id="ambassador-modal-title"
            className="font-display text-lg font-extrabold"
            style={{ color: 'var(--text)' }}
          >
            {editingAmbassador ? 'تعديل بيانات السفير' : 'إضافة سفير فجر'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-10 w-10 items-center justify-center rounded-xl transition-colors"
            style={{
              backgroundColor: 'var(--card-elevated)',
              color: 'var(--text-muted)',
            }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="fajr-scroll flex-1 space-y-4 overflow-y-auto p-6">
          {/* Mode Switcher when Adding */}
          {!editingAmbassador && (
            <div
              className="grid grid-cols-2 gap-1.5 rounded-2xl p-1"
              style={{ backgroundColor: 'var(--card-elevated)' }}
            >
              <button
                type="button"
                onClick={() => {
                  setMode('student');
                  setError('');
                }}
                className="font-display flex h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition-colors whitespace-nowrap"
                style={
                  mode === 'student'
                    ? { backgroundColor: '#F5C249', color: '#0B182E' }
                    : { color: 'var(--text-muted)' }
                }
              >
                <Users className="h-4 w-4 shrink-0" />
                <span>من طلاب المسجد</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('manual');
                  setSelectedStudentId(null);
                  setError('');
                }}
                className="font-display flex h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition-colors whitespace-nowrap"
                style={
                  mode === 'manual'
                    ? { backgroundColor: '#F5C249', color: '#0B182E' }
                    : { color: 'var(--text-muted)' }
                }
              >
                <UserPlus className="h-4 w-4 shrink-0" />
                <span>إدخال اسم جديد</span>
              </button>
            </div>
          )}

          {!editingAmbassador && mode === 'student' ? (
            <div className="space-y-2.5">
              <label
                htmlFor="ambassador-student-search"
                className="font-display block text-xs font-bold"
                style={{ color: 'var(--text)' }}
              >
                ابحث واختر من طلاب المسجد *
              </label>

              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  id="ambassador-student-search"
                  type="search"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  className="h-11 w-full rounded-xl border pr-10 pl-3.5 text-sm outline-none"
                  style={{
                    backgroundColor: 'var(--card-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                />
              </div>

              <div
                className="fajr-scroll max-h-48 divide-y overflow-y-auto rounded-2xl border"
                style={{
                  backgroundColor: 'var(--card-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {students.length === 0 ? (
                  <p className="p-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    لا يوجد طلاب مسجلون بعد. يمكنك التبديل إلى «إدخال اسم جديد».
                  </p>
                ) : filteredStudents.length === 0 ? (
                  <p className="p-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    لا توجد نتائج مطابقة للبحث.
                  </p>
                ) : (
                  filteredStudents.map((student) => {
                    const alreadyAdded =
                      existingIds.byStudentId.has(student.id) ||
                      existingIds.byNormName.has(normalizeText(student.name));
                    const isSelected = selectedStudentId === student.id;

                    return (
                      <button
                        key={student.id}
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => handleSelectStudent(student)}
                        className="flex w-full items-center justify-between gap-2.5 px-3.5 py-2.5 text-right transition-colors disabled:opacity-45"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          backgroundColor: isSelected ? 'var(--gold-container)' : 'transparent',
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="font-display flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold"
                            style={{
                              backgroundColor: isSelected ? '#F5C249' : 'var(--surface)',
                              color: isSelected ? '#0B182E' : 'var(--secondary)',
                            }}
                          >
                            {getArabicFirstLetter(student.name)}
                          </span>
                          <div className="min-w-0">
                            <div
                              className="font-display truncate text-sm font-bold"
                              style={{ color: 'var(--text)' }}
                            >
                              {student.name}
                            </div>
                            {student.note && (
                              <div
                                className="truncate text-[11px]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {student.note}
                              </div>
                            )}
                          </div>
                        </div>

                        {alreadyAdded ? (
                          <span
                            className="shrink-0 text-[11px] font-bold"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            مسجّل بالفعل
                          </span>
                        ) : isSelected ? (
                          <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--gold)' }} />
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div>
              <label
                htmlFor="ambassador-name"
                className="font-display mb-1.5 block text-xs font-bold"
                style={{ color: 'var(--text)' }}
              >
                اسم السفير *
              </label>
              <input
                id="ambassador-name"
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError('');
                }}
                className="h-12 w-full rounded-xl border px-3.5 text-sm outline-none"
                style={{
                  backgroundColor: 'var(--card-elevated)',
                  borderColor: error ? 'var(--absent)' : 'var(--border)',
                  color: 'var(--text)',
                }}
              />
            </div>
          )}

          {/* Direct Total Invitees Count Input */}
          <div>
            <label
              htmlFor="ambassador-count"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              {editingAmbassador ? 'مجموع المدعوين' : 'العدد المبدئي للمدعوين'}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleStepCount(1)}
                aria-label="زيادة العدد"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-transform active:scale-95"
                style={{
                  backgroundColor: 'var(--present-bg)',
                  color: 'var(--present)',
                }}
              >
                <Plus className="h-5 w-5" />
              </button>

              <input
                id="ambassador-count"
                type="text"
                inputMode="numeric"
                value={countText}
                onChange={(e) => setCountText(e.target.value)}
                dir="ltr"
                className="font-display tabular-nums h-12 min-w-0 flex-1 rounded-xl border px-3 text-center text-lg font-extrabold outline-none"
                style={{
                  backgroundColor: 'var(--card-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
              />

              <button
                type="button"
                disabled={currentCountNum <= 0}
                onClick={() => handleStepCount(-1)}
                aria-label="إنقاص العدد"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border transition-transform active:scale-95 disabled:opacity-35"
                style={{
                  backgroundColor: 'var(--card-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text)',
                }}
              >
                <Minus className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="ambassador-note"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              ملاحظة (اختياري)
            </label>
            <textarea
              id="ambassador-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-xl border p-3 text-sm outline-none"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>

          {error && (
            <p className="text-xs font-bold" style={{ color: 'var(--absent)' }} role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="submit"
              className="font-display h-12 flex-1 rounded-xl text-sm font-extrabold transition-transform active:scale-[0.98]"
              style={{
                backgroundColor: '#F5C249',
                color: '#0B182E',
              }}
            >
              {editingAmbassador ? 'حفظ التعديلات' : 'إضافة السفير'}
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
        </form>
      </div>
    </div>
  );
};
