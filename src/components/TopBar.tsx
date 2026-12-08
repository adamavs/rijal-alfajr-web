import React from 'react';
import { Moon, SlidersHorizontal, Sun } from 'lucide-react';
import { ThemeMode } from '../types';
import { FajrCrescentIcon } from './FajrCrescentIcon';

interface TopBarProps {
  todayDateLabel: string;
  presentToday: number;
  totalStudents: number;
  todayPercent: number;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  todayDateLabel,
  presentToday,
  totalStudents,
  todayPercent,
  theme,
  onToggleTheme,
  onOpenSettings,
}) => {
  return (
    <header
      className="sticky top-0 z-30 border-b backdrop-blur-md transition-colors duration-200"
      style={{
        backgroundColor:
          theme === 'dark' ? 'rgba(13, 27, 49, 0.92)' : 'rgba(255, 255, 255, 0.92)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        {/* Brand + Full Arabic Date */}
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border shadow-sm"
            style={{
              background: 'linear-gradient(135deg, #0B1C38 0%, #163761 100%)',
              borderColor: 'rgba(245, 194, 73, 0.35)',
            }}
          >
            <FajrCrescentIcon className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h1
              className="font-display truncate text-lg font-extrabold leading-tight sm:text-xl"
              style={{ color: 'var(--text)' }}
            >
              رجال الفجر
            </h1>
            <p
              className="truncate text-xs leading-tight sm:text-sm"
              style={{ color: 'var(--text-muted)' }}
            >
              {todayDateLabel}
            </p>
          </div>
        </div>

        {/* Instant Summary + Actions */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {/* Live Today Summary */}
          <div
            className="flex items-center gap-2 rounded-xl border px-3 py-1.5"
            style={{
              backgroundColor: 'var(--card-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <span
              className="font-display hidden text-xs font-semibold sm:inline"
              style={{ color: 'var(--text-muted)' }}
            >
              حاضر اليوم:
            </span>
            <span
              className="font-display tabular-nums text-xs font-bold sm:text-sm whitespace-nowrap"
              style={{ color: 'var(--present)' }}
            >
              {presentToday} / {totalStudents}
            </span>
            <span
              className="font-display tabular-nums text-xs font-bold whitespace-nowrap"
              style={{ color: 'var(--gold)' }}
            >
              ({todayPercent}%)
            </span>
          </div>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
            aria-label={theme === 'dark' ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
            className="flex h-11 w-11 items-center justify-center rounded-xl border transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{
              backgroundColor: 'var(--card-elevated)',
              borderColor: 'var(--border-subtle)',
              color: theme === 'dark' ? '#F5C249' : '#102A52',
            }}
          >
            {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>

          {/* Settings, Reports & Backup Trigger */}
          <button
            type="button"
            onClick={onOpenSettings}
            title="الإعدادات والتقارير والنسخ الاحتياطي"
            aria-label="الإعدادات والتقارير والنسخ الاحتياطي"
            className="flex h-11 items-center gap-2 rounded-xl border px-3 transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{
              backgroundColor: 'var(--gold-container)',
              borderColor: 'var(--border)',
              color: 'var(--on-gold-container)',
            }}
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" />
            <span className="font-display hidden text-xs font-bold whitespace-nowrap md:inline">
              التقارير والبيانات
            </span>
          </button>
        </div>
      </div>
    </header>
  );
};
