import React, { useEffect, useState } from 'react';
import { Pin, X } from 'lucide-react';
import { Student } from '../types';
import { AutoSplitSupervisorInfo } from '../utils/autoSplit';

interface StudentModalProps {
  isOpen: boolean;
  editingStudent: Student | null;
  enableAutoSplit: boolean;
  supervisorInfoList: AutoSplitSupervisorInfo[];
  onClose: () => void;
  onSave: (payload: {
    name: string;
    phone: string;
    note: string;
    pinnedSupervisorId?: string;
  }) => void;
}

export const StudentModal: React.FC<StudentModalProps> = ({
  isOpen,
  editingStudent,
  enableAutoSplit,
  supervisorInfoList,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [pinnedSupervisorId, setPinnedSupervisorId] = useState('');
  const [error, setError] = useState('');

  const showPinOption =
    Boolean(editingStudent) && enableAutoSplit && supervisorInfoList.length >= 2;

  useEffect(() => {
    if (isOpen) {
      setName(editingStudent?.name ?? '');
      setPhone(editingStudent?.phone ?? '');
      setNote(editingStudent?.note ?? '');
      if (editingStudent && enableAutoSplit && supervisorInfoList.length >= 2) {
        const validPin =
          editingStudent.pinnedSupervisorId &&
          supervisorInfoList.some((s) => s.id === editingStudent.pinnedSupervisorId)
            ? editingStudent.pinnedSupervisorId
            : '';
        setPinnedSupervisorId(validPin);
      } else {
        setPinnedSupervisorId('');
      }
      setError('');
    }
  }, [isOpen, editingStudent, enableAutoSplit, supervisorInfoList]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('يرجى إدخال اسم الطالب.');
      return;
    }
    const cleanPin = pinnedSupervisorId.trim() ? pinnedSupervisorId.trim() : undefined;
    onSave({
      name: trimmedName,
      phone: phone.trim(),
      note: note.trim(),
      ...(showPinOption
        ? { pinnedSupervisorId: cleanPin }
        : { pinnedSupervisorId: editingStudent?.pinnedSupervisorId }),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl border p-6 shadow-2xl sm:rounded-3xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <h3
            id="student-modal-title"
            className="font-display text-lg font-extrabold"
            style={{ color: 'var(--text)' }}
          >
            {editingStudent ? 'تعديل بيانات الطالب' : 'إضافة طالب جديد'}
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="student-name"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              اسم الطالب *
            </label>
            <input
              id="student-name"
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
            {error && (
              <p className="mt-1 text-xs font-medium" style={{ color: 'var(--absent)' }}>
                {error}
              </p>
            )}
          </div>

          {showPinOption && (
            <div>
              <label
                htmlFor="student-pinned-supervisor"
                className="font-display mb-1.5 flex items-center gap-1.5 text-xs font-bold"
                style={{ color: 'var(--text)' }}
              >
                <Pin className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--gold)' }} />
                <span>تثبيت عند مشرف محدد (اختياري)</span>
              </label>
              <select
                id="student-pinned-supervisor"
                value={pinnedSupervisorId}
                onChange={(e) => setPinnedSupervisorId(e.target.value)}
                className="font-display h-12 w-full rounded-xl border px-3.5 text-sm font-bold outline-none"
                style={{
                  backgroundColor: 'var(--card-elevated)',
                  borderColor: pinnedSupervisorId ? 'var(--gold)' : 'var(--border)',
                  color: 'var(--text)',
                }}
              >
                <option value="">تلقائي (حسب الترتيب الأبجدي)</option>
                {supervisorInfoList.map((sup) => (
                  <option key={sup.id} value={sup.id}>
                    {sup.displayLabel}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                اتركه «تلقائي» ليبقى ضمن التقسيم الأبجدي المتساوي، أو ثبّته عند مشرف محدد (مثلاً
                لإبقاء الأخَوين معاً).
              </p>
            </div>
          )}

          <div>
            <label
              htmlFor="student-phone"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              رقم الجوال (اختياري)
            </label>
            <input
              id="student-phone"
              type="tel"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="h-12 w-full rounded-xl border px-3.5 text-right text-sm outline-none tabular-nums"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>

          <div>
            <label
              htmlFor="student-note"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              ملاحظة (اختياري)
            </label>
            <textarea
              id="student-note"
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

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="submit"
              className="font-display h-12 flex-1 rounded-xl text-sm font-extrabold transition-transform active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--primary)',
                color: 'var(--bg)',
              }}
            >
              {editingStudent ? 'حفظ التعديلات' : 'إضافة الطالب'}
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
