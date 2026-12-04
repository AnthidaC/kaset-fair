import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Flame, KeyRound, Loader2, Lock, ShieldCheck, Store, Terminal, UserCheck } from 'lucide-react';
import type { AuthStatusResponse, AuthUserInfo } from '../types';
import { withUrlBase } from '../utils/urlBase';

export const AUTH_EXPIRED_EVENT = 'woodlaser:auth-expired';

export function emitAuthExpired(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
  }
}

interface AuthGateRenderProps {
  currentUser: AuthUserInfo;
  onLogout: () => Promise<void>;
  onRefreshAuth: () => Promise<void>;
}

interface AuthGateProps {
  children: (props: AuthGateRenderProps) => ReactNode;
}

export function AuthGate({ children }: AuthGateProps) {
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Setup Wizard fields
  const [setupCode, setSetupCode] = useState('');
  const [setupUsername, setSetupUsername] = useState('admin');
  const [setupDisplayName, setSetupDisplayName] = useState('เจ้าของร้าน');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [setupPin, setSetupPin] = useState('');

  // Login fields
  const [loginMode, setLoginMode] = useState<'password' | 'pin'>('password');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');

  const refreshAuth = useCallback(async () => {
    try {
      const res = await fetch(withUrlBase('/api/auth/status'), { credentials: 'same-origin' });
      const data = (await res.json()) as AuthStatusResponse;
      setStatus(data);
      if (!data.hasPinUsers && loginMode === 'pin') {
        setLoginMode('password');
      }
    } catch {
      setError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบว่าโปรแกรมทำงานอยู่');
    } finally {
      setLoading(false);
    }
  }, [loginMode]);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    const handler = () => {
      setStatus((prev) => (prev ? { ...prev, authenticated: false, user: null } : prev));
      setError('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, handler);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, handler);
  }, []);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setupPassword !== setupConfirmPassword) {
      setError('รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน');
      return;
    }
    if (setupPin.trim() && !/^\d{4,6}$/.test(setupPin.trim())) {
      setError('PIN ด่วนต้องเป็นตัวเลข 4-6 หลัก');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(withUrlBase('/api/auth/setup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          setupCode: setupCode.trim(),
          username: setupUsername.trim(),
          displayName: setupDisplayName.trim() || 'เจ้าของร้าน',
          password: setupPassword,
          pin: setupPin.trim() || '',
        }),
      });
      const data = (await res.json()) as { ok?: boolean; user?: AuthUserInfo; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || 'ตั้งค่าบัญชีเจ้าของร้านไม่สำเร็จ');
      }
      setStatus({
        initialized: true,
        authenticated: true,
        user: data.user,
        hasPinUsers: Boolean(data.user.hasPin),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ตั้งค่าบัญชีเจ้าของร้านไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload =
        loginMode === 'pin'
          ? { pin: pin.trim() }
          : { username: username.trim(), password };
      const res = await fetch(withUrlBase('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; user?: AuthUserInfo; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || 'เข้าสู่ระบบไม่สำเร็จ');
      }
      setPassword('');
      setPin('');
      await refreshAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = useCallback(async () => {
    try {
      await fetch(withUrlBase('/api/auth/logout'), {
        method: 'POST',
        credentials: 'same-origin',
      });
    } finally {
      setError(null);
      await refreshAuth();
    }
  }, [refreshAuth]);

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-stone-100 text-stone-600">
        <Loader2 className="h-8 w-8 animate-spin text-amber-700" />
        <p className="mt-3 text-sm font-medium">กำลังตรวจสอบสิทธิ์ผู้ดูแลระบบ...</p>
      </div>
    );
  }

  if (status?.authenticated && status.user) {
    return <>{children({ currentUser: status.user, onLogout: handleLogout, onRefreshAuth: refreshAuth })}</>;
  }

  const isFirstRun = status ? !status.initialized : false;

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-stone-100 via-amber-50/40 to-stone-200 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-xl">
        <div className="border-b border-stone-100 bg-stone-900 px-6 py-5 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-600 text-white shadow-sm">
              <Flame className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold leading-tight">WoodLaser Studio</h1>
              <p className="text-xs text-stone-300">
                {isFirstRun ? 'ตั้งค่าบัญชีเจ้าของร้านครั้งแรก' : 'เข้าสู่ระบบหลังร้าน (Admin & Staff)'}
              </p>
            </div>
          </div>
        </div>

        <div className="p-6">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {error}
            </div>
          )}

          {isFirstRun ? (
            <form onSubmit={handleSetupSubmit} className="space-y-3.5">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                <div className="flex items-center gap-1.5 font-bold">
                  <Terminal className="h-4 w-4 text-amber-700" />
                  รหัสยืนยันติดตั้งครั้งแรก (Setup Code)
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-amber-900">
                  ดูรหัส <code className="rounded bg-amber-100 px-1 font-mono font-bold">XXXX-XXXX</code> จากหน้าต่าง Terminal / Log ของเซิร์ฟเวอร์ เพื่อป้องกันบุคคลอื่นแย่งตั้งรหัสแอดมิน
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700">Setup Code</label>
                <input
                  type="text"
                  required
                  value={setupCode}
                  onChange={(e) => setSetupCode(e.target.value)}
                  placeholder="เช่น ABCD-1234"
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-sm uppercase tracking-wider outline-none focus:border-amber-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700">ชื่อผู้ใช้ (Username)</label>
                  <input
                    type="text"
                    required
                    value={setupUsername}
                    onChange={(e) => setSetupUsername(e.target.value)}
                    placeholder="admin"
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700">ชื่อที่แสดง</label>
                  <input
                    type="text"
                    value={setupDisplayName}
                    onChange={(e) => setSetupDisplayName(e.target.value)}
                    placeholder="เจ้าของร้าน"
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700">รหัสผ่าน (อย่างน้อย 6 ตัวอักษร)</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700">ยืนยันรหัสผ่าน</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={setupConfirmPassword}
                  onChange={(e) => setSetupConfirmPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700">
                  PIN ด่วนหน้าร้าน (ไม่บังคับ • ตัวเลข 4-6 หลัก)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={setupPin}
                  onChange={(e) => setSetupPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="เช่น 1234"
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-sm tracking-widest outline-none focus:border-amber-600"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-amber-800 disabled:opacity-60"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                สร้างบัญชีเจ้าของร้านและเข้าใช้งาน
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              {status?.hasPinUsers && (
                <div className="grid grid-cols-2 rounded-xl bg-stone-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMode('password');
                      setError(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
                      loginMode === 'password' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                    }`}
                  >
                    <Lock className="h-3.5 w-3.5" />
                    ชื่อผู้ใช้ & รหัสผ่าน
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMode('pin');
                      setError(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
                      loginMode === 'pin' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                    }`}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    PIN ด่วนหน้าร้าน
                  </button>
                </div>
              )}

              {loginMode === 'pin' && status?.hasPinUsers ? (
                <div>
                  <label className="block text-xs font-semibold text-stone-700">กรอกรหัส PIN (4-6 หลัก)</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    autoFocus
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className="mt-1.5 w-full rounded-xl border border-stone-300 px-4 py-3 text-center font-mono text-2xl tracking-[0.5em] outline-none focus:border-amber-600"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-stone-700">ชื่อผู้ใช้ (Username)</label>
                    <input
                      type="text"
                      required
                      autoFocus
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="admin"
                      className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-stone-700">รหัสผ่าน</label>
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-amber-800 disabled:opacity-60"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserCheck className="h-4 w-4" />}
                เข้าสู่ระบบหลังร้าน
              </button>
            </form>
          )}

          <div className="mt-5 flex items-center justify-between border-t border-stone-100 pt-4 text-xs text-stone-500">
            <span>สำหรับลูกค้าสั่งทำหน้าร้าน:</span>
            <a
              href={withUrlBase('/shop')}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Store className="h-3.5 w-3.5" />
              ไปหน้าลูกค้า (/shop)
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
