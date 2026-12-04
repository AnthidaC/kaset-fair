import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  History,
  KeyRound,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UserCog,
  UserPlus,
} from 'lucide-react';
import type { AuditLogEntry, AuthUserInfo, UserRole } from '../types';
import { withUrlBase } from '../utils/urlBase';

const ROLE_LABELS: Record<UserRole, { label: string; badge: string }> = {
  owner: { label: 'เจ้าของร้าน (Owner)', badge: 'bg-amber-100 text-amber-900 border-amber-200' },
  staff: { label: 'พนักงานขาย/ออกแบบ (Staff)', badge: 'bg-sky-100 text-sky-900 border-sky-200' },
  operator: { label: 'ช่างยิงเลเซอร์ (Operator)', badge: 'bg-stone-200 text-stone-800 border-stone-300' },
};

interface UserManagementPanelProps {
  currentUser: AuthUserInfo;
  onShowToast: (msg: string) => void;
  onRefreshAuth: () => Promise<void>;
}

export function UserManagementPanel({
  currentUser,
  onShowToast,
  onRefreshAuth,
}: UserManagementPanelProps) {
  const [users, setUsers] = useState<AuthUserInfo[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // New user form
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('staff');
  const [newPassword, setNewPassword] = useState('');
  const [newPin, setNewPin] = useState('');

  // Own password change
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmNextPassword, setConfirmNextPassword] = useState('');

  // Inline password/PIN reset for target user
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editPassword, setEditPassword] = useState('');
  const [editPin, setEditPin] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, lRes] = await Promise.all([
        fetch(withUrlBase('/api/admin/users'), { credentials: 'same-origin' }),
        fetch(withUrlBase('/api/admin/audit-logs?limit=50'), { credentials: 'same-origin' }),
      ]);
      if (uRes.ok) {
        const uData = (await uRes.json()) as { users?: AuthUserInfo[] };
        if (uData.users) setUsers(uData.users);
      }
      if (lRes.ok) {
        const lData = (await lRes.json()) as { logs?: AuditLogEntry[] };
        if (lData.logs) setLogs(lData.logs);
      }
    } catch {
      onShowToast('โหลดข้อมูลผู้ใช้งานไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }, [onShowToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(withUrlBase('/api/admin/users'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          username: newUsername.trim(),
          displayName: newDisplayName.trim(),
          role: newRole,
          password: newPassword,
          pin: newPin.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error || 'สร้างผู้ใช้ไม่สำเร็จ');
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      setNewPin('');
      onShowToast('เพิ่มบัญชีพนักงานเรียบร้อยแล้ว');
      await loadData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'สร้างผู้ใช้ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (user: AuthUserInfo) => {
    setBusy(true);
    try {
      const res = await fetch(withUrlBase(`/api/admin/users/${encodeURIComponent(user.id)}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ active: !user.active }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'อัปเดตสถานะไม่สำเร็จ');
      onShowToast(`${user.active ? 'ระงับบัญชี' : 'เปิดใช้งานบัญชี'} ${user.username} แล้ว`);
      await loadData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'อัปเดตสถานะไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (user: AuthUserInfo, role: UserRole) => {
    setBusy(true);
    try {
      const res = await fetch(withUrlBase(`/api/admin/users/${encodeURIComponent(user.id)}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ role }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'เปลี่ยนสิทธิ์ไม่สำเร็จ');
      onShowToast(`อัปเดตสิทธิ์ของ ${user.username} แล้ว`);
      await loadData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'เปลี่ยนสิทธิ์ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveUserCredentials = async (userId: string, clearPin = false) => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = {};
      if (editPassword.trim()) body.password = editPassword;
      if (clearPin) body.clearPin = true;
      else if (editPin.trim()) body.pin = editPin.trim();
      const res = await fetch(withUrlBase(`/api/admin/users/${encodeURIComponent(userId)}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'อัปเดตรหัสไม่สำเร็จ');
      setEditingUserId(null);
      setEditPassword('');
      setEditPin('');
      onShowToast('อัปเดตรหัสผ่าน / PIN เรียบร้อยแล้ว');
      await loadData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'อัปเดตรหัสไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUser = async (user: AuthUserInfo) => {
    if (!window.confirm(`ยืนยันลบบัญชี "${user.username}" (${user.displayName}) ?`)) return;
    setBusy(true);
    try {
      const res = await fetch(withUrlBase(`/api/admin/users/${encodeURIComponent(user.id)}`), {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'ลบบัญชีไม่สำเร็จ');
      onShowToast(`ลบบัญชี ${user.username} แล้ว`);
      await loadData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'ลบบัญชีไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nextPassword !== confirmNextPassword) {
      onShowToast('รหัสผ่านใหม่และการยืนยันไม่ตรงกัน');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(withUrlBase('/api/auth/change-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          currentPassword,
          newPassword: nextPassword,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'เปลี่ยนรหัสผ่านไม่สำเร็จ');
      setCurrentPassword('');
      setNextPassword('');
      setConfirmNextPassword('');
      onShowToast('เปลี่ยนรหัสผ่านสำเร็จ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
      await onRefreshAuth();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'เปลี่ยนรหัสผ่านไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleLogoutAllDevices = async () => {
    if (!window.confirm('ต้องการออกจากระบบในทุกอุปกรณ์ที่ล็อกอินด้วยบัญชีนี้หรือไม่?')) return;
    await fetch(withUrlBase('/api/auth/logout-all'), {
      method: 'POST',
      credentials: 'same-origin',
    });
    await onRefreshAuth();
  };

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-amber-700" />
          <h3 className="text-sm font-bold text-stone-900">
            ความปลอดภัย, บัญชีพนักงาน (RBAC) & บันทึกการใช้งาน
          </h3>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          รีเฟรช
        </button>
      </div>

      {/* Users Table + Add User */}
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-3 lg:col-span-3">
          <h4 className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
            <UserCog className="h-3.5 w-3.5 text-stone-600" />
            รายชื่อผู้ใช้งานระบบ ({users.length} บัญชี)
          </h4>
          <div className="space-y-2">
            {users.map((u) => {
              const roleMeta = ROLE_LABELS[u.role];
              const isSelf = u.id === currentUser.id;
              const isEditing = editingUserId === u.id;
              return (
                <div
                  key={u.id}
                  className={`rounded-xl border p-3 ${
                    u.active ? 'border-stone-200 bg-stone-50/60' : 'border-stone-200 bg-stone-100/70 opacity-70'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-stone-900">{u.displayName}</span>
                        <span className="font-mono text-[11px] text-stone-500">@{u.username}</span>
                        {isSelf && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            กำลังใช้งาน
                          </span>
                        )}
                        {u.hasPin && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900 border border-amber-200">
                            <KeyRound className="h-2.5 w-2.5" />
                            PIN
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[10px] text-stone-500">
                        เข้าใช้ล่าสุด: {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('th-TH') : 'ยังไม่เคยเข้าใช้'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={u.role}
                        disabled={busy}
                        onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                        className={`rounded-lg border px-2 py-1 text-[11px] font-semibold outline-none ${roleMeta.badge}`}
                      >
                        <option value="owner">เจ้าของร้าน (Owner)</option>
                        <option value="staff">พนักงาน (Staff)</option>
                        <option value="operator">ช่างเลเซอร์ (Operator)</option>
                      </select>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setEditingUserId(isEditing ? null : u.id);
                          setEditPassword('');
                          setEditPin('');
                        }}
                        className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
                      >
                        ตั้งรหัส/PIN
                      </button>

                      <button
                        type="button"
                        disabled={busy || isSelf}
                        onClick={() => handleToggleActive(u)}
                        className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                      >
                        {u.active ? 'ระงับ' : 'เปิดใช้'}
                      </button>

                      {!isSelf && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDeleteUser(u)}
                          className="rounded-lg p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                          title="ลบบัญชี"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-2.5 flex flex-wrap items-end gap-2 border-t border-stone-200 pt-2.5">
                      <div>
                        <label className="block text-[10px] font-semibold text-stone-600">รหัสผ่านใหม่ (เว้นว่างถ้าไม่เปลี่ยน)</label>
                        <input
                          type="password"
                          value={editPassword}
                          onChange={(e) => setEditPassword(e.target.value)}
                          placeholder="อย่างน้อย 6 ตัว"
                          className="mt-0.5 w-40 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-stone-600">PIN ใหม่ (4-6 หลัก)</label>
                        <input
                          type="password"
                          inputMode="numeric"
                          maxLength={6}
                          value={editPin}
                          onChange={(e) => setEditPin(e.target.value.replace(/\D/g, ''))}
                          placeholder="เช่น 1234"
                          className="mt-0.5 w-28 rounded-lg border border-stone-300 bg-white px-2 py-1 font-mono text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={busy || (!editPassword.trim() && !editPin.trim())}
                        onClick={() => handleSaveUserCredentials(u.id, false)}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800 disabled:opacity-50"
                      >
                        <Check className="h-3 w-3" />
                        บันทึก
                      </button>
                      {u.hasPin && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSaveUserCredentials(u.id, true)}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          ล้าง PIN
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Add New User Form */}
        <form onSubmit={handleCreateUser} className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50 p-4 lg:col-span-2">
          <h4 className="flex items-center gap-1.5 text-xs font-bold text-stone-900">
            <UserPlus className="h-3.5 w-3.5 text-amber-700" />
            เพิ่มบัญชีพนักงานใหม่
          </h4>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-stone-600">Username</label>
              <input
                type="text"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="staff01"
                className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-stone-600">ชื่อที่แสดง</label>
              <input
                type="text"
                required
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="น้องบิว หน้าร้าน"
                className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-stone-600">สิทธิ์การใช้งาน</label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="staff">พนักงาน (รับออเดอร์, ออกแบบ, แบนเนอร์)</option>
              <option value="operator">ช่างเลเซอร์ (หน้า Jig, เปลี่ยนสถานะงาน)</option>
              <option value="owner">เจ้าของร้าน (ทุกสิทธิ์ + ตั้งค่าระบบ)</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-stone-600">รหัสผ่าน</label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="6+ ตัวอักษร"
                className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-stone-600">PIN ด่วน (ถ้ามี)</label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                placeholder="4-6 หลัก"
                className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-xs"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-700 px-3 py-2 text-xs font-bold text-white hover:bg-amber-800 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            สร้างบัญชีผู้ใช้
          </button>
        </form>
      </div>

      {/* Own Password & Session Control */}
      <div className="mt-5 grid gap-5 border-t border-stone-100 pt-5 lg:grid-cols-2">
        <form onSubmit={handleChangeOwnPassword} className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-stone-900">เปลี่ยนรหัสผ่านบัญชีตัวเอง (@{currentUser.username})</h4>
            <button
              type="button"
              onClick={handleLogoutAllDevices}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
            >
              <LogOut className="h-3 w-3" />
              ออกจากทุกอุปกรณ์
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="รหัสผ่านเดิม"
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              type="password"
              required
              minLength={6}
              value={nextPassword}
              onChange={(e) => setNextPassword(e.target.value)}
              placeholder="รหัสผ่านใหม่ (6+)"
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              type="password"
              required
              minLength={6}
              value={confirmNextPassword}
              onChange={(e) => setConfirmNextPassword(e.target.value)}
              placeholder="ยืนยันรหัสใหม่"
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-stone-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-900 disabled:opacity-50"
          >
            อัปเดตรหัสผ่านของฉัน
          </button>
        </form>

        {/* Audit Log Viewer */}
        <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
          <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-stone-900">
            <History className="h-3.5 w-3.5 text-stone-600" />
            ประวัติความปลอดภัยล่าสุด (Audit Log)
          </h4>
          <div className="max-h-40 space-y-1 overflow-y-auto pr-1 text-[11px]">
            {logs.length === 0 ? (
              <p className="text-stone-400">ยังไม่มีบันทึกกิจกรรม</p>
            ) : (
              logs.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-amber-900">{entry.action}</span>
                    <span className="mx-1.5 text-stone-400">•</span>
                    <span className="font-semibold text-stone-800">@{entry.actorUsername}</span>
                    {entry.target && <span className="text-stone-500"> → {entry.target}</span>}
                    {entry.detail && <span className="ml-1 text-stone-400">({entry.detail})</span>}
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-stone-400">
                    {new Date(entry.at).toLocaleString('th-TH')}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
