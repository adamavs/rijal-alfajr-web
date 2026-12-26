import React from 'react';
import { Users } from 'lucide-react';
import { MosqueGroup } from '../types';

export const GROUP_FILTER_ALL = 'all';
export const GROUP_FILTER_UNASSIGNED = 'unassigned';

interface GroupFilterBarProps {
  groups: MosqueGroup[];
  selectedGroupId: string;
  onSelectGroup: (groupId: string) => void;
  counts?: {
    all: number;
    unassigned: number;
    byGroup: Record<string, number>;
  };
  rangeLabelsById?: Record<string, string>;
  showUnassigned?: boolean;
  label?: string;
  compact?: boolean;
}

export const GroupFilterBar: React.FC<GroupFilterBarProps> = ({
  groups,
  selectedGroupId,
  onSelectGroup,
  counts,
  rangeLabelsById,
  showUnassigned,
  label,
  compact = false,
}) => {
  if (!groups || groups.length === 0) return null;

  const hasUnassigned =
    showUnassigned !== undefined
      ? showUnassigned
      : counts
      ? counts.unassigned > 0
      : false;

  const activeValue =
    selectedGroupId === GROUP_FILTER_ALL ||
    (selectedGroupId === GROUP_FILTER_UNASSIGNED && hasUnassigned) ||
    groups.some((g) => g.id === selectedGroupId)
      ? selectedGroupId
      : GROUP_FILTER_ALL;

  const renderChip = (id: string, title: string, count?: number, range?: string) => {
    const isActive = activeValue === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => onSelectGroup(id)}
        aria-pressed={isActive}
        className={`font-display inline-flex shrink-0 items-center gap-1.5 rounded-xl border font-bold transition-all active:scale-[0.97] whitespace-nowrap ${
          compact ? 'min-h-[34px] px-3 py-1 text-xs' : 'min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm'
        }`}
        style={
          isActive
            ? {
                backgroundColor: 'var(--gold-container)',
                borderColor: 'var(--gold)',
                color: 'var(--on-gold-container)',
                boxShadow: '0 2px 10px rgba(245, 194, 73, 0.14)',
              }
            : {
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }
        }
      >
        <span>{title}</span>
        {range && (
          <span
            className="text-[11px] font-semibold opacity-90"
            style={{ color: isActive ? 'var(--gold)' : 'var(--text-muted)' }}
          >
            ({range})
          </span>
        )}
        {typeof count === 'number' && (
          <>
            <span aria-hidden="true" className="opacity-50">
              •
            </span>
            <span
              className="tabular-nums rounded-md px-1.5 py-0.5 text-[10px] font-extrabold leading-none"
              style={
                isActive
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
              {count}
            </span>
          </>
        )}
      </button>
    );
  };

  return (
    <div
      className={`rounded-2xl border ${compact ? 'px-3 py-2.5' : 'px-3.5 py-3'}`}
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--border-subtle)',
      }}
      role="region"
      aria-label="تصفية حسب المشرف"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {label && (
          <div
            className="font-display inline-flex shrink-0 items-center gap-1.5 text-xs font-bold"
            style={{ color: 'var(--text-muted)' }}
          >
            <Users className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--gold)' }} />
            <span>{label}</span>
          </div>
        )}

        <div className="fajr-scroll flex items-center gap-2 overflow-x-auto pb-0.5">
          {renderChip(GROUP_FILTER_ALL, 'الكل', counts?.all)}
          {groups.map((g) =>
            renderChip(g.id, g.name, counts?.byGroup[g.id], rangeLabelsById?.[g.id])
          )}
          {hasUnassigned && renderChip(GROUP_FILTER_UNASSIGNED, 'غير مصنّف', counts?.unassigned)}
        </div>
      </div>
    </div>
  );
};
