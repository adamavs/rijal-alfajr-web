import React, { useState } from 'react';
import {
  Clock,
  Globe,
  Loader2,
  LogOut,
  Monitor,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { DeviceDoc, MosqueDoc } from '../types';
import { isDeviceMobile } from '../utils/deviceInfo';

interface MosqueDevicesModalProps {
  mosque: MosqueDoc | null;
  devices: DeviceDoc[];
  onClose: () => void;
  onForceLogout: (mosqueId: string, device: DeviceDoc) => Promise<void>;
  onDeleteDevice: (mosqueId: string, device: DeviceDoc) => Promise<void>;
}

function formatArabicDateTime(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    const dt = new Date(ms);
    const now = new Date();
    const isSameDay =
      dt.getFullYear() === now.getFullYear() &&
      dt.getMonth() === now.getMonth() &&
      dt.getDate() === now.getDate();

    const hours = dt.getHours();
    const minutes = String(dt.getMinutes()).padStart(2, '0');
    const period = hours >= 12 ? 'م' : 'ص';
    const hour12 = hours % 12 === 0 ? 12 : hours % 12;

    if (isSameDay) {
      return `اليوم ${hour12}:${minutes} ${period}`;
    }
    const day = dt.getDate();
    const month = dt.getMonth() + 1;
    const year = dt.getFullYear();
    return `${day}/${month}/${year} · ${hour12}:${minutes} ${period}`;
  } catch {
    return '—';
  }
}

export const MosqueDevicesModal: React.FC<MosqueDevicesModalProps> = ({
  mosque,
  devices,
  onClose,
  onForceLogout,
  onDeleteDevice,
}) => {
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);

  if (!mosque) return null;

  const activeCount = devices.filter((d) => d.status === 'active').length;

  const handleForceLogout = async (device: DeviceDoc) => {
    setBusyDeviceId(`kick:${device.deviceId}`);
    try {
      await onForceLogout(mosque.id, device);
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleDelete = async (device: DeviceDoc) => {
    setBusyDeviceId(`del:${device.deviceId}`);
    try {
      await onDeleteDevice(mosque.id, device);
    } finally {
      setBusyDeviceId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mosque-devices-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border shadow-2xl sm:rounded-3xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-slate-500/30 sm:hidden" />

        {/* Header */}
        <div
          className="flex items-center justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--gold-container)',
                color: 'var(--gold)',
              }}
            >
              <Smartphone className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h3
                id="mosque-devices-modal-title"
                className="font-display truncate text-base font-extrabold sm:text-lg"
                style={{ color: 'var(--text)' }}
              >
                الأجهزة المسجّلة — {mosque.name}
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                نشط حالياً:{' '}
                <strong
                  className="font-display tabular-nums"
                  style={{ color: 'var(--present)' }}
                >
                  {activeCount}
                </strong>{' '}
                · إجمالي الأجهزة المسجّلة:{' '}
                <strong className="font-display tabular-nums" style={{ color: 'var(--text)' }}>
                  {devices.length}
                </strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors"
            style={{
              backgroundColor: 'var(--card-elevated)',
              color: 'var(--text-muted)',
            }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Devices List */}
        <div className="fajr-scroll flex-1 space-y-3 overflow-y-auto p-5">
          {devices.length === 0 ? (
            <div
              className="rounded-2xl border p-8 text-center"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <Smartphone
                className="mx-auto h-10 w-10 opacity-60"
                style={{ color: 'var(--text-muted)' }}
              />
              <p className="font-display mt-3 text-sm font-bold" style={{ color: 'var(--text)' }}>
                لا توجد أجهزة مسجّلة لهذا المسجد بعد
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                سيتم تسجيل جهاز مشرف المسجد تلقائياً بمجرد دخوله إلى التطبيق.
              </p>
            </div>
          ) : (
            devices.map((device) => {
              const mobile = isDeviceMobile(device.deviceName, device.os);
              const isActive = device.status === 'active';
              const pendingKick = isActive && device.forceLogout;
              const isKicking = busyDeviceId === `kick:${device.deviceId}`;
              const isDeleting = busyDeviceId === `del:${device.deviceId}`;

              return (
                <article
                  key={device.deviceId}
                  className="rounded-2xl border p-4 transition-colors"
                  style={{
                    backgroundColor: 'var(--card-elevated)',
                    borderColor: isActive ? 'var(--border)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    {/* Device Icon + Title + OS/Browser */}
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                        style={{
                          backgroundColor: isActive
                            ? 'var(--present-bg)'
                            : 'var(--surface)',
                          color: isActive ? 'var(--present)' : 'var(--text-muted)',
                        }}
                      >
                        {mobile ? (
                          <Smartphone className="h-5 w-5" />
                        ) : (
                          <Monitor className="h-5 w-5" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4
                            className="font-display truncate text-sm font-extrabold sm:text-base"
                            style={{ color: 'var(--text)' }}
                            title={device.deviceName}
                          >
                            {device.deviceName}
                          </h4>

                          {/* Status Indicator */}
                          <span
                            className="font-display text-[11px] font-extrabold whitespace-nowrap"
                            style={{
                              color: pendingKick
                                ? 'var(--excused)'
                                : isActive
                                ? 'var(--present)'
                                : 'var(--text-muted)',
                            }}
                          >
                            {pendingKick
                              ? '· بانتظار إنهاء الجلسة'
                              : isActive
                              ? '· نشط'
                              : '· مسجّل خروج'}
                          </span>
                        </div>

                        {/* OS / Browser / PWA / Screen Metadata */}
                        <div
                          className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <span dir="ltr">{device.os}</span>
                          <span aria-hidden="true">·</span>
                          <span>{device.browser}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className="font-display inline-flex items-center gap-1 font-bold"
                            style={{
                              color: device.isPwa ? 'var(--gold)' : 'var(--secondary)',
                            }}
                          >
                            {device.isPwa ? (
                              <>
                                <Smartphone className="h-3 w-3" />
                                <span>تطبيق مثبّت</span>
                              </>
                            ) : (
                              <>
                                <Globe className="h-3 w-3" />
                                <span>متصفح</span>
                              </>
                            )}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums" dir="ltr">
                            {device.screen}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex shrink-0 items-center gap-1.5">
                      {isActive && (
                        <button
                          type="button"
                          disabled={pendingKick || isKicking || isDeleting}
                          onClick={() => handleForceLogout(device)}
                          className="font-display flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-white transition-transform active:scale-95 disabled:opacity-55 whitespace-nowrap"
                          style={{
                            backgroundColor: pendingKick
                              ? 'var(--excused)'
                              : 'var(--absent)',
                          }}
                        >
                          {isKicking ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <LogOut className="h-3.5 w-3.5" />
                          )}
                          <span>{pendingKick ? 'تم الإرسال' : 'إنهاء الجلسة'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isDeleting || isKicking}
                        onClick={() => handleDelete(device)}
                        title="حذف سجل الجهاز من القائمة"
                        aria-label={`حذف سجل ${device.deviceName}`}
                        className="flex h-9 w-9 items-center justify-center rounded-xl border transition-transform active:scale-95 disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {isDeleting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Timestamps Footer */}
                  <div
                    className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-2.5 text-[11px] tabular-nums"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 shrink-0" />
                      <span>أول دخول:</span>
                      <strong style={{ color: 'var(--text)' }}>
                        {formatArabicDateTime(device.firstLoginAt)}
                      </strong>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 shrink-0" />
                      <span>آخر ظهور:</span>
                      <strong style={{ color: 'var(--text)' }}>
                        {formatArabicDateTime(device.lastActiveAt)}
                      </strong>
                    </span>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
