import React from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  isLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmLabel,
  isLoading = false,
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={() => !isLoading && onCancel()}
    >
      <div
        className="w-full max-w-sm rounded-3xl border p-6 shadow-2xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
            style={{
              backgroundColor: 'var(--absent-bg)',
              color: 'var(--absent)',
            }}
          >
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h3
              id="confirm-dialog-title"
              className="font-display text-base font-extrabold"
              style={{ color: 'var(--text)' }}
            >
              {title}
            </h3>
            <p
              className="mt-1.5 text-sm leading-relaxed"
              style={{ color: 'var(--text-muted)' }}
            >
              {message}
            </p>
          </div>
        </div>

        <div className="mt-6 flex items-center gap-2.5">
          <button
            type="button"
            disabled={isLoading}
            onClick={onConfirm}
            className="font-display flex h-11 flex-1 items-center justify-center gap-2 rounded-xl text-sm font-extrabold text-white transition-transform active:scale-[0.98] disabled:opacity-65"
            style={{ backgroundColor: 'var(--absent)' }}
          >
            {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{confirmLabel}</span>
          </button>

          <button
            type="button"
            disabled={isLoading}
            onClick={onCancel}
            className="font-display h-11 flex-1 rounded-xl border text-sm font-bold disabled:opacity-50"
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
