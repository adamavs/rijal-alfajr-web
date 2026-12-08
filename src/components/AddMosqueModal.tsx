import React, { useEffect, useState } from 'react';
import { Building2, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { createSupervisorAuthAccount } from '../firebase';
import { createMosqueDocument } from '../services/firestoreService';
import { MosqueDoc } from '../types';

interface AddMosqueModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (mosque: MosqueDoc) => void;
}

function mapCreateAccountError(code: string): string {
  switch (code) {
    case 'auth/email-already-in-use':
      return 'هذا البريد الإلكتروني مستخدم مسبقاً لحساب آخر.';
    case 'auth/invalid-email':
      return 'صيغة البريد الإلكتروني غير صحيحة.';
    case 'auth/weak-password':
      return 'كلمة المرور ضعيفة، يجب أن تكون 6 أحرف على الأقل.';
    case 'auth/network-request-failed':
      return 'يتطلب إنشاء حساب مشرف جديد اتصالاً بالإنترنت.';
    case 'auth/operation-not-allowed':
      return 'يرجى تفعيل تسجيل الدخول بالبريد وكلمة المرور في إعدادات Firebase Authentication.';
    default:
      return 'تعذّر إنشاء المسجد وحساب المشرف، يرجى التحقق من البيانات والمحاولة مرة أخرى.';
  }
}

export const AddMosqueModal: React.FC<AddMosqueModalProps> = ({
  isOpen,
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setName('');
      setEmail('');
      setPassword('');
      setShowPassword(false);
      setError('');
      setIsSubmitting(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (!trimmedName) {
      setError('يرجى إدخال اسم المسجد.');
      return;
    }
    if (!normalizedEmail) {
      setError('يرجى إدخال البريد الإلكتروني لمشرف المسجد.');
      return;
    }
    if (password.length < 6) {
      setError('يجب أن تكون كلمة المرور 6 أحرف على الأقل.');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setError('يتطلب إضافة مسجد جديد وإنشاء حساب المشرف اتصالاً بالإنترنت.');
      return;
    }

    setError('');
    setIsSubmitting(true);

    try {
      // 1. Create supervisor account via temporary Secondary Firebase app
      await createSupervisorAuthAccount(normalizedEmail, password);

      // 2. Create mosque document in Firestore (including supervisorPassword for admin display)
      const createdMosque = await createMosqueDocument(trimmedName, normalizedEmail, password);
      onCreated(createdMosque);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      setError(mapCreateAccountError(code));
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-mosque-modal-title"
      onClick={() => !isSubmitting && onClose()}
    >
      <div
        className="w-full max-w-md rounded-t-3xl border p-6 shadow-2xl sm:rounded-3xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--gold-container)',
                color: 'var(--gold)',
              }}
            >
              <Building2 className="h-5 w-5" />
            </span>
            <h3
              id="add-mosque-modal-title"
              className="font-display text-lg font-extrabold"
              style={{ color: 'var(--text)' }}
            >
              إضافة مسجد جديد
            </h3>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="mosque-name"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              اسم المسجد *
            </label>
            <input
              id="mosque-name"
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              className="h-12 w-full rounded-xl border px-3.5 text-sm outline-none"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>

          <div>
            <label
              htmlFor="mosque-supervisor-email"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              بريد الدخول لمشرف المسجد *
            </label>
            <input
              id="mosque-supervisor-email"
              type="email"
              dir="ltr"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError('');
              }}
              className="h-12 w-full rounded-xl border px-3.5 text-right text-sm outline-none"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
          </div>

          <div>
            <label
              htmlFor="mosque-supervisor-password"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              كلمة المرور *
            </label>
            <div className="relative">
              <input
                id="mosque-supervisor-password"
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
                required
                minLength={6}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                className="h-12 w-full rounded-xl border pr-3.5 pl-11 text-right text-sm outline-none"
                style={{
                  backgroundColor: 'var(--card-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute top-1/2 left-2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg"
                style={{ color: 'var(--text-muted)' }}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border px-3.5 py-2.5 text-xs font-bold leading-relaxed"
              style={{
                backgroundColor: 'var(--absent-bg)',
                borderColor: 'var(--absent)',
                color: 'var(--absent)',
              }}
            >
              {error}
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="font-display flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#F5C249] text-sm font-extrabold text-[#0B182E] transition-transform hover:brightness-105 active:scale-[0.98] disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>جاري الإنشاء...</span>
                </>
              ) : (
                <span>إنشاء المسجد والحساب</span>
              )}
            </button>

            <button
              type="button"
              disabled={isSubmitting}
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
        </form>
      </div>
    </div>
  );
};
