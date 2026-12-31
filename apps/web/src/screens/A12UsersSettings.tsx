import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  Percent,
  Plus,
  QrCode,
  Save,
  Store,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  buildDynamicEmvQris,
  createDemoStaticEmvQris,
  parseAndValidateEmvQris,
  renderQrDataUri,
} from '@coffee-and-cue/shared';
import { api, type ApiUserRow, type AuthUser } from '../lib/api.js';

const IS_DEMO_MODE =
  import.meta.env.VITE_DEMO_MODE === 'true' ||
  (import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== 'false');

async function compressQrisImageToDataUrl(file: File, maxDim = 560): Promise<string> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca berkas gambar QRIS'));
      el.src = bitmapUrl;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas browser tidak tersedia');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const pngUrl = canvas.toDataURL('image/png');
    if (pngUrl.length <= 240_000) return pngUrl;
    return canvas.toDataURL('image/jpeg', 0.9);
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

interface A12UsersSettingsProps {
  currentUser: AuthUser;
}

type StaffRole = 'owner' | 'manager' | 'cashier' | 'kitchen';

const ROLE_LABELS: Record<StaffRole, string> = {
  owner: 'Pemilik',
  manager: 'Manajer',
  cashier: 'Kasir',
  kitchen: 'Dapur',
};

function readString(map: Record<string, unknown>, key: string, fallback: string): string {
  const val = map[key];
  return typeof val === 'string' && val.trim().length > 0 ? val : fallback;
}

function readNumber(map: Record<string, unknown>, key: string, fallback: number): number {
  const val = map[key];
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
    return Number(val);
  }
  return fallback;
}

function readHolidays(map: Record<string, unknown>): string[] {
  const raw = map.holidays;
  if (!Array.isArray(raw)) return ['2026-08-17', '2026-12-25'];
  return raw.filter((v): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)).sort();
}

export function A12UsersSettings({ currentUser }: A12UsersSettingsProps) {
  const isOwner = currentUser.role === 'owner';

  // Staff state
  const [userList, setUserList] = useState<ApiUserRow[]>([]);
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<StaffRole>('cashier');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPin, setNewPin] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);

  // Inline edit user / reset PIN & password state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<StaffRole>('cashier');
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editPin, setEditPin] = useState('');
  const [savingUser, setSavingUser] = useState(false);
  const [confirmDeactivateId, setConfirmDeactivateId] = useState<string | null>(null);

  // Outlet & business settings state (synced 1:1 with packages/db/src/seed.ts)
  const [outletName, setOutletName] = useState('Coffee & Cue Makassar');
  const [outletAddress, setOutletAddress] = useState('Jl. Penghibur No. 48, Losari, Makassar');
  const [outletPhone, setOutletPhone] = useState('');
  const [receiptWidthMm, setReceiptWidthMm] = useState<80 | 58>(80);
  const [posIdleLockMinutes, setPosIdleLockMinutes] = useState('5');

  const [servicePct, setServicePct] = useState('5');
  const [taxFnbPct, setTaxFnbPct] = useState('10');
  const [taxHiburanPct, setTaxHiburanPct] = useState('10');
  const [taxHiburanKhususPct, setTaxHiburanKhususPct] = useState('15');
  const [cashierMaxDiscountPct, setCashierMaxDiscountPct] = useState('10');
  const [cashVarianceThreshold, setCashVarianceThreshold] = useState('10000');

  const [openTime, setOpenTime] = useState('10:00');
  const [closeTime, setCloseTime] = useState('02:00');
  const [dayStartHour, setDayStartHour] = useState('6');
  const [sessionMinMinutes, setSessionMinMinutes] = useState('60');
  const [sessionRoundUpMinutes, setSessionRoundUpMinutes] = useState('15');

  const [holidays, setHolidays] = useState<string[]>(['2026-08-17', '2026-12-25']);
  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [qrisImageUrl, setQrisImageUrl] = useState('');
  const [qrisEmvPayload, setQrisEmvPayload] = useState('');

  const [savingSettings, setSavingSettings] = useState(false);
  // Change own admin password state
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [changingPw, setChangingPw] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = async () => {
    if (!isOwner) return;
    try {
      const [uRes, sRes] = await Promise.all([api.getUsers(), api.getSettings()]);
      setUserList(uRes.users);
      const s = sRes.settings;
      setOutletName(readString(s, 'outlet_name', readString(s, 'store_name', 'Coffee & Cue Makassar')));
      setOutletAddress(
        readString(s, 'outlet_address', readString(s, 'store_address', 'Jl. Penghibur No. 48, Losari, Makassar'))
      );
      setOutletPhone(readString(s, 'outlet_phone', ''));
      setReceiptWidthMm(readNumber(s, 'receipt_width_mm', 80) === 58 ? 58 : 80);
      setPosIdleLockMinutes(String(readNumber(s, 'pos_idle_lock_minutes', 5)));

      setServicePct(String(readNumber(s, 'service_bps', 500) / 100));
      setTaxFnbPct(String(readNumber(s, 'tax_bps_fnb', 1000) / 100));
      setTaxHiburanPct(String(readNumber(s, 'tax_bps_hiburan', 1000) / 100));
      setTaxHiburanKhususPct(String(readNumber(s, 'tax_bps_hiburan_khusus', 1500) / 100));
      setCashierMaxDiscountPct(String(readNumber(s, 'cashier_max_discount_bps', 1000) / 100));
      setCashVarianceThreshold(String(readNumber(s, 'cash_variance_note_threshold', 10_000)));

      setOpenTime(readString(s, 'open_time', '10:00'));
      setCloseTime(readString(s, 'close_time', '02:00'));
      setDayStartHour(String(readNumber(s, 'day_start_hour', 6)));
      setSessionMinMinutes(String(readNumber(s, 'session_minimum_minutes', 60)));
      setSessionRoundUpMinutes(String(readNumber(s, 'session_round_up_minutes', 15)));
      setHolidays(readHolidays(s));
      setQrisImageUrl(readString(s, 'qris_image_url', ''));
      setQrisEmvPayload(readString(s, 'qris_emv_payload', ''));
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat pengguna dan pengaturan',
      });
    }
  };

  useEffect(() => {
    void load();
  }, [isOwner]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPw.length < 8) {
      setPwMsg({ type: 'err', text: 'Kata sandi baru minimal 8 karakter.' });
      return;
    }
    if (newPw !== confirmPw) {
      setPwMsg({ type: 'err', text: 'Konfirmasi kata sandi baru tidak cocok.' });
      return;
    }
    setChangingPw(true);
    try {
      await api.changePassword(currentPw, newPw);
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setPwMsg({ type: 'ok', text: 'Kata sandi akun berhasil diperbarui.' });
    } catch (err) {
      setPwMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui kata sandi.',
      });
    } finally {
      setChangingPw(false);
    }
  };

  const changePasswordCard = (
    <form onSubmit={handleChangePassword} className="admin-card p-5 space-y-3">
      <div className="flex items-center gap-2">
        <KeyRound className="w-4 h-4 text-[#a0673f]" />
        <h2 className="font-display text-xl font-semibold text-[#2a1d15]">
          Ubah Kata Sandi Akun Saya
        </h2>
      </div>
      <p className="text-[11px] text-[#8a786b]">
        Perbarui kata sandi masuk Panel Pengelola untuk akun{' '}
        <strong className="text-[#2a1d15]">{currentUser.email ?? currentUser.name}</strong>.
      </p>
      {pwMsg && (
        <div
          className={`rounded-xl px-3 py-2 text-xs font-semibold ${
            pwMsg.type === 'ok'
              ? 'bg-[#163B28] text-[#F5ECE2]'
              : 'bg-rose-600/12 border border-rose-600/25 text-rose-800'
          }`}
        >
          {pwMsg.text}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input
          type="password"
          required
          value={currentPw}
          onChange={(e) => setCurrentPw(e.target.value)}
          placeholder="Kata sandi saat ini"
          className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
        />
        <input
          type="password"
          required
          minLength={8}
          value={newPw}
          onChange={(e) => setNewPw(e.target.value)}
          placeholder="Kata sandi baru (min. 8)"
          className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
        />
        <input
          type="password"
          required
          minLength={8}
          value={confirmPw}
          onChange={(e) => setConfirmPw(e.target.value)}
          placeholder="Ulangi kata sandi baru"
          className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
        />
      </div>
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={changingPw}
          className="rounded-full bg-[#3a2619] text-[#f0cfa6] px-4 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
        >
          {changingPw ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}
        </button>
      </div>
    </form>
  );

  if (!isOwner) {
    return (
      <div className="space-y-4 max-w-lg mx-auto">
        <div className="admin-card p-8 text-center space-y-3">
          <Lock className="w-10 h-10 mx-auto text-[#a0673f]" />
          <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
            Khusus Pemilik Outlet
          </h2>
          <p className="text-xs text-[#8a786b]">
            Pengelolaan akun pengguna, PIN kasir, dan pengaturan pajak/outlet hanya dapat diakses oleh
            akun <strong>Pemilik</strong> untuk menjaga keamanan operasional.
          </p>
        </div>
        {changePasswordCard}
      </div>
    );
  }

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    if (newPin && (newPin.length < 4 || newPin.length > 6)) {
      setMsg({ type: 'err', text: 'PIN staf harus terdiri dari 4 sampai 6 digit angka.' });
      return;
    }
    if ((newRole === 'owner' || newRole === 'manager') && !newEmail.trim()) {
      setMsg({ type: 'err', text: 'Email wajib diisi untuk peran Pemilik atau Manajer.' });
      return;
    }
    if ((newRole === 'owner' || newRole === 'manager') && newPassword.length < 8) {
      setMsg({
        type: 'err',
        text: 'Kata sandi awal minimal 8 karakter wajib diisi untuk peran Pemilik atau Manajer.',
      });
      return;
    }

    setCreatingUser(true);
    setMsg(null);
    try {
      await api.createUser({
        name: newName.trim(),
        role: newRole,
        email: newEmail.trim() || undefined,
        password: newPassword || undefined,
        pin: newPin || undefined,
      });
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewPin('');
      setMsg({ type: 'ok', text: 'Staf baru berhasil ditambahkan dan versi master diperbarui.' });
      await load();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menambahkan staf baru',
      });
    } finally {
      setCreatingUser(false);
    }
  };

  const startEditUser = (u: ApiUserRow) => {
    setEditingUserId(u.id);
    setEditName(u.name);
    setEditRole(u.role as StaffRole);
    setEditEmail(u.email ?? '');
    setEditPassword('');
    setEditPin('');
    setMsg(null);
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUserId || !editName.trim()) return;
    if (editPin && (editPin.length < 4 || editPin.length > 6)) {
      setMsg({ type: 'err', text: 'PIN baru harus terdiri dari 4 sampai 6 digit angka.' });
      return;
    }
    if (editPassword && editPassword.length < 8) {
      setMsg({ type: 'err', text: 'Kata sandi baru minimal 8 karakter.' });
      return;
    }

    setSavingUser(true);
    setMsg(null);
    try {
      await api.updateUser(editingUserId, {
        name: editName.trim(),
        role: editRole,
        email: editEmail.trim() ? editEmail.trim() : null,
        ...(editPassword ? { password: editPassword } : {}),
        ...(editPin ? { pin: editPin } : {}),
      });
      setEditingUserId(null);
      setEditPassword('');
      setEditPin('');
      setMsg({
        type: 'ok',
        text:
          editPin || editPassword
            ? 'Profil staf dan kredensial baru berhasil diperbarui.'
            : 'Profil staf berhasil diperbarui.',
      });
      await load();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui data staf',
      });
    } finally {
      setSavingUser(false);
    }
  };

  const handleToggleUser = async (u: ApiUserRow) => {
    if (u.id === currentUser.id) return;
    if (u.active && confirmDeactivateId !== u.id) {
      setConfirmDeactivateId(u.id);
      window.setTimeout(() => {
        setConfirmDeactivateId((curr) => (curr === u.id ? null : curr));
      }, 4000);
      return;
    }
    setConfirmDeactivateId(null);
    setMsg(null);
    try {
      await api.updateUser(u.id, { active: !u.active });
      setMsg({
        type: 'ok',
        text: u.active ? `${u.name} telah dinonaktifkan.` : `${u.name} diaktifkan kembali.`,
      });
      await load();
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengubah status pengguna',
      });
    }
  };

  const handleAddHoliday = () => {
    if (!newHolidayDate || !/^\d{4}-\d{2}-\d{2}$/.test(newHolidayDate)) return;
    if (holidays.includes(newHolidayDate)) {
      setNewHolidayDate('');
      return;
    }
    setHolidays((prev) => [...prev, newHolidayDate].sort());
    setNewHolidayDate('');
  };

  const emvValidation = useMemo(() => {
    const trimmed = qrisEmvPayload.trim();
    if (!trimmed) return null;
    const res = parseAndValidateEmvQris(trimmed);
    if (!res.valid) return res;
    let previewUri: string | null = null;
    try {
      previewUri = renderQrDataUri(buildDynamicEmvQris(res.normalized, 50_000));
    } catch {
      previewUri = null;
    }
    return { ...res, previewUri };
  }, [qrisEmvPayload]);

  const handleUploadQrisImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMsg(null);
    try {
      const dataUrl = await compressQrisImageToDataUrl(file);
      setQrisImageUrl(dataUrl);
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memproses gambar QRIS',
      });
    }
  };

  const handleRemoveHoliday = (dateStr: string) => {
    setHolidays((prev) => prev.filter((d) => d !== dateStr));
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (qrisEmvPayload.trim()) {
      const check = parseAndValidateEmvQris(qrisEmvPayload.trim());
      if (!check.valid) {
        setMsg({ type: 'err', text: check.error });
        return;
      }
    }
    setSavingSettings(true);
    try {
      const toBps = (pctStr: string, fallbackBps: number) => {
        const n = Number(pctStr);
        if (!Number.isFinite(n) || n < 0 || n > 100) return fallbackBps;
        return Math.round(n * 100);
      };
      const toInt = (valStr: string, fallback: number, min = 0) => {
        const n = Math.round(Number(valStr));
        return Number.isFinite(n) && n >= min ? n : fallback;
      };

      const entries: Array<{ key: string; value: unknown }> = [
        { key: 'outlet_name', value: outletName.trim() || 'Coffee & Cue Makassar' },
        { key: 'outlet_address', value: outletAddress.trim() },
        { key: 'outlet_phone', value: outletPhone.trim() },
        { key: 'receipt_width_mm', value: receiptWidthMm },
        { key: 'pos_idle_lock_minutes', value: Math.min(120, toInt(posIdleLockMinutes, 5, 0)) },
        { key: 'service_bps', value: toBps(servicePct, 500) },
        { key: 'tax_bps_fnb', value: toBps(taxFnbPct, 1000) },
        { key: 'tax_bps_hiburan', value: toBps(taxHiburanPct, 1000) },
        { key: 'tax_bps_hiburan_khusus', value: toBps(taxHiburanKhususPct, 1500) },
        { key: 'cashier_max_discount_bps', value: toBps(cashierMaxDiscountPct, 1000) },
        { key: 'cash_variance_note_threshold', value: toInt(cashVarianceThreshold, 10_000, 0) },
        { key: 'open_time', value: openTime || '10:00' },
        { key: 'close_time', value: closeTime || '02:00' },
        { key: 'day_start_hour', value: Math.min(23, toInt(dayStartHour, 6, 0)) },
        { key: 'session_minimum_minutes', value: toInt(sessionMinMinutes, 60, 15) },
        { key: 'session_round_up_minutes', value: toInt(sessionRoundUpMinutes, 15, 1) },
        { key: 'holidays', value: holidays },
        { key: 'qris_image_url', value: qrisImageUrl.trim() || null },
        { key: 'qris_emv_payload', value: qrisEmvPayload.trim() || null },
      ];

      const bulkRes = await api.putSettingsBulk(entries);
      setMsg({
        type: 'ok',
        text:
          bulkRes.updatedCount === 0
            ? 'Tidak ada perubahan pengaturan baru untuk disimpan.'
            : `${bulkRes.updatedCount} pengaturan outlet berhasil disimpan dan disinkronkan.`,
      });
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan outlet',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="admin-hero p-5 sm:px-6">
        <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
          Pengguna, PIN &amp; Pengaturan Outlet
        </div>
        <h1 className="mt-1 text-[clamp(22px,2.2vw,28px)] font-medium text-[#fbf1e6]">
          Tim operasional &amp;{' '}
          <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
            pengaturan
          </em>{' '}
          outlet
        </h1>
      </section>

      {msg && (
        <div
          className={`rounded-2xl px-4 py-2.5 text-xs font-semibold ${
            msg.type === 'ok'
              ? 'bg-[#163B28] text-[#F5ECE2]'
              : 'bg-rose-600/15 border border-rose-600/30 text-rose-800'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Staff & PIN Management */}
        <div className="xl:col-span-6 admin-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#a0673f]" />
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
                Kelola Akun Staf &amp; PIN
              </h2>
            </div>
            <span className="text-[11px] font-semibold text-[#8a786b] tabular-nums">
              {userList.length} akun
            </span>
          </div>

          <form onSubmit={handleCreateUser} className="rounded-2xl bg-[#fbf5ec]/80 border border-[#2a1d15]/10 p-3.5 space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#8a786b]">
              Tambah Staf Baru
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nama lengkap staf"
                className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
              />
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as StaffRole)}
                className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
              >
                <option value="cashier">Kasir (POS)</option>
                <option value="manager">Manajer (Admin + Otorisasi PIN)</option>
                <option value="kitchen">Dapur (KDS)</option>
                <option value="owner">Pemilik</option>
              </select>
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder={
                  newRole === 'owner' || newRole === 'manager'
                    ? 'Email login admin (wajib)'
                    : 'Email (opsional)'
                }
                className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
              />
              <input
                type="text"
                inputMode="numeric"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="PIN Kasir (4-6 digit)"
                className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-mono outline-none"
              />
              {(newRole === 'owner' || newRole === 'manager') && (
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Kata sandi awal admin (min. 8 karakter)"
                  className="sm:col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
                />
              )}
            </div>
            <button
              type="submit"
              disabled={creatingUser}
              className="w-full sm:w-auto rounded-full bg-[#3a2619] hover:bg-[#4e3422] text-[#f0cfa6] px-4 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{creatingUser ? 'Menambahkan...' : 'Tambah Staf'}</span>
            </button>
          </form>

          <div className="divide-y divide-[#2a1d15]/8 text-xs">
            {userList.map((u) => {
              const isEditing = editingUserId === u.id;
              return (
                <div key={u.id} className="py-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#2a1d15]">{u.name}</span>
                        <span className="rounded-full bg-[#2a1d15]/8 text-[#5c4536] px-2 py-0.5 text-[10px] font-semibold">
                          {ROLE_LABELS[u.role as StaffRole] ?? u.role}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#8a786b] mt-0.5">
                        {u.email ? u.email : 'Login POS via PIN'}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingUserId(null) : startEditUser(u))}
                        className="rounded-full bg-[#2a1d15]/7 hover:bg-[#2a1d15]/14 text-[#2a1d15] px-2.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3 text-[#a0673f]" />
                        <span>{isEditing ? 'Tutup' : 'Ubah / PIN'}</span>
                      </button>

                      {u.id === currentUser.id ? (
                        <span className="rounded-full bg-[#3a2619] text-[#f0cfa6] px-3 py-1 text-[11px] font-semibold">
                          Anda (Aktif)
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleToggleUser(u)}
                          className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                            confirmDeactivateId === u.id
                              ? 'bg-rose-600 text-white'
                              : u.active
                                ? 'bg-[#163B28]/14 text-[#163B28] hover:bg-[#163B28]/22'
                                : 'bg-rose-500/15 text-rose-700 hover:bg-rose-500/25'
                          }`}
                        >
                          {confirmDeactivateId === u.id
                            ? 'Yakin Nonaktifkan?'
                            : u.active
                              ? 'Aktif'
                              : 'Nonaktif'}
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <form
                      onSubmit={handleSaveUserEdit}
                      className="rounded-2xl bg-[#fbf5ec] border border-[#a0673f]/25 p-3 space-y-2.5"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label className="block text-[11px] font-semibold text-[#5c4536]">
                          Nama
                          <input
                            type="text"
                            required
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs font-normal text-[#2a1d15]"
                          />
                        </label>
                        <label className="block text-[11px] font-semibold text-[#5c4536]">
                          Peran
                          <select
                            value={editRole}
                            disabled={u.id === currentUser.id}
                            onChange={(e) => setEditRole(e.target.value as StaffRole)}
                            className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs font-normal text-[#2a1d15] disabled:opacity-60"
                          >
                            <option value="cashier">Kasir</option>
                            <option value="manager">Manajer</option>
                            <option value="kitchen">Dapur</option>
                            <option value="owner">Pemilik</option>
                          </select>
                        </label>
                        <label className="block text-[11px] font-semibold text-[#5c4536]">
                          Email Admin
                          <input
                            type="email"
                            value={editEmail}
                            onChange={(e) => setEditEmail(e.target.value)}
                            placeholder="Kosongkan jika kasir saja"
                            className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs font-normal text-[#2a1d15]"
                          />
                        </label>
                        <label className="block text-[11px] font-semibold text-[#5c4536]">
                          Reset PIN Baru (4-6 digit)
                          <input
                            type="text"
                            inputMode="numeric"
                            value={editPin}
                            onChange={(e) =>
                              setEditPin(e.target.value.replace(/\D/g, '').slice(0, 6))
                            }
                            placeholder="Biarkan kosong jika tetap"
                            className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs font-mono font-normal text-[#2a1d15]"
                          />
                        </label>
                        {(editRole === 'owner' || editRole === 'manager') && (
                          <label className="sm:col-span-2 block text-[11px] font-semibold text-[#5c4536]">
                            Reset Kata Sandi Admin (min. 8 karakter)
                            <input
                              type="password"
                              minLength={8}
                              value={editPassword}
                              onChange={(e) => setEditPassword(e.target.value)}
                              placeholder="Biarkan kosong jika tetap"
                              className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs font-normal text-[#2a1d15]"
                            />
                          </label>
                        )}
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingUserId(null)}
                          className="rounded-full px-3 py-1.5 text-[11px] font-semibold text-[#8a786b] hover:text-[#2a1d15] cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="submit"
                          disabled={savingUser}
                          className="rounded-full bg-[#3a2619] text-[#f0cfa6] px-4 py-1.5 text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                        >
                          {savingUser ? 'Menyimpan...' : 'Simpan Perubahan'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
          <div className="pt-3 border-t border-[#2a1d15]/10">{changePasswordCard}</div>
        </div>

        {/* Right: Outlet, PBJT Tax, Service, Operational Hours & Holidays */}
        <form onSubmit={handleSaveSettings} className="xl:col-span-6 space-y-4">
          {/* 1. Identitas Outlet & Struk */}
          <div className="admin-card p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-[#a0673f]" />
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
                Pengaturan Outlet &amp; Struk
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-[11px] font-semibold uppercase text-[#8a786b]">
                Nama Outlet
                <input
                  type="text"
                  required
                  value={outletName}
                  onChange={(e) => setOutletName(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3.5 py-2 text-xs font-semibold text-[#2a1d15] outline-none"
                />
              </label>
              <label className="block text-[11px] font-semibold uppercase text-[#8a786b]">
                Lebar Kertas Thermal Default
                <select
                  value={receiptWidthMm}
                  onChange={(e) => setReceiptWidthMm(Number(e.target.value) === 58 ? 58 : 80)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3.5 py-2 text-xs font-semibold text-[#2a1d15] outline-none"
                >
                  <option value={80}>80 mm (48 karakter/baris)</option>
                  <option value={58}>58 mm (32 karakter/baris)</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-[11px] font-semibold uppercase text-[#8a786b]">
                Alamat Outlet (Header Struk &amp; Struk QR)
                <input
                  type="text"
                  value={outletAddress}
                  onChange={(e) => setOutletAddress(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3.5 py-2 text-xs font-medium text-[#2a1d15] outline-none"
                />
              </label>
              <label className="block text-[11px] font-semibold uppercase text-[#8a786b]">
                Nomor Telepon / WhatsApp Outlet
                <input
                  type="tel"
                  value={outletPhone}
                  placeholder="Contoh: +62 811-4402-880"
                  onChange={(e) => setOutletPhone(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3.5 py-2 text-xs font-medium text-[#2a1d15] outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-[11px] font-semibold uppercase text-[#8a786b]">
                Kunci Otomatis Layar Kasir (Menit, 0 = Mati)
                <input
                  type="number"
                  min={0}
                  max={120}
                  step={1}
                  value={posIdleLockMinutes}
                  onChange={(e) => setPosIdleLockMinutes(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3.5 py-2 text-xs font-semibold tabular-nums text-[#2a1d15] outline-none"
                />
              </label>
            </div>
          </div>

          {/* 2. Pajak PBJT & Service Charge */}
          <div className="admin-card p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <Percent className="w-4 h-4 text-[#a0673f]" />
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
                Pajak PBJT, Service Charge &amp; Batas Kasir
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <label className="block text-[11px] font-semibold text-[#5c4536]">
                Service Charge (%)
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={servicePct}
                  onChange={(e) => setServicePct(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold tabular-nums text-[#2a1d15] outline-none"
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#5c4536]">
                PBJT F&amp;B (%)
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={taxFnbPct}
                  onChange={(e) => setTaxFnbPct(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold tabular-nums text-[#2a1d15] outline-none"
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#5c4536]">
                PBJT Hiburan (%)
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={taxHiburanPct}
                  onChange={(e) => setTaxHiburanPct(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold tabular-nums text-[#2a1d15] outline-none"
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#5c4536]">
                PBJT Hiburan Khusus / VIP (%)
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={taxHiburanKhususPct}
                  onChange={(e) => setTaxHiburanKhususPct(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold tabular-nums text-[#2a1d15] outline-none"
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#5c4536]">
                Batas Diskon Kasir (%)
                <input
                  type="number"
                  step="1"
                  min="0"
                  max="100"
                  value={cashierMaxDiscountPct}
                  onChange={(e) => setCashierMaxDiscountPct(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold tabular-nums text-[#2a1d15] outline-none"
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#5c4536]">
                Ambang Selisih Kas (Rp)
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={cashVarianceThreshold}
                  onChange={(e) => setCashVarianceThreshold(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold tabular-nums text-[#2a1d15] outline-none"
                />
              </label>
            </div>
          </div>

          {/* 3. Jam Buka, Sesi Meja & Hari Libur */}
          <div className="admin-card p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#a0673f]" />
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
                Jam Operasional, Sesi Meja &amp; Hari Libur
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <label className="block text-[11px] font-semibold text-[#5c4536]">
                Jam Buka (WITA)
                <input
                  type="time"
                  value={openTime}
                  onChange={(e) => setOpenTime(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold tabular-nums text-[#2a1d15] outline-none"
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#5c4536]">
                Jam Tutup (WITA)
                <input
                  type="time"
                  value={closeTime}
                  onChange={(e) => setCloseTime(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold tabular-nums text-[#2a1d15] outline-none"
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#5c4536]">
                Batas Hari Operasional (Jam)
                <input
                  type="number"
                  min="0"
                  max="23"
                  value={dayStartHour}
                  onChange={(e) => setDayStartHour(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold tabular-nums text-[#2a1d15] outline-none"
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#5c4536]">
                Minimum Sesi Meja (Menit)
                <input
                  type="number"
                  min="0"
                  max="240"
                  step="1"
                  value={sessionMinMinutes}
                  onChange={(e) => setSessionMinMinutes(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold tabular-nums text-[#2a1d15] outline-none"
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#5c4536]">
                Pembulatan Sesi (Menit)
                <input
                  type="number"
                  min="1"
                  max="60"
                  step="1"
                  value={sessionRoundUpMinutes}
                  onChange={(e) => setSessionRoundUpMinutes(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold tabular-nums text-[#2a1d15] outline-none"
                />
              </label>
            </div>

            <div className="pt-2 border-t border-[#2a1d15]/10 space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#8a786b]">
                <CalendarDays className="w-3.5 h-3.5 text-[#a0673f]" />
                <span>Tanggal Hari Libur (Tarif Akhir Pekan)</span>
              </div>

              <div className="flex gap-2">
                <input
                  type="date"
                  value={newHolidayDate}
                  onChange={(e) => setNewHolidayDate(e.target.value)}
                  className="flex-1 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-medium text-[#2a1d15] outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddHoliday}
                  className="rounded-xl bg-[#3a2619] text-[#f0cfa6] px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {holidays.length === 0 ? (
                  <span className="text-[11px] text-[#8a786b]">Belum ada tanggal hari libur.</span>
                ) : (
                  holidays.map((d) => (
                    <span
                      key={d}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#3a2619]/10 text-[#2a1d15] px-3 py-1 text-[11px] font-semibold tabular-nums"
                    >
                      <span>{d}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveHoliday(d)}
                        aria-label={`Hapus libur ${d}`}
                        className="text-[#8a786b] hover:text-rose-700 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>

            {/* Pembayaran QRIS Kasir: Gambar Statis + String EMVCo Dinamis (V3-HIGH-08) */}
            <div className="pt-2 border-t border-[#2a1d15]/10 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#8a786b]">
                  <QrCode className="w-3.5 h-3.5 text-[#a0673f]" />
                  <span>Pembayaran QRIS Kasir (Gambar Statis &amp; Nominal Otomatis)</span>
                </div>
                {IS_DEMO_MODE && (
                  <button
                    type="button"
                    onClick={() =>
                      setQrisEmvPayload(
                        createDemoStaticEmvQris(
                          (outletName.trim() || 'COFFEE & CUE MAKASSAR').toUpperCase(),
                          'MAKASSAR'
                        )
                      )
                    }
                    className="rounded-full bg-[#3a2619]/10 hover:bg-[#3a2619]/18 text-[#2a1d15] px-3 py-1 text-[10.5px] font-semibold cursor-pointer"
                  >
                    Isi Contoh EMVCo Demo
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                <div className="sm:col-span-5 space-y-2">
                  <div className="text-[11px] font-semibold text-[#5c4536]">
                    1. Gambar QRIS Statis Outlet
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-xl bg-[#3a2619] text-[#f0cfa6] px-3 py-2 text-xs font-semibold cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Unggah Gambar</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => void handleUploadQrisImage(e)}
                        className="hidden"
                      />
                    </label>
                    {qrisImageUrl && (
                      <button
                        type="button"
                        onClick={() => setQrisImageUrl('')}
                        className="rounded-xl bg-rose-600/12 text-rose-700 px-3 py-2 text-xs font-semibold cursor-pointer"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                  {qrisImageUrl ? (
                    <div className="rounded-xl bg-white border border-[#2a1d15]/12 p-2 inline-block">
                      <img
                        src={qrisImageUrl}
                        alt="Pratinjau QRIS Statis Outlet"
                        width={108}
                        height={108}
                        className="w-[108px] h-[108px] object-contain"
                      />
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#8a786b]">
                      Unggah gambar cetak QRIS resmi outlet (PNG/JPG) untuk ditampilkan di layar kasir.
                    </p>
                  )}
                </div>

                <div className="sm:col-span-7 space-y-1.5">
                  <label className="block text-[11px] font-semibold text-[#5c4536]">
                    2. Kode String EMVCo QRIS (Opsional - Nominal Otomatis)
                    <textarea
                      rows={3}
                      value={qrisEmvPayload}
                      onChange={(e) => setQrisEmvPayload(e.target.value)}
                      placeholder="00020101021126...6304XXXX (tempel isi teks QRIS statis resmi merchant)"
                      className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-[11px] font-mono text-[#2a1d15] outline-none"
                    />
                  </label>
                  {emvValidation &&
                    (emvValidation.valid ? (
                      <div className="rounded-xl bg-[#163B28]/10 border border-[#163B28]/25 p-2.5 flex items-center gap-2.5 text-[11px] text-[#163B28]">
                        {emvValidation.previewUri && (
                          <img
                            src={emvValidation.previewUri}
                            alt="Pratinjau QRIS Dinamis"
                            width={52}
                            height={52}
                            className="w-[52px] h-[52px] rounded-lg bg-white p-1 shrink-0"
                          />
                        )}
                        <div>
                          <div className="font-bold flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Terverifikasi: {emvValidation.merchantName} ({emvValidation.merchantCity})
                            </span>
                          </div>
                          <div className="text-[10.5px] opacity-85 mt-0.5">
                            Layar pembayaran kasir otomatis menghasilkan QRIS nominal pas sesuai tagihan tamu (100% offline).
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl bg-rose-600/12 border border-rose-600/25 px-3 py-2 text-[11px] font-semibold text-rose-800">
                        {emvValidation.error}
                      </div>
                    ))}
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="w-full min-h-[44px] rounded-full text-xs font-bold text-[#3b1a08] inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
              style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingSettings ? 'Menyimpan Pengaturan...' : 'Simpan Seluruh Pengaturan Outlet'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
