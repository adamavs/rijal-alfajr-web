import React, { useState } from 'react';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { AlertTriangle, Eye, EyeOff, Loader2, Lock, Mail, Moon, Sun } from 'lucide-react';
import { auth } from '../firebase';
import { ThemeMode } from '../types';
import { markFreshLoginFlag } from '../utils/deviceInfo';
import { FajrCrescentIcon } from './FajrCrescentIcon';

interface LoginViewProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  forcedLogoutNotice?: string | null;
  onClearNotice?: () => void;
}

function mapFirebaseAuthError(code: string): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
    case 'auth/invalid-email':
      return 'صيغة البريد الإلكتروني غير صحيحة.';
    case 'auth/user-disabled':
      return 'تم تعطيل هذا الحساب، يرجى مراجعة المشرف العام.';
    case 'auth/too-many-requests':
      return 'محاولات دخول متكررة، يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.';
    case 'auth/network-request-failed':
      return 'تعذّر الاتصال بالشبكة، يرجى التحقق من اتصال الإنترنت عند تسجيل الدخول لأول مرة.';
    default:
      return 'تعذّر تسجيل الدخول، يرجى التحقق من البيانات والمحاولة مرة أخرى.';
  }
}

export const LoginView: React.FC<LoginViewProps> = ({
  theme,
  onToggleTheme,
  forcedLogoutNotice,
  onClearNotice,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setError('يرجى إدخال البريد الإلكتروني وكلمة المرور.');
      return;
    }

    setError('');
    onClearNotice?.();
    setIsSubmitting(true);
    try {
      markFreshLoginFlag();
      await signInWithEmailAndPassword(auth, trimmedEmail, password);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      setError(mapFirebaseAuthError(code));
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="relative flex min-h-dvh flex-col items-center justify-center px-4 py-10 transition-colors duration-200"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
    >
      {/* Top-Left Theme Toggle */}
      <button
        type="button"
        onClick={onToggleTheme}
        title={theme === 'dark' ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
        aria-label={theme === 'dark' ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
        className="fixed top-4 left-4 z-20 flex h-11 w-11 items-center justify-center rounded-xl border transition-transform active:scale-95"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border-subtle)',
          color: theme === 'dark' ? '#F5C249' : '#102A52',
        }}
      >
        {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
      </button>

      <div
        className="w-full max-w-md overflow-hidden rounded-3xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        {/* Dawn Gradient Brand Header */}
        <div className="fajr-banner-gradient relative overflow-hidden px-6 py-8 text-center text-white">
          <svg
            className="pointer-events-none absolute -bottom-2 -left-4 h-28 w-44 opacity-[0.14]"
            viewBox="0 0 240 160"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M20 160V116C20 82 54 60 88 48C122 60 156 82 156 116V160H20Z"
              fill="#FFE199"
            />
            <rect x="174" y="72" width="16" height="88" fill="#FFE199" />
            <path d="M174 72L182 52L190 72H174Z" fill="#FFE199" />
          </svg>

          <div className="relative z-10 flex flex-col items-center">
            <div
              className="flex h-16 w-16 items-center justify-center rounded-2xl border shadow-lg"
              style={{
                background: 'linear-gradient(135deg, #0B1C38 0%, #163761 100%)',
                borderColor: 'rgba(245, 194, 73, 0.45)',
              }}
            >
              <FajrCrescentIcon className="h-10 w-10" />
            </div>
            <h1 className="font-display mt-4 text-2xl font-extrabold text-white">
              رجال الفجر
            </h1>
            <p className="mt-1 text-sm text-[#FFE199]">
              منظومة متابعة حضور صلاة الفجر للمساجد
            </p>
          </div>
        </div>

        {/* Login Form */}
        <form onSubmit={handleSubmit} className="space-y-4 p-6 sm:p-7">
          {forcedLogoutNotice && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs font-bold leading-relaxed"
              style={{
                backgroundColor: 'var(--excused-bg)',
                borderColor: 'var(--excused)',
                color: 'var(--excused)',
              }}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{forcedLogoutNotice}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="login-email"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              البريد الإلكتروني
            </label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                id="login-email"
                type="email"
                dir="ltr"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError('');
                }}
                className="h-12 w-full rounded-xl border pr-10 pl-3.5 text-right text-sm outline-none transition-colors focus:ring-2"
                style={{
                  backgroundColor: 'var(--card-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="font-display mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text)' }}
            >
              كلمة المرور
            </label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                className="h-12 w-full rounded-xl border pr-10 pl-11 text-right text-sm outline-none transition-colors focus:ring-2"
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

          <button
            type="submit"
            disabled={isSubmitting}
            className="font-display mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#F5C249] text-sm font-extrabold text-[#0B182E] shadow-md transition-transform hover:brightness-105 active:scale-[0.98] disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>جاري تسجيل الدخول...</span>
              </>
            ) : (
              <span>تسجيل الدخول</span>
            )}
          </button>

          <p
            className="pt-2 text-center text-xs leading-relaxed"
            style={{ color: 'var(--text-muted)' }}
          >
            يعمل التطبيق تلقائياً بدون إنترنت بعد تسجيل الدخول ومزامنة بيانات المسجد.
          </p>
        </form>
      </div>
    </div>
  );
};
