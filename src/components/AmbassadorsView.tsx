import React, { useMemo, useState } from 'react';
import {
  Copy,
  FileSpreadsheet,
  Minus,
  Pencil,
  Plus,
  Search,
  Star,
  StickyNote,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { Ambassador } from '../types';
import { AutoSplitResult } from '../utils/autoSplit';
import { normalizeDigits, normalizeText } from '../utils/excelImport';
import {
  GROUP_FILTER_ALL,
  GROUP_FILTER_UNASSIGNED,
  GroupFilterBar,
} from './GroupFilterBar';

export interface RankedAmbassadorItem {
  ambassador: Ambassador;
  rank: number;
  count: number;
}

interface AmbassadorsViewProps {
  ambassadors: Ambassador[];
  autoSplit?: AutoSplitResult;
  onAddAmbassador: () => void;
  onEditAmbassador: (ambassador: Ambassador) => void;
  onDeleteAmbassador: (ambassador: Ambassador) => void;
  onSetAmbassadorCount: (ambassadorId: number, count: number) => void;
  onCopyWhatsApp: () => void;
  onExportExcel: () => void;
}

const TOP_THREE_STYLES = [
  {
    medalEmoji: '🥇',
    rankLabel: 'المركز الأول',
    color: '#F5B935',
    bgTint: 'rgba(245, 185, 53, 0.14)',
    border: 'rgba(245, 185, 53, 0.58)',
  },
  {
    medalEmoji: '🥈',
    rankLabel: 'المركز الثاني',
    color: '#B8C7D9',
    bgTint: 'rgba(184, 199, 217, 0.14)',
    border: 'rgba(184, 199, 217, 0.55)',
  },
  {
    medalEmoji: '🥉',
    rankLabel: 'المركز الثالث',
    color: '#D98A4E',
    bgTint: 'rgba(217, 138, 78, 0.14)',
    border: 'rgba(217, 138, 78, 0.55)',
  },
] as const;

export const AmbassadorsView: React.FC<AmbassadorsViewProps> = ({
  ambassadors,
  autoSplit,
  onAddAmbassador,
  onEditAmbassador,
  onDeleteAmbassador,
  onSetAmbassadorCount,
  onCopyWhatsApp,
  onExportExcel,
}) => {
  const [query, setQuery] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string>(GROUP_FILTER_ALL);
  const [editingCountId, setEditingCountId] = useState<number | null>(null);
  const [draftCountText, setDraftCountText] = useState('');

  const isSplitActive = Boolean(autoSplit?.isActive);

  const effectiveGroupId = useMemo(() => {
    if (!isSplitActive || !autoSplit) return GROUP_FILTER_ALL;
    if (selectedGroupId === GROUP_FILTER_ALL || selectedGroupId === GROUP_FILTER_UNASSIGNED) {
      return selectedGroupId;
    }
    return autoSplit.supervisorById.has(selectedGroupId) ? selectedGroupId : GROUP_FILTER_ALL;
  }, [isSplitActive, autoSplit, selectedGroupId]);

  const groupCounts = useMemo(() => {
    const byGroup: Record<string, number> = {};
    let unassigned = 0;
    if (autoSplit) {
      for (const sup of autoSplit.supervisors) byGroup[sup.id] = 0;
      for (const amb of ambassadors) {
        const gid =
          typeof amb.studentId === 'number'
            ? autoSplit.studentToSupervisorId.get(amb.studentId)
            : undefined;
        if (gid && autoSplit.supervisorById.has(gid)) {
          byGroup[gid] = (byGroup[gid] ?? 0) + 1;
        } else {
          unassigned++;
        }
      }
    }
    return { all: ambassadors.length, unassigned, byGroup };
  }, [ambassadors, autoSplit]);

  const scopedAmbassadors = useMemo(() => {
    if (!isSplitActive || !autoSplit || effectiveGroupId === GROUP_FILTER_ALL) return ambassadors;
    return ambassadors.filter((amb) => {
      const gid =
        typeof amb.studentId === 'number'
          ? autoSplit.studentToSupervisorId.get(amb.studentId)
          : undefined;
      if (effectiveGroupId === GROUP_FILTER_UNASSIGNED) return !gid;
      return gid === effectiveGroupId;
    });
  }, [ambassadors, isSplitActive, autoSplit, effectiveGroupId]);

  const { ranked, grandTotalInvitees } = useMemo(() => {
    let grandTotal = 0;

    const sorted = [...scopedAmbassadors]
      .map((ambassador) => {
        const safeCount =
          typeof ambassador.count === 'number' && Number.isFinite(ambassador.count)
            ? Math.max(0, Math.trunc(ambassador.count))
            : 0;
        grandTotal += safeCount;
        return {
          ambassador,
          count: safeCount,
        };
      })
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return a.ambassador.name.localeCompare(b.ambassador.name, 'ar');
      })
      .map((item, idx) => ({
        ...item,
        rank: idx + 1,
      }));

    return {
      ranked: sorted,
      grandTotalInvitees: grandTotal,
    };
  }, [scopedAmbassadors]);

  const filtered = useMemo(() => {
    const q = normalizeText(query);
    if (!q) return ranked;
    return ranked.filter(
      (item) =>
        normalizeText(item.ambassador.name).includes(q) ||
        normalizeText(item.ambassador.note ?? '').includes(q)
    );
  }, [ranked, query]);

  const beginDirectCountEdit = (ambassadorId: number, currentCount: number) => {
    setEditingCountId(ambassadorId);
    setDraftCountText(String(currentCount));
  };

  /**
   * Supports both:
   * - Direct total replacement (e.g. "15" -> sets count to 15)
   * - Relative addition/subtraction batch (e.g. "+5" -> adds 5 to currentCount, "-2" -> subtracts 2)
   */
  const commitDirectCountEdit = (ambassadorId: number, currentCount: number) => {
    const cleaned = normalizeDigits(draftCountText).trim();
    if (!cleaned) {
      setEditingCountId(null);
      setDraftCountText('');
      return;
    }

    let nextCount = currentCount;
    if (/^\+\d+$/.test(cleaned)) {
      const delta = Number.parseInt(cleaned.slice(1), 10);
      if (Number.isFinite(delta)) nextCount = currentCount + delta;
    } else if (/^-\d+$/.test(cleaned)) {
      const delta = Number.parseInt(cleaned.slice(1), 10);
      if (Number.isFinite(delta)) nextCount = Math.max(0, currentCount - delta);
    } else {
      const parsed = Number.parseInt(cleaned, 10);
      if (Number.isFinite(parsed)) {
        nextCount = Math.max(0, parsed);
      }
    }

    const clamped = Math.max(0, Math.min(99999, Math.trunc(nextCount)));
    onSetAmbassadorCount(ambassadorId, clamped);
    setEditingCountId(null);
    setDraftCountText('');
  };

  return (
    <div className="space-y-5">
      {/* Top Hero Summary Banner */}
      <section className="fajr-banner-gradient relative overflow-hidden rounded-3xl p-5 text-white shadow-lg sm:p-6">
        <div className="relative z-10 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/12 text-[#F5C249]">
                <Star className="h-6 w-6 fill-current" />
              </div>
              <div>
                <h2 className="font-display text-xl font-extrabold text-white sm:text-2xl">
                  سفير الفجر
                </h2>
                <p className="mt-0.5 text-xs text-white/80 sm:text-sm">
                  أكثر الطلاب تشجيعاً وجلباً لأصدقائهم والمصلين لصلاة الفجر
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onAddAmbassador}
              className="font-display flex h-11 items-center justify-center gap-2 rounded-xl bg-[#F5C249] px-4 text-sm font-extrabold text-[#0B182E] shadow-md transition-transform active:scale-[0.98] whitespace-nowrap"
            >
              <UserPlus className="h-4 w-4 shrink-0" />
              <span>+ إضافة سفير</span>
            </button>
          </div>

          {/* Compact Summary Strip */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-xs">
              <div className="text-[11px] font-medium text-white/75">عدد السفراء</div>
              <div className="font-display tabular-nums mt-0.5 text-2xl font-extrabold text-[#FFE199]">
                {ambassadors.length}
              </div>
            </div>

            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-xs">
              <div className="text-[11px] font-medium text-white/75">إجمالي المدعوين في المسجد</div>
              <div className="font-display tabular-nums mt-0.5 text-2xl font-extrabold text-[#34D399]">
                {grandTotalInvitees}
              </div>
            </div>
          </div>

          {/* Quick Share & Export Actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onCopyWhatsApp}
              className="font-display flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/12 px-4 text-xs font-bold text-white transition-transform active:scale-[0.98] sm:flex-none sm:text-sm whitespace-nowrap"
            >
              <Copy className="h-4 w-4 shrink-0 text-[#34D399]" />
              <span>نسخ ترتيب سفراء الفجر للواتساب</span>
            </button>

            <button
              type="button"
              onClick={onExportExcel}
              className="font-display flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-black/20 px-4 text-xs font-bold text-[#FFE199] transition-transform active:scale-[0.98] sm:flex-none sm:text-sm whitespace-nowrap"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#F5C249]" />
              <span>تصدير كشف سفراء الفجر (Excel)</span>
            </button>
          </div>
        </div>
      </section>

      {/* Optional Lightweight Supervisor Filter (only when auto-split is enabled) */}
      {isSplitActive && autoSplit && ambassadors.length > 0 && (
        <GroupFilterBar
          groups={autoSplit.supervisors}
          selectedGroupId={effectiveGroupId}
          onSelectGroup={setSelectedGroupId}
          counts={groupCounts}
          rangeLabelsById={autoSplit.rangeLabelsById}
          label="المشرف:"
          compact
        />
      )}

      {/* Search Bar */}
      {ambassadors.length > 0 && (
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="بحث في قائمة سفراء الفجر بالاسم أو الملاحظة"
            className="h-12 w-full rounded-2xl border pr-10 pl-4 text-sm outline-none"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text)',
            }}
          />
        </div>
      )}

      {/* Ambassadors Ranking List */}
      {ambassadors.length === 0 ? (
        <div
          className="rounded-3xl border p-10 text-center"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <Star className="mx-auto h-10 w-10" style={{ color: 'var(--gold)' }} />
          <p className="font-display mt-3 text-base font-extrabold" style={{ color: 'var(--text)' }}>
            لم يُضف أي سفير فجر بعد
          </p>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
            أضف الطلاب المبادرين بدعوة أصدقائهم لصلاة الفجر لمتابعة مجموع مدعويهم وترتيبهم مباشرةً.
          </p>
          <button
            type="button"
            onClick={onAddAmbassador}
            className="font-display mt-5 inline-flex h-11 items-center gap-2 rounded-xl bg-[#F5C249] px-5 text-sm font-extrabold text-[#0B182E] transition-transform active:scale-95"
          >
            <UserPlus className="h-4 w-4" />
            <span>إضافة أول سفير</span>
          </button>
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
          {filtered.map((item) => {
            const topStyle = item.rank <= 3 ? TOP_THREE_STYLES[item.rank - 1] : null;
            const isEditingCount = editingCountId === item.ambassador.id;

            return (
              <article
                key={item.ambassador.id}
                className="flex flex-col justify-between gap-3.5 rounded-2xl border p-4 transition-colors"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: topStyle ? topStyle.border : 'var(--border-subtle)',
                }}
              >
                {/* Header: Rank + Name + Note + Edit/Delete */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className="font-display tabular-nums flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-base font-extrabold"
                      style={{
                        backgroundColor: topStyle ? topStyle.bgTint : 'var(--card-elevated)',
                        color: topStyle ? topStyle.color : 'var(--text-muted)',
                      }}
                      title={topStyle ? topStyle.rankLabel : `المركز ${item.rank}`}
                    >
                      {topStyle ? (
                        <span className="text-xl leading-none" aria-label={topStyle.rankLabel}>
                          {topStyle.medalEmoji}
                        </span>
                      ) : (
                        <span>{item.rank}</span>
                      )}
                    </div>

                    <div className="min-w-0">
                      {topStyle && (
                        <div
                          className="font-display text-[11px] font-extrabold"
                          style={{ color: topStyle.color }}
                        >
                          {topStyle.rankLabel}
                        </div>
                      )}
                      <h3
                        className="font-display truncate text-base font-extrabold"
                        style={{ color: 'var(--text)' }}
                        title={item.ambassador.name}
                      >
                        {item.ambassador.name}
                      </h3>
                      {item.ambassador.note && (
                        <div
                          className="mt-1 flex items-center gap-1 text-xs"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <StickyNote className="h-3.5 w-3.5 shrink-0" />
                          <span className="line-clamp-1">{item.ambassador.note}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Edit & Delete Buttons */}
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onEditAmbassador(item.ambassador)}
                      title="تعديل بيانات السفير"
                      aria-label={`تعديل ${item.ambassador.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border transition-colors active:scale-95"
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
                      onClick={() => onDeleteAmbassador(item.ambassador)}
                      title="حذف السفير"
                      aria-label={`حذف ${item.ambassador.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border transition-colors active:scale-95"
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

                {/* Direct Total Counter Row (One-Handed) */}
                <div
                  className="flex items-center justify-between gap-3 border-t pt-3.5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div>
                    <div className="text-xs font-bold" style={{ color: 'var(--text)' }}>
                      إجمالي المدعوين
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      انقر على الرقم للكتابة المباشرة أو الإضافة
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSetAmbassadorCount(item.ambassador.id, item.count + 1)}
                      aria-label={`زيادة مجموع ${item.ambassador.name}`}
                      className="flex h-12 w-12 items-center justify-center rounded-xl font-bold transition-transform active:scale-95"
                      style={{
                        backgroundColor: 'var(--present-bg)',
                        color: 'var(--present)',
                      }}
                    >
                      <Plus className="h-5 w-5" />
                    </button>

                    {isEditingCount ? (
                      <input
                        type="text"
                        inputMode="numeric"
                        autoFocus
                        value={draftCountText}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setDraftCountText(e.target.value)}
                        onBlur={() => commitDirectCountEdit(item.ambassador.id, item.count)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitDirectCountEdit(item.ambassador.id, item.count);
                          } else if (e.key === 'Escape') {
                            setEditingCountId(null);
                            setDraftCountText('');
                          }
                        }}
                        dir="ltr"
                        aria-label={`تعديل مجموع مدعوي ${item.ambassador.name} مباشرة`}
                        className="font-display tabular-nums h-12 w-20 rounded-xl border text-center text-xl font-extrabold outline-none"
                        style={{
                          backgroundColor: 'var(--card-elevated)',
                          borderColor: 'var(--gold)',
                          color: 'var(--text)',
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => beginDirectCountEdit(item.ambassador.id, item.count)}
                        title="انقر لإدخال المجموع مباشرة أو إضافة رقم مثل +5"
                        aria-label={`مجموع مدعوي ${item.ambassador.name}: ${item.count}، انقر للتعديل المباشر`}
                        className="flex h-12 min-w-[74px] flex-col items-center justify-center rounded-xl border px-3 transition-colors active:scale-95"
                        style={{
                          backgroundColor: 'var(--card-elevated)',
                          borderColor: topStyle
                            ? topStyle.border
                            : item.count > 0
                            ? 'var(--gold)'
                            : 'var(--border-subtle)',
                        }}
                      >
                        <span
                          className="font-display tabular-nums text-xl font-extrabold leading-none"
                          style={{
                            color: topStyle
                              ? topStyle.color
                              : item.count > 0
                              ? 'var(--gold)'
                              : 'var(--text-muted)',
                          }}
                        >
                          {item.count}
                        </span>
                        <span
                          className="mt-0.5 text-[10px] font-medium leading-none"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          مدعو
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={item.count <= 0}
                      onClick={() =>
                        onSetAmbassadorCount(item.ambassador.id, Math.max(0, item.count - 1))
                      }
                      aria-label={`إنقاص مجموع ${item.ambassador.name}`}
                      className="flex h-12 w-12 items-center justify-center rounded-xl border transition-transform active:scale-95 disabled:opacity-35"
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
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
