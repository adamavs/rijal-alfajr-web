import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Loader2, Pencil, X } from 'lucide-react';
import {
  createSupervisorAuthAccount,
  deleteSupervisorAuthAccount,
  updateSupervisorAuthPassword,
} from '../firebase';
import { updateMosqueDocument } from '../services/firestoreService';
import { MosqueDoc } from '../types';

interface EditMosqueModalProps {
  mosque: MosqueDoc | null;
  onClose: () => void;
  onSaved: (updatedName: string) => void;
}

function mapEditAuthError(code: string): string {
  switch (code) {
    case 'auth/email-already-in-use':
      return 'هذا البريد الإلكتروني مستخدم مسبقاً لحساب آخر.';
    case 'auth/invalid-email':
      return 'صيغة البريد الإلكتروني غير صحيحة.';
    case 'auth/weak-password':
      return 'كلمة المرور ضعيفة، يجب أن تكون 6 أحرف على الأقل.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'تعذّر التحقق من كلمة السر القديمة في نظام الدخول. يمكنك تفعيل خيار «حفظ كلمة السر الحالية فقط للعرض» أو تغيير البريد الإلكتروني.';
    case 'auth/network-request-failed':
      return 'يتطلب تعديل البريد الإلكتروني أو كلمة المرور في نظام الدخول اتصالاً بالإنترنت.';
    case 'auth/requires-recent-login':
      return 'يرجى إعادة المحاولة مرة أخرى لتحديث كلمة المرور.';
    default:
      return 'تعذّر حفظ التعديلات في نظام الدخول، يرجى التحقق من البيانات والمحاولة مرة أخرى.';
  }
}

export const EditMosqueModal: React.FC<EditMosqueModalProps> = ({
  mosque,
  onClose,
  onSaved,
}) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [saveForDisplayOnly, setSaveForDisplayOnly] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (mosque) {
      setName(mosque.name);
      setEmail(mosque.supervisorEmail);
      setPassword(mosque.supervisorPassword ?? '');
      // For legacy mosques without a stored password, default to saving for display only
      setSaveForDisplayOnly(!mosque.supervisorPassword);
      setShowPassword(false);
      setError('');
      setIsSubmitting(false);
    }
  }, [mosque]);

  if (!mosque) return null;

  const oldEmail = mosque.supervisorEmail.trim().toLowerCase();
  const oldPassword = mosque.supervisorPassword ?? '';
  const hasStoredPassword = oldPassword.length > 0;
  const emailChanged = email.trim().toLowerCase() !== oldEmail;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const newPassword = password;

    if (!trimmedName) {
      setError('يرجى إدخال اسم المسجد.');
      return;
    }
    if (!normalizedEmail) {
      setError('يرجى إدخال البريد الإلكتروني لمشرف المسجد.');
      return;
    }

    const passwordChanged = newPassword !== oldPassword;
    const needsEmailMigration = normalizedEmail !== oldEmail;
    const needsAuthPasswordUpdate =
      !needsEmailMigration && passwordChanged && !saveForDisplayOnly;

    if (needsEmailMigration || needsAuthPasswordUpdate) {
      if (newPassword.length < 6) {
        setError('يجب أن تكون كلمة المرور 6 أحرف على الأقل.');
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setError('يتطلب تغيير البريد الإلكتروني أو كلمة المرور اتصالاً بالإنترنت.');
        return;
      }
    }

    if (needsAuthPasswordUpdate && !hasStoredPassword) {
      setError(
        'لا توجد كلمة سر قديمة محفوظة لتحديثها في نظام الدخول. فعّل خيار «حفظ كلمة السر الحالية فقط للعرض» لحفظ الكلمة الحالية، أو غيّر البريد الإلكتروني لإنشاء حساب جديد.'
      );
      return;
    }

    setError('');
    setIsSubmitting(true);

    try {
      // 1. Update mosque name immediately in Firestore
      if (trimmedName !== mosque.name) {
        await updateMosqueDocument(mosque.id, { name: trimmedName });
      }

      // 2. Handle Email Change: create new Auth account via Secondary app, attempt to delete old one
      if (needsEmailMigration) {
        await createSupervisorAuthAccount(normalizedEmail, newPassword);
        if (hasStoredPassword) {
          await deleteSupervisorAuthAccount(oldEmail, oldPassword);
        }
        await updateMosqueDocument(mosque.id, {
          name: trimmedName,
          supervisorEmail: normalizedEmail,
          supervisorPassword: newPassword,
        });
      }
      // 3. Handle Password Change in Firebase Auth (when old password is saved and not display-only)
      else if (needsAuthPasswordUpdate) {
        await updateSupervisorAuthPassword(oldEmail, oldPassword, newPassword);
        await updateMosqueDocument(mosque.id, {
          name: trimmedName,
          supervisorPassword: newPassword,
        });
      }
      // 4. Display-only password save (or name-only update)
      else if (saveForDisplayOnly && passwordChanged) {
        await updateMosqueDocument(mosque.id, {
          name: trimmedName,
          supervisorPassword: newPassword,
        });
      } else if (trimmedName === mosque.name) {
        // Ensure Firestore write completes even if nothing else changed
        await updateMosqueDocument(mosque.id, { name: trimmedName });
      }

      onSaved(trimmedName);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      setError(mapEditAuthError(code));
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-mosque-modal-title"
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
              <Pencil className="h-5 w-5" />
            </span>
            <h3
              id="edit-mosque-modal-title"
              className="font-display text-lg font-extrabold"
              style={{ color: 'var(--text)' }}
            >
              تعديل بيانات المسجد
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
              htmlFor="edit-mosque-name"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              اسم المسجد *
            </label>
            <input
              id="edit-mosque-name"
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
              htmlFor="edit-mosque-email"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              بريد الدخول لمشرف المسجد *
            </label>
            <input
              id="edit-mosque-email"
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
              htmlFor="edit-mosque-password"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              كلمة المرور {emailChanged ? '*' : ''}
            </label>
            <div className="relative">
              <input
                id="edit-mosque-password"
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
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

          {/* Display-only save option when email hasn't changed */}
          {!emailChanged && (
            <label
              className="flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--card-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              <input
                type="checkbox"
                checked={saveForDisplayOnly}
                onChange={(e) => {
                  setSaveForDisplayOnly(e.target.checked);
                  if (error) setError('');
                }}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#F5C249]"
              />
              <span>
                <strong className="font-display block text-xs" style={{ color: 'var(--text)' }}>
                  حفظ كلمة السر الحالية فقط للعرض
                </strong>
                يحفظ الكلمة في بطاقة المسجد للعرض والنسخ دون تعديلها في نظام المصادقة.
              </span>
            </label>
          )}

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
                  <span>جاري الحفظ...</span>
                </>
              ) : (
                <span>حفظ التعديلات</span>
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
