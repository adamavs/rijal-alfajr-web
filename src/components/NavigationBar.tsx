import React, { useMemo } from 'react';
import { CalendarDays, ClipboardCheck, Gift, Star, Trophy, Users } from 'lucide-react';
import { ActiveTab, ThemeMode } from '../types';

interface NavigationBarProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  studentCount: number;
  ambassadorCount: number;
  enablePrizeWheel?: boolean;
  theme: ThemeMode;
}

interface NavItem {
  id: ActiveTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const BASE_NAV_ITEMS: NavItem[] = [
  { id: 'today', label: 'تحضير اليوم', shortLabel: 'تحضير اليوم', icon: ClipboardCheck },
  { id: 'month', label: 'جدول الشهر', shortLabel: 'جدول الشهر', icon: CalendarDays },
  { id: 'heroes', label: 'أبطال الفجر', shortLabel: 'أبطال الفجر', icon: Trophy },
  { id: 'ambassadors', label: 'سفير الفجر', shortLabel: 'سفير الفجر', icon: Star },
  { id: 'students', label: 'الطلاب', shortLabel: 'الطلاب', icon: Users },
];

const PRIZE_WHEEL_NAV_ITEM: NavItem = {
  id: 'prize_wheel',
  label: 'دولاب القرعة',
  shortLabel: 'القرعة',
  icon: Gift,
};

export const NavigationBar: React.FC<NavigationBarProps> = ({
  activeTab,
  onChangeTab,
  studentCount,
  ambassadorCount,
  enablePrizeWheel = false,
  theme,
}) => {
  const navItems = useMemo<NavItem[]>(() => {
    if (!enablePrizeWheel) return BASE_NAV_ITEMS;
    // Place «القرعة» right next to «أبطال الفجر» and «سفير الفجر»
    return [
      BASE_NAV_ITEMS[0],
      BASE_NAV_ITEMS[1],
      BASE_NAV_ITEMS[2],
      BASE_NAV_ITEMS[3],
      PRIZE_WHEEL_NAV_ITEM,
      BASE_NAV_ITEMS[4],
    ];
  }, [enablePrizeWheel]);

  const hasSixTabs = navItems.length === 6;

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
          {navItems.map((item) => {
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

      {/* Mobile Bottom Navigation (< 700px) — 5 or 6 compact, single-row non-wrapping tabs */}
      <nav
        aria-label="شريط التنقل السفلي"
        className="fixed right-0 bottom-0 left-0 z-40 border-t backdrop-blur-md min-[700px]:hidden pb-safe"
        style={{
          backgroundColor:
            theme === 'dark' ? 'rgba(13, 27, 49, 0.96)' : 'rgba(255, 255, 255, 0.96)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className={`grid h-16 items-center ${
            hasSixTabs ? 'grid-cols-6 px-0.5' : 'grid-cols-5 px-0.5'
          }`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeTab(item.id)}
                className={`flex h-full min-w-0 flex-col items-center justify-center gap-1 transition-colors active:scale-95 ${
                  hasSixTabs ? 'px-0' : 'px-0.5'
                }`}
                style={{
                  color: isActive ? 'var(--primary)' : 'var(--text-muted)',
                }}
              >
                <span
                  className={`flex items-center justify-center rounded-xl transition-colors ${
                    hasSixTabs ? 'h-7 w-9' : 'h-7 w-11'
                  }`}
                  style={{
                    backgroundColor: isActive ? 'var(--primary-container)' : 'transparent',
                    color: isActive ? 'var(--on-primary-container)' : 'var(--text-muted)',
                  }}
                >
                  <Icon className={hasSixTabs ? 'h-[17px] w-[17px]' : 'h-[18px] w-[18px]'} />
                </span>
                <span
                  className={`font-display max-w-full font-bold leading-none whitespace-nowrap ${
                    hasSixTabs
                      ? 'text-[9px] min-[390px]:text-[9.5px] tracking-[-0.015em]'
                      : 'truncate text-[10px]'
                  }`}
                >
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
