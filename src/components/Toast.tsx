import React from 'react';
import { AlertCircle, CheckCircle2, Info, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'error' | 'info';
}

interface ToastProps {
  toast: ToastMessage | null;
}

export const Toast: React.FC<ToastProps> = ({ toast }) => {
  const isOnline = useOnlineStatus();

  return (
    <>
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-20 left-4 z-50 flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold shadow-lg min-[700px]:bottom-5"
          style={{
            backgroundColor: 'var(--excused-bg)',
            borderColor: 'var(--excused)',
            color: 'var(--excused)',
          }}
        >
          <WifiOff className="h-4 w-4 shrink-0" />
          <span className="font-display">وضع عدم الاتصال — يتم الحفظ محلياً على جهازك</span>
        </div>
      )}

      {toast && (
        <div
          key={toast.id}
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-2.5 rounded-2xl border px-4 py-3 shadow-xl transition-all min-[700px]:bottom-6"
          style={{
            backgroundColor:
              toast.tone === 'error'
                ? 'var(--absent-bg)'
                : toast.tone === 'success'
                ? 'var(--present-bg)'
                : 'var(--card-elevated)',
            borderColor:
              toast.tone === 'error'
                ? 'var(--absent)'
                : toast.tone === 'success'
                ? 'var(--present)'
                : 'var(--border)',
            color:
              toast.tone === 'error'
                ? 'var(--absent)'
                : toast.tone === 'success'
                ? 'var(--present)'
                : 'var(--text)',
          }}
        >
          {toast.tone === 'success' && <CheckCircle2 className="h-5 w-5 shrink-0" />}
          {toast.tone === 'error' && <AlertCircle className="h-5 w-5 shrink-0" />}
          {toast.tone === 'info' && <Info className="h-5 w-5 shrink-0" />}
          <span className="font-display text-sm font-bold leading-snug">{toast.text}</span>
        </div>
      )}
    </>
  );
};
