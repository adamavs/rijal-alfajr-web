import React from 'react';
import { LogOut, Moon, RefreshCw, SlidersHorizontal, Sun } from 'lucide-react';
import { ThemeMode } from '../types';
import { FajrCrescentIcon } from './FajrCrescentIcon';

interface TopBarProps {
  todayDateLabel: string;
  mosqueName: string | null;
  isSuperAdminDashboard: boolean;
  presentToday: number;
  totalStudents: number;
  todayPercent: number;
  isOnline: boolean;
  hasPendingWrites: boolean;
  pendingSyncCount?: number;
  failedSyncCount?: number;
  isSyncing?: boolean;
  onRetrySync?: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenSettings?: () => void;
  onSignOut: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  todayDateLabel,
  mosqueName,
  isSuperAdminDashboard,
  presentToday,
  totalStudents,
  todayPercent,
  isOnline,
  hasPendingWrites,
  pendingSyncCount = 0,
  failedSyncCount = 0,
  isSyncing = false,
  onRetrySync,
  theme,
  onToggleTheme,
  onOpenSettings,
  onSignOut,
}) => {
  const totalPending = Math.max(pendingSyncCount, hasPendingWrites ? 1 : 0);
  const isSyncedOnline = isOnline && totalPending === 0 && failedSyncCount === 0 && !isSyncing;
  const hasSyncFailure = failedSyncCount > 0 && !isSyncing;

  const badgeTone = isSyncedOnline
    ? {
        backgroundColor: 'var(--present-bg)',
        borderColor: 'var(--present)',
        color: 'var(--present)',
        dotColor: 'var(--present)',
      }
    : hasSyncFailure && isOnline
    ? {
        backgroundColor: 'var(--absent-bg)',
        borderColor: 'var(--absent)',
        color: 'var(--absent)',
        dotColor: 'var(--absent)',
      }
    : {
        backgroundColor: 'var(--excused-bg)',
        borderColor: 'var(--excused)',
        color: 'var(--excused)',
        dotColor: 'var(--excused)',
      };

  const badgeLabel = (() => {
    if (isSyncing) {
      return pendingSyncCount > 0 ? `جاري المزامنة (${pendingSyncCount})...` : 'جاري المزامنة...';
    }
    if (!isOnline) {
      return pendingSyncCount > 0
        ? `بدون إنترنت · بانتظار المزامنة (${pendingSyncCount})`
        : 'بدون إنترنت - محفوظ محلياً';
    }
    if (hasSyncFailure) {
      return `فشلت المزامنة (${failedSyncCount}) — اضغط لإعادة المحاولة`;
    }
    if (pendingSyncCount > 0) {
      return `بانتظار المزامنة (${pendingSyncCount})`;
    }
    if (hasPendingWrites) {
      return 'جاري تثبيت المزامنة...';
    }
    return 'متصل - تمت المزامنة';
  })();

  const isClickableBadge = Boolean(onRetrySync && (pendingSyncCount > 0 || hasSyncFailure));

  return (
    <header
      className="sticky top-0 z-30 border-b backdrop-blur-md transition-colors duration-200"
      style={{
        backgroundColor:
          theme === 'dark' ? 'rgba(13, 27, 49, 0.94)' : 'rgba(255, 255, 255, 0.94)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mx-auto flex min-h-16 max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-2 sm:flex-nowrap sm:gap-3 sm:px-6">
        {/* Brand + Mosque Name + Full Arabic Date */}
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
            <div className="flex items-center gap-2">
              <h1
                className="font-display truncate text-base font-extrabold leading-tight sm:text-lg"
                style={{ color: 'var(--text)' }}
              >
                رجال الفجر
              </h1>
              {mosqueName && (
                <>
                  <span
                    className="text-xs opacity-50"
                    style={{ color: 'var(--text-muted)' }}
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span
                    className="font-display truncate text-xs font-extrabold sm:text-sm"
                    style={{ color: 'var(--gold)' }}
                    title={mosqueName}
                  >
                    {mosqueName}
                  </span>
                </>
              )}
              {!mosqueName && isSuperAdminDashboard && (
                <>
                  <span
                    className="text-xs opacity-50"
                    style={{ color: 'var(--text-muted)' }}
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span
                    className="font-display truncate text-xs font-extrabold sm:text-sm"
                    style={{ color: 'var(--gold)' }}
                  >
                    المشرف العام
                  </span>
                </>
              )}
            </div>
            <p
              className="truncate text-[11px] leading-tight sm:text-xs"
              style={{ color: 'var(--text-muted)' }}
            >
              {todayDateLabel}
            </p>
          </div>
        </div>

        {/* Sync Status Badge + Live Summary + Actions */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
          {/* Sync Status Badge (clickable to retry when pending or failed) */}
          {isClickableBadge ? (
            <button
              type="button"
              onClick={onRetrySync}
              role="status"
              aria-live="polite"
              title="اضغط لإعادة محاولة المزامنة الآن"
              className="flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition-transform active:scale-95 sm:text-xs whitespace-nowrap"
              style={{
                backgroundColor: badgeTone.backgroundColor,
                borderColor: badgeTone.borderColor,
                color: badgeTone.color,
              }}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`}
              />
              <span className="font-display">{badgeLabel}</span>
            </button>
          ) : (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold sm:text-xs whitespace-nowrap"
              style={{
                backgroundColor: badgeTone.backgroundColor,
                borderColor: badgeTone.borderColor,
                color: badgeTone.color,
              }}
            >
              {isSyncing ? (
                <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: badgeTone.dotColor }}
                />
              )}
              <span className="font-display">{badgeLabel}</span>
            </div>
          )}

          {/* Live Today Summary (only when inside a mosque) */}
          {!isSuperAdminDashboard && (
            <div
              className="hidden items-center gap-1.5 rounded-xl border px-2.5 py-1.5 md:flex"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <span
                className="font-display text-xs font-semibold"
                style={{ color: 'var(--text-muted)' }}
              >
                حاضر اليوم:
              </span>
              <span
                className="font-display tabular-nums text-xs font-bold whitespace-nowrap"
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
          )}

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
            aria-label={theme === 'dark' ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
            className="flex h-10 w-10 items-center justify-center rounded-xl border transition-transform active:scale-95"
            style={{
              backgroundColor: 'var(--card-elevated)',
              borderColor: 'var(--border-subtle)',
              color: theme === 'dark' ? '#F5C249' : '#102A52',
            }}
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {/* Settings, Reports & Backup Trigger (inside a mosque) */}
          {onOpenSettings && !isSuperAdminDashboard && (
            <button
              type="button"
              onClick={onOpenSettings}
              title="الإعدادات والتقارير والنسخ الاحتياطي"
              aria-label="الإعدادات والتقارير والنسخ الاحتياطي"
              className="flex h-10 items-center gap-1.5 rounded-xl border px-2.5 transition-transform active:scale-95 sm:px-3"
              style={{
                backgroundColor: 'var(--gold-container)',
                borderColor: 'var(--border)',
                color: 'var(--on-gold-container)',
              }}
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0" />
              <span className="font-display hidden text-xs font-bold whitespace-nowrap lg:inline">
                التقارير والبيانات
              </span>
            </button>
          )}

          {/* Sign Out Button */}
          <button
            type="button"
            onClick={onSignOut}
            title="تسجيل الخروج"
            aria-label="تسجيل الخروج"
            className="flex h-10 items-center gap-1.5 rounded-xl border px-2.5 transition-transform active:scale-95 sm:px-3"
            style={{
              backgroundColor: 'var(--absent-bg)',
              borderColor: 'transparent',
              color: 'var(--absent)',
            }}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span className="font-display hidden text-xs font-bold whitespace-nowrap xl:inline">
              خروج
            </span>
          </button>
        </div>
      </div>
    </header>
  );
};
