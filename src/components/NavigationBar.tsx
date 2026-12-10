import React from 'react';
import { CalendarDays, ClipboardCheck, Star, Trophy, Users } from 'lucide-react';
import { ActiveTab, ThemeMode } from '../types';

interface NavigationBarProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  studentCount: number;
  ambassadorCount: number;
  theme: ThemeMode;
}

const NAV_ITEMS: {
  id: ActiveTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'today', label: 'تحضير اليوم', shortLabel: 'تحضير اليوم', icon: ClipboardCheck },
  { id: 'month', label: 'جدول الشهر', shortLabel: 'جدول الشهر', icon: CalendarDays },
  { id: 'heroes', label: 'أبطال الفجر', shortLabel: 'أبطال الفجر', icon: Trophy },
  { id: 'ambassadors', label: 'سفير الفجر', shortLabel: 'سفير الفجر', icon: Star },
  { id: 'students', label: 'الطلاب', shortLabel: 'الطلاب', icon: Users },
];

export const NavigationBar: React.FC<NavigationBarProps> = ({
  activeTab,
  onChangeTab,
  studentCount,
  ambassadorCount,
  theme,
}) => {
  return (
    <>
      {/* Desktop / Wide Screen Navigation Rail on Right (>= 700px) */}
      <aside
        aria-label="التنقل الرئيسي"
        className="hidden min-[700px]:flex min-[700px]:w-24 lg:w-56 shrink-0 flex-col border-l transition-colors duration-200"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="sticky top-16 flex flex-col gap-2 p-3 lg:p-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const badgeCount =
              item.id === 'students'
                ? studentCount
                : item.id === 'ambassadors'
                ? ambassadorCount
                : null;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeTab(item.id)}
                className="group relative flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2.5 text-center transition-all duration-150 lg:flex-row lg:justify-start lg:gap-3 lg:px-4 lg:text-right active:scale-[0.98]"
                style={{
                  backgroundColor: isActive ? 'var(--primary-container)' : 'transparent',
                  color: isActive ? 'var(--on-primary-container)' : 'var(--text-muted)',
                }}
              >
                <Icon
                  className={`h-5 w-5 shrink-0 transition-transform ${
                    isActive ? 'scale-105' : 'group-hover:scale-105'
                  }`}
                />
                <span className="font-display text-[11px] font-bold leading-tight whitespace-nowrap lg:text-sm">
                  {item.label}
                </span>
                {badgeCount !== null && (
                  <span
                    className="font-display tabular-nums hidden lg:mr-auto lg:inline text-xs font-bold"
                    style={{
                      color: isActive ? 'var(--on-primary-container)' : 'var(--text-muted)',
                    }}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Mobile Bottom Navigation (< 700px) — 5 compact, non-overlapping tabs */}
      <nav
        aria-label="شريط التنقل السفلي"
        className="fixed right-0 bottom-0 left-0 z-40 border-t backdrop-blur-md min-[700px]:hidden pb-safe"
        style={{
          backgroundColor:
            theme === 'dark' ? 'rgba(13, 27, 49, 0.96)' : 'rgba(255, 255, 255, 0.96)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="grid h-16 grid-cols-5 items-center px-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeTab(item.id)}
                className="flex h-full min-w-0 flex-col items-center justify-center gap-1 px-0.5 transition-colors active:scale-95"
                style={{
                  color: isActive ? 'var(--primary)' : 'var(--text-muted)',
                }}
              >
                <span
                  className="flex h-7 w-11 items-center justify-center rounded-xl transition-colors"
                  style={{
                    backgroundColor: isActive ? 'var(--primary-container)' : 'transparent',
                    color: isActive ? 'var(--on-primary-container)' : 'var(--text-muted)',
                  }}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="font-display max-w-full truncate text-[10px] font-bold leading-none whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
