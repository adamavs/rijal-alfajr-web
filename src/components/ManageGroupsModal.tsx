import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Users, X } from 'lucide-react';
import { MosqueGroup, Student } from '../types';
import { computeAutoSplit, DEFAULT_AUTO_SPLIT_SUPERVISORS } from '../utils/autoSplit';

interface ManageGroupsModalProps {
  isOpen: boolean;
  mosqueName?: string;
  enableAutoSplit: boolean;
  supervisors: MosqueGroup[];
  students: Student[];
  onClose: () => void;
  onSaveAutoSplit: (
    nextEnabled: boolean,
    nextSupervisors: MosqueGroup[],
    deletedSupervisorIds: string[]
  ) => void;
}

function generateSupervisorId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sup_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `sup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const ManageGroupsModal: React.FC<ManageGroupsModalProps> = ({
  isOpen,
  mosqueName,
  enableAutoSplit,
  supervisors,
  students,
  onClose,
  onSaveAutoSplit,
}) => {
  const [draftEnabled, setDraftEnabled] = useState(false);
  const [draftSupervisors, setDraftSupervisors] = useState<MosqueGroup[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setDraftEnabled(Boolean(enableAutoSplit));
      const initialList =
        supervisors.length >= 2
          ? supervisors.map((s) => ({ ...s }))
          : DEFAULT_AUTO_SPLIT_SUPERVISORS.map((s) => ({ ...s }));
      setDraftSupervisors(initialList);
      setError('');
    }
  }, [isOpen, enableAutoSplit, supervisors]);

  const livePreview = useMemo(() => {
    const cleaned = draftSupervisors.map((s, idx) => ({
      id: s.id,
      name: s.name.trim() || `المشرف ${idx + 1}`,
    }));
    return computeAutoSplit(students, cleaned, draftEnabled);
  }, [students, draftSupervisors, draftEnabled]);

  if (!isOpen) return null;

  const handleToggleEnabled = () => {
    const next = !draftEnabled;
    setDraftEnabled(next);
    if (next && draftSupervisors.length < 2) {
      setDraftSupervisors(DEFAULT_AUTO_SPLIT_SUPERVISORS.map((s) => ({ ...s })));
    }
    setError('');
  };

  const handleNameChange = (id: string, value: string) => {
    setDraftSupervisors((prev) =>
      prev.map((s) => (s.id === id ? { ...s, name: value } : s))
    );
    if (error) setError('');
  };

  const handleAddSupervisor = () => {
    const nextIndex = draftSupervisors.length + 1;
    setDraftSupervisors((prev) => [
      ...prev,
      { id: generateSupervisorId(), name: `المشرف ${nextIndex}` },
    ]);
    setError('');
  };

  const handleRemoveSupervisor = (id: string) => {
    if (draftSupervisors.length <= 2) return;
    setDraftSupervisors((prev) => prev.filter((s) => s.id !== id));
    setError('');
  };

  const handleSave = () => {
    const trimmedList = draftSupervisors.map((s) => ({
      id: s.id,
      name: s.name.trim(),
    }));

    if (draftEnabled) {
      if (trimmedList.length < 2) {
        setError('يجب وجود مشرفَين على الأقل لتفعيل التقسيم التلقائي.');
        return;
      }
      if (trimmedList.some((s) => !s.name)) {
        setError('يرجى كتابة اسم لكل مشرف.');
        return;
      }
      const lowerNames = trimmedList.map((s) => s.name.toLowerCase());
      if (new Set(lowerNames).size !== lowerNames.length) {
        setError('يرجى استخدام أسماء مختلفة للمشرفين.');
        return;
      }
    }

    const finalSupervisors = trimmedList.filter((s) => s.name);
    const finalIdSet = new Set(finalSupervisors.map((s) => s.id));
    const deletedIds = supervisors.filter((s) => !finalIdSet.has(s.id)).map((s) => s.id);

    onSaveAutoSplit(draftEnabled, finalSupervisors, deletedIds);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manage-groups-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border shadow-2xl sm:rounded-3xl"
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
                id="manage-groups-title"
                className="font-display text-base font-extrabold"
                style={{ color: 'var(--text)' }}
              >
                تقسيم الطلاب تلقائياً بين المشرفين
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {mosqueName ? `${mosqueName} · تقسيم أبجدي تلقائي ومستمر` : 'تقسيم أبجدي تلقائي ومستمر'}
              </p>
            </div>
          </div>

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

        {/* Body */}
        <div className="fajr-scroll flex-1 space-y-4 overflow-y-auto p-5">
          {/* Master Toggle */}
          <div
            className="flex items-center justify-between gap-3 rounded-2xl border p-4 transition-colors"
            style={{
              backgroundColor: draftEnabled ? 'var(--gold-container)' : 'var(--card-elevated)',
              borderColor: draftEnabled ? 'var(--gold)' : 'var(--border-subtle)',
            }}
          >
            <div className="min-w-0 flex-1">
              <div
                className="font-display text-sm font-extrabold"
                style={{ color: draftEnabled ? 'var(--on-gold-container)' : 'var(--text)' }}
              >
                تفعيل التقسيم التلقائي بين المشرفين
              </div>
              <p
                className="mt-0.5 text-xs leading-relaxed"
                style={{
                  color: draftEnabled ? 'var(--on-gold-container)' : 'var(--text-muted)',
                  opacity: draftEnabled ? 0.85 : 1,
                }}
              >
                {draftEnabled
                  ? 'يُقسّم الطلاب أبجدياً بالتساوي تلقائياً فور إضافة أو حذف أي طالب.'
                  : 'عند الإيقاف يعمل المسجد لمشرف واحد دون أي فلاتر إضافية.'}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              dir="ltr"
              aria-checked={draftEnabled}
              aria-label="تفعيل التقسيم التلقائي بين المشرفين"
              onClick={handleToggleEnabled}
              className="relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 focus:outline-none"
              style={{
                backgroundColor: draftEnabled ? '#F5C249' : 'var(--surface)',
                borderColor: draftEnabled ? '#F5C249' : 'var(--border)',
              }}
            >
              <span
                className="inline-block h-5 w-5 rounded-full shadow-xs transition-transform duration-200"
                style={{
                  backgroundColor: draftEnabled ? '#0B182E' : 'var(--text-muted)',
                  transform: draftEnabled ? 'translateX(24px)' : 'translateX(3px)',
                }}
              />
            </button>
          </div>

          {draftEnabled && (
            <>
              {/* Editable Supervisors Names */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="font-display text-xs font-bold"
                    style={{ color: 'var(--text)' }}
                  >
                    أسماء المشرفين ({draftSupervisors.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddSupervisor}
                    className="font-display inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold transition-transform active:scale-95"
                    style={{
                      backgroundColor: 'var(--card-elevated)',
                      borderColor: 'var(--border)',
                      color: 'var(--gold)',
                    }}
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    <span>إضافة مشرف</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {draftSupervisors.map((sup, idx) => (
                    <div key={sup.id} className="flex items-center gap-2">
                      <span
                        className="font-display flex h-11 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold tabular-nums"
                        style={{
                          backgroundColor: 'var(--card-elevated)',
                          color: 'var(--gold)',
                        }}
                      >
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={sup.name}
                        onChange={(e) => handleNameChange(sup.id, e.target.value)}
                        placeholder={`المشرف ${idx + 1}`}
                        className="h-11 flex-1 rounded-xl border px-3.5 text-sm font-semibold outline-none"
                        style={{
                          backgroundColor: 'var(--card-elevated)',
                          borderColor: 'var(--border)',
                          color: 'var(--text)',
                        }}
                      />
                      {draftSupervisors.length > 2 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSupervisor(sup.id)}
                          aria-label={`حذف ${sup.name}`}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors"
                          style={{
                            backgroundColor: 'var(--absent-bg)',
                            color: 'var(--absent)',
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {error && (
                  <p className="text-xs font-medium" style={{ color: 'var(--absent)' }}>
                    {error}
                  </p>
                )}
              </div>

              {/* Live Dynamic Split Preview */}
              {livePreview.isActive && (
                <div
                  className="space-y-2 rounded-2xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--card-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div
                    className="font-display text-xs font-bold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    معاينة التقسيم التلقائي الحالي ({students.length} طالب):
                  </div>

                  <div className="space-y-1.5">
                    {livePreview.supervisorInfoList.map((info) => (
                      <div
                        key={info.id}
                        className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                        style={{ backgroundColor: 'var(--surface)' }}
                      >
                        <div className="font-display flex items-center gap-1.5 font-bold">
                          <span style={{ color: 'var(--text)' }}>{info.name}</span>
                          {info.letterRange && (
                            <span style={{ color: 'var(--gold)' }}>({info.letterRange})</span>
                          )}
                        </div>
                        <span
                          className="font-display tabular-nums rounded-md px-2 py-0.5 text-[11px] font-extrabold"
                          style={{
                            backgroundColor: 'var(--gold-container)',
                            color: 'var(--on-gold-container)',
                          }}
                        >
                          {info.count} طالب
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex items-center gap-2.5 border-t px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={handleSave}
            className="font-display h-12 flex-1 rounded-xl text-sm font-extrabold transition-transform active:scale-[0.98]"
            style={{
              backgroundColor: 'var(--primary)',
              color: 'var(--bg)',
            }}
          >
            حفظ الإعدادات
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
