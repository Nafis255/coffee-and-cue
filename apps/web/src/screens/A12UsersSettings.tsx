import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  KeyRound,
  Percent,
  Plus,
  QrCode,
  Save,
  Store,
  Upload,
  UserCheck,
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
import { CurrencyInput } from '../components/CurrencyInput.js';
import { FeedbackBanner } from '../components/FeedbackBanner.js';
import { useRealtimeRefresh } from '../lib/useRealtimeEvents.js';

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
  onSettingsSaved?: () => void;
}

type StaffRole = 'owner' | 'manager' | 'cashier' | 'kitchen';
type SettingsTab = 'profile' | 'tax' | 'qris' | 'staff' | 'account';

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
  return raw
    .filter((v): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v))
    .sort();
}

function parseStrictNumber(raw: string, label: string, min: number, max: number): number {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(`${label} wajib diisi.`);
  }
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new Error(`${label} harus berupa angka antara ${min} sampai ${max}.`);
  }
  return n;
}

export function A12UsersSettings({ currentUser, onSettingsSaved }: A12UsersSettingsProps) {
  const isOwner = currentUser.role === 'owner';
  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');
  const [pendingTab, setPendingTab] = useState<SettingsTab | null>(null);

  // Staff state
  const [userList, setUserList] = useState<ApiUserRow[]>([]);
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<StaffRole>('cashier');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPin, setNewPin] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);

  // Edit user state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserVersion, setEditUserVersion] = useState<number | undefined>(undefined);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<StaffRole>('cashier');
  const [editOrigRole, setEditOrigRole] = useState<StaffRole>('cashier');
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editPin, setEditPin] = useState('');
  const [savingUser, setSavingUser] = useState(false);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);
  const [confirmDeactivateId, setConfirmDeactivateId] = useState<string | null>(null);

  // Outlet & business settings state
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

  const [savedSnapshot, setSavedSnapshot] = useState<string>('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Change own password state
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [changingPw, setChangingPw] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const currentSettingsSnapshot = useMemo(
    () =>
      JSON.stringify({
        outletName,
        outletAddress,
        outletPhone,
        receiptWidthMm,
        posIdleLockMinutes,
        servicePct,
        taxFnbPct,
        taxHiburanPct,
        taxHiburanKhususPct,
        cashierMaxDiscountPct,
        cashVarianceThreshold,
        openTime,
        closeTime,
        dayStartHour,
        sessionMinMinutes,
        sessionRoundUpMinutes,
        holidays,
        qrisImageUrl,
        qrisEmvPayload,
      }),
    [
      outletName,
      outletAddress,
      outletPhone,
      receiptWidthMm,
      posIdleLockMinutes,
      servicePct,
      taxFnbPct,
      taxHiburanPct,
      taxHiburanKhususPct,
      cashierMaxDiscountPct,
      cashVarianceThreshold,
      openTime,
      closeTime,
      dayStartHour,
      sessionMinMinutes,
      sessionRoundUpMinutes,
      holidays,
      qrisImageUrl,
      qrisEmvPayload,
    ]
  );

  const isSettingsDirty = Boolean(savedSnapshot) && savedSnapshot !== currentSettingsSnapshot;

  const load = useCallback(async () => {
    if (!isOwner) return;
    try {
      const [uRes, sRes] = await Promise.all([api.getUsers(), api.getSettings()]);
      setUserList(uRes.users);
      const s = sRes.settings;
      const nextOutletName = readString(
        s,
        'outlet_name',
        readString(s, 'store_name', 'Coffee & Cue Makassar')
      );
      const nextOutletAddress = readString(
        s,
        'outlet_address',
        readString(s, 'store_address', 'Jl. Penghibur No. 48, Losari, Makassar')
      );
      const nextOutletPhone = readString(s, 'outlet_phone', '');
      const nextReceiptWidth: 80 | 58 = readNumber(s, 'receipt_width_mm', 80) === 58 ? 58 : 80;
      const nextIdleLock = String(readNumber(s, 'pos_idle_lock_minutes', 5));
      const nextServicePct = String(readNumber(s, 'service_bps', 500) / 100);
      const nextTaxFnbPct = String(readNumber(s, 'tax_bps_fnb', 1000) / 100);
      const nextTaxHiburanPct = String(readNumber(s, 'tax_bps_hiburan', 1000) / 100);
      const nextTaxKhususPct = String(readNumber(s, 'tax_bps_hiburan_khusus', 1500) / 100);
      const nextMaxDiscPct = String(readNumber(s, 'cashier_max_discount_bps', 1000) / 100);
      const nextVarianceThreshold = String(readNumber(s, 'cash_variance_note_threshold', 10_000));
      const nextOpenTime = readString(s, 'open_time', '10:00');
      const nextCloseTime = readString(s, 'close_time', '02:00');
      const nextDayStartHour = String(readNumber(s, 'day_start_hour', 6));
      const nextSessionMin = String(readNumber(s, 'session_minimum_minutes', 60));
      const nextSessionRound = String(readNumber(s, 'session_round_up_minutes', 15));
      const nextHolidays = readHolidays(s);
      const nextQrisImage = readString(s, 'qris_image_url', '');
      const nextQrisPayload = readString(s, 'qris_emv_payload', '');

      setOutletName(nextOutletName);
      setOutletAddress(nextOutletAddress);
      setOutletPhone(nextOutletPhone);
      setReceiptWidthMm(nextReceiptWidth);
      setPosIdleLockMinutes(nextIdleLock);
      setServicePct(nextServicePct);
      setTaxFnbPct(nextTaxFnbPct);
      setTaxHiburanPct(nextTaxHiburanPct);
      setTaxHiburanKhususPct(nextTaxKhususPct);
      setCashierMaxDiscountPct(nextMaxDiscPct);
      setCashVarianceThreshold(nextVarianceThreshold);
      setOpenTime(nextOpenTime);
      setCloseTime(nextCloseTime);
      setDayStartHour(nextDayStartHour);
      setSessionMinMinutes(nextSessionMin);
      setSessionRoundUpMinutes(nextSessionRound);
      setHolidays(nextHolidays);
      setQrisImageUrl(nextQrisImage);
      setQrisEmvPayload(nextQrisPayload);

      setSavedSnapshot(
        JSON.stringify({
          outletName: nextOutletName,
          outletAddress: nextOutletAddress,
          outletPhone: nextOutletPhone,
          receiptWidthMm: nextReceiptWidth,
          posIdleLockMinutes: nextIdleLock,
          servicePct: nextServicePct,
          taxFnbPct: nextTaxFnbPct,
          taxHiburanPct: nextTaxHiburanPct,
          taxHiburanKhususPct: nextTaxKhususPct,
          cashierMaxDiscountPct: nextMaxDiscPct,
          cashVarianceThreshold: nextVarianceThreshold,
          openTime: nextOpenTime,
          closeTime: nextCloseTime,
          dayStartHour: nextDayStartHour,
          sessionMinMinutes: nextSessionMin,
          sessionRoundUpMinutes: nextSessionRound,
          holidays: nextHolidays,
          qrisImageUrl: nextQrisImage,
          qrisEmvPayload: nextQrisPayload,
        })
      );
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat pengguna dan pengaturan',
      });
    }
  }, [isOwner]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRealtimeMasterChanged = useCallback(async () => {
    if (!isOwner) return;
    if (!isSettingsDirty) {
      await load();
      return;
    }
    try {
      const uRes = await api.getUsers();
      setUserList(uRes.users);
    } catch {
      // Non-fatal background user list sync
    }
  }, [isOwner, isSettingsDirty, load]);

  useRealtimeRefresh(['master.changed'], handleRealtimeMasterChanged, isOwner, 500);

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
    <form onSubmit={handleChangePassword} className="admin-card p-5 space-y-3.5 max-w-2xl">
      <div className="flex items-center gap-2">
        <KeyRound className="w-4 h-4 text-[#a0673f]" />
        <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
          Ubah Kata Sandi Akun Saya
        </h2>
      </div>
      <p className="text-xs text-[#5e4d41]">
        Perbarui kata sandi masuk Panel Pengelola untuk akun{' '}
        <strong className="text-[#2a1d15]">{currentUser.email ?? currentUser.name}</strong>.
      </p>
      {pwMsg && (
        <FeedbackBanner
          tone={pwMsg.type === 'ok' ? 'success' : 'error'}
          message={pwMsg.text}
          onDismiss={() => setPwMsg(null)}
        />
      )}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <input
          type="password"
          required
          value={currentPw}
          onChange={(e) => setCurrentPw(e.target.value)}
          placeholder="Kata sandi saat ini"
          className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs"
        />
        <input
          type="password"
          required
          minLength={8}
          value={newPw}
          onChange={(e) => setNewPw(e.target.value)}
          placeholder="Kata sandi baru (min. 8)"
          className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs"
        />
        <input
          type="password"
          required
          minLength={8}
          value={confirmPw}
          onChange={(e) => setConfirmPw(e.target.value)}
          placeholder="Ulangi kata sandi baru"
          className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs"
        />
      </div>
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={changingPw}
          className="min-h-[40px] rounded-full bg-[#3a2619] text-[#f0cfa6] px-5 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
        >
          {changingPw ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}
        </button>
      </div>
    </form>
  );

  // Manager lands directly on Account & Password without any intimidating owner wall
  if (!isOwner) {
    return (
      <div className="space-y-4">
        <section className="admin-hero p-5 sm:px-6">
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            Akun Pengelola
          </div>
          <h1 className="mt-1 text-[clamp(22px,2.2vw,28px)] font-medium text-[#fbf1e6]">
            Keamanan akun &amp;{' '}
            <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
              kata sandi
            </em>
          </h1>
          <p className="mt-1 text-xs text-[#faecdc]/70">
            Pengaturan outlet, tarif pajak, dan pengelolaan daftar staf dikelola oleh akun Pemilik.
          </p>
        </section>
        {changePasswordCard}
      </div>
    );
  }

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creatingUser) return;
    if (newRole === 'cashier' && (newPin.length < 4 || newPin.length > 6)) {
      setMsg({ type: 'err', text: 'PIN Kasir (4-6 digit angka) wajib diisi untuk peran Kasir.' });
      return;
    }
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
      setMsg({ type: 'ok', text: 'Staf baru berhasil ditambahkan dan langsung disinkronkan ke kasir.' });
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
    setEditUserVersion(u.version);
    setEditName(u.name);
    setEditRole(u.role as StaffRole);
    setEditOrigRole(u.role as StaffRole);
    setEditEmail(u.email ?? '');
    setEditPassword('');
    setEditPin('');
    setMsg(null);
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUserId || !editName.trim() || savingUser) return;
    if ((editRole === 'owner' || editRole === 'manager') && !editEmail.trim()) {
      setMsg({ type: 'err', text: 'Email admin wajib diisi untuk peran Pemilik atau Manajer.' });
      return;
    }
    const promotingToAdmin =
      (editRole === 'owner' || editRole === 'manager') &&
      editOrigRole !== 'owner' &&
      editOrigRole !== 'manager';
    if (promotingToAdmin && editPassword.length < 8) {
      setMsg({
        type: 'err',
        text: 'Saat menaikkan staf menjadi Manajer/Pemilik, isi kata sandi admin minimal 8 karakter.',
      });
      return;
    }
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
        ...(editUserVersion !== undefined ? { version: editUserVersion } : {}),
      });
      setEditingUserId(null);
      setEditUserVersion(undefined);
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
    if (u.id === currentUser.id || togglingUserId) return;
    if (u.active && confirmDeactivateId !== u.id) {
      setConfirmDeactivateId(u.id);
      window.setTimeout(() => {
        setConfirmDeactivateId((curr) => (curr === u.id ? null : curr));
      }, 4000);
      return;
    }
    setConfirmDeactivateId(null);
    setTogglingUserId(u.id);
    setMsg(null);
    try {
      await api.updateUser(u.id, { active: !u.active, version: u.version });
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
    } finally {
      setTogglingUserId(null);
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

  const handleRemoveHoliday = (dateStr: string) => {
    setHolidays((prev) => prev.filter((d) => d !== dateStr));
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

  const saveSettingsEntries = async (
    entries: Array<{ key: string; value: unknown }>,
    switchAfterTab?: SettingsTab
  ) => {
    if (savingSettings) return;
    setSavingSettings(true);
    setMsg(null);
    try {
      const bulkRes = await api.putSettingsBulk(entries);
      setSavedSnapshot(currentSettingsSnapshot);
      setMsg({
        type: 'ok',
        text:
          bulkRes.updatedCount === 0
            ? 'Tidak ada perubahan baru untuk disimpan.'
            : `${bulkRes.updatedCount} pengaturan berhasil disimpan dan disinkronkan ke kasir.`,
      });
      onSettingsSaved?.();
      if (switchAfterTab) {
        setPendingTab(null);
        setActiveTab(switchAfterTab);
      }
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan outlet',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const buildAllValidatedSettings = (): Array<{ key: string; value: unknown }> => {
    if (!outletName.trim()) {
      throw new Error('Nama outlet wajib diisi.');
    }
    const idleLock = Math.round(parseStrictNumber(posIdleLockMinutes, 'Auto-Kunci Kasir (menit)', 0, 120));
    const serviceBps = Math.round(parseStrictNumber(servicePct, 'Biaya Layanan (%)', 0, 50) * 100);
    const taxFnbBps = Math.round(parseStrictNumber(taxFnbPct, 'PBJT F&B (%)', 0, 50) * 100);
    const taxHibBps = Math.round(parseStrictNumber(taxHiburanPct, 'PBJT Hiburan (%)', 0, 50) * 100);
    const taxKhususBps = Math.round(
      parseStrictNumber(taxHiburanKhususPct, 'PBJT Hiburan Khusus (%)', 0, 50) * 100
    );
    const maxDiscBps = Math.round(
      parseStrictNumber(cashierMaxDiscountPct, 'Batas Diskon Kasir (%)', 0, 100) * 100
    );
    const varianceRp = Math.round(
      parseStrictNumber(cashVarianceThreshold, 'Batas Selisih Kas (Rp)', 0, 100_000_000)
    );
    const dayStart = Math.round(parseStrictNumber(dayStartHour, 'Jam Mulai Hari Operasional', 0, 23));
    const minSess = Math.round(parseStrictNumber(sessionMinMinutes, 'Minimum Sesi Biliar (menit)', 1, 480));
    const roundSess = Math.round(
      parseStrictNumber(sessionRoundUpMinutes, 'Pembulatan Sesi Biliar (menit)', 1, 120)
    );
    if (qrisEmvPayload.trim()) {
      const check = parseAndValidateEmvQris(qrisEmvPayload.trim());
      if (!check.valid) {
        throw new Error(check.error);
      }
    }
    return [
      { key: 'outlet_name', value: outletName.trim() },
      { key: 'outlet_address', value: outletAddress.trim() },
      { key: 'outlet_phone', value: outletPhone.trim() },
      { key: 'receipt_width_mm', value: receiptWidthMm },
      { key: 'pos_idle_lock_minutes', value: idleLock },
      { key: 'service_bps', value: serviceBps },
      { key: 'tax_bps_fnb', value: taxFnbBps },
      { key: 'tax_bps_hiburan', value: taxHibBps },
      { key: 'tax_bps_hiburan_khusus', value: taxKhususBps },
      { key: 'cashier_max_discount_bps', value: maxDiscBps },
      { key: 'cash_variance_note_threshold', value: varianceRp },
      { key: 'open_time', value: openTime || '10:00' },
      { key: 'close_time', value: closeTime || '02:00' },
      { key: 'day_start_hour', value: dayStart },
      { key: 'session_minimum_minutes', value: minSess },
      { key: 'session_round_up_minutes', value: roundSess },
      { key: 'holidays', value: holidays },
      { key: 'qris_image_url', value: qrisImageUrl.trim() || '' },
      { key: 'qris_emv_payload', value: qrisEmvPayload.trim() || '' },
    ];
  };

  const handleSaveSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const entries = buildAllValidatedSettings();
      await saveSettingsEntries(entries);
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Periksa kembali nilai pengaturan Anda.',
      });
    }
  };

  const requestSwitchTab = (next: SettingsTab) => {
    if (next === activeTab) return;
    if (isSettingsDirty && ['profile', 'tax', 'qris'].includes(activeTab)) {
      setPendingTab(next);
      return;
    }
    setPendingTab(null);
    setActiveTab(next);
  };

  const TABS: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'profile', label: 'Profil & Struk', icon: <Store className="w-3.5 h-3.5" /> },
    { id: 'tax', label: 'Pajak, Jam & Kasir', icon: <Percent className="w-3.5 h-3.5" /> },
    { id: 'qris', label: 'QRIS Pembayaran', icon: <QrCode className="w-3.5 h-3.5" /> },
    { id: 'staff', label: 'Staf & Akses', icon: <Users className="w-3.5 h-3.5" /> },
    { id: 'account', label: 'Akun Saya', icon: <UserCheck className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-4">
      <section className="admin-hero p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            Pengaturan Outlet &amp; Tim Operasional
          </div>
          <h1 className="mt-1 text-[clamp(22px,2.2vw,28px)] font-medium text-[#fbf1e6]">
            Kelola{' '}
            <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
              pengaturan
            </em>{' '}
            outlet &amp; staf
          </h1>
        </div>
        {isSettingsDirty && (
          <span className="self-start sm:self-center rounded-full bg-amber-400/20 border border-amber-300/40 text-[#f0cfa6] px-3 py-1 text-[11px] font-semibold">
            Ada perubahan belum disimpan
          </span>
        )}
      </section>

      {/* Focused Sub-Tabs */}
      <div className="flex flex-wrap gap-1.5 bg-white/65 border border-[#2a1d15]/10 rounded-2xl p-1.5">
        {TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => requestSwitchTab(t.id)}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#3a2619] text-[#fbf1e6] shadow-sm'
                  : 'text-[#5e4d41] hover:bg-[#2a1d15]/8 hover:text-[#2a1d15]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {pendingTab && (
        <div
          role="alert"
          className="rounded-2xl bg-amber-500/15 border border-amber-600/35 px-4 py-3 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2.5"
        >
          <span className="font-semibold">
            Ada perubahan pengaturan yang belum disimpan. Ingin simpan sebelum berpindah tab?
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingSettings}
              onClick={() => {
                try {
                  const entries = buildAllValidatedSettings();
                  void saveSettingsEntries(entries, pendingTab);
                } catch (err) {
                  setMsg({
                    type: 'err',
                    text: err instanceof Error ? err.message : 'Periksa kembali data pengaturan.',
                  });
                }
              }}
              className="rounded-full bg-[#3a2619] text-[#fbf1e6] px-3.5 py-1.5 font-semibold cursor-pointer disabled:opacity-50"
            >
              Simpan &amp; Pindah
            </button>
            <button
              type="button"
              onClick={() => {
                const next = pendingTab;
                setPendingTab(null);
                setActiveTab(next);
                void load();
              }}
              className="rounded-full bg-rose-600/15 text-rose-800 px-3.5 py-1.5 font-semibold cursor-pointer"
            >
              Buang Perubahan
            </button>
            <button
              type="button"
              onClick={() => setPendingTab(null)}
              className="rounded-full bg-white/80 text-[#5e4d41] px-3 py-1.5 font-semibold cursor-pointer"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {msg && (
        <FeedbackBanner
          tone={msg.type === 'ok' ? 'success' : 'error'}
          message={msg.text}
          action={
            msg.type === 'err' && msg.text.toLowerCase().includes('muat ulang')
              ? {
                  label: 'Muat Ulang Data',
                  onClick: () => {
                    setEditingUserId(null);
                    setEditUserVersion(undefined);
                    setMsg(null);
                    void load();
                  },
                }
              : undefined
          }
          onDismiss={() => setMsg(null)}
        />
      )}

      {/* TAB 1: PROFIL & STRUK */}
      {activeTab === 'profile' && (
        <form onSubmit={handleSaveSettingsSubmit} className="admin-card p-5 sm:p-6 space-y-4 max-w-3xl">
          <div className="flex items-center gap-2">
            <Store className="w-4 h-4 text-[#a0673f]" />
            <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
              Identitas Outlet &amp; Pengaturan Struk
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
              Nama Outlet
              <input
                type="text"
                required
                value={outletName}
                onChange={(e) => setOutletName(e.target.value)}
                className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3.5 py-2 text-xs font-semibold text-[#2a1d15]"
              />
            </label>

            <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
              Telepon / WhatsApp Outlet
              <input
                type="tel"
                value={outletPhone}
                onChange={(e) => setOutletPhone(e.target.value)}
                placeholder="Contoh: 0811-4123-8800"
                className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3.5 py-2 text-xs font-semibold text-[#2a1d15] tabular-nums"
              />
            </label>

            <label className="sm:col-span-2 block text-[11px] font-semibold uppercase text-[#5e4d41]">
              Alamat Lengkap (tampil di struk, laporan PDF, dan halaman depan)
              <input
                type="text"
                value={outletAddress}
                onChange={(e) => setOutletAddress(e.target.value)}
                className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3.5 py-2 text-xs text-[#2a1d15]"
              />
            </label>

            <div>
              <div className="text-[11px] font-semibold uppercase text-[#5e4d41] mb-1">
                Lebar Kertas Struk Thermal
              </div>
              <div className="inline-flex rounded-xl bg-[#2a1d15]/8 p-1">
                {([80, 58] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setReceiptWidthMm(w)}
                    className={`rounded-lg px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                      receiptWidthMm === w ? 'bg-[#3a2619] text-[#f0cfa6]' : 'text-[#5e4d41]'
                    }`}
                  >
                    {w} mm
                  </button>
                ))}
              </div>
            </div>

            <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
              Kunci Layar Kasir Otomatis (Menit, 0 = Mati)
              <input
                type="number"
                min={0}
                max={120}
                step={1}
                value={posIdleLockMinutes}
                onChange={(e) => setPosIdleLockMinutes(e.target.value)}
                className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3.5 py-2 text-xs font-bold tabular-nums text-[#2a1d15]"
              />
            </label>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="min-h-[42px] px-6 rounded-full text-xs font-bold text-[#3b1a08] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingSettings ? 'Menyimpan...' : 'Simpan Profil & Struk'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: PAJAK, JAM & KASIR */}
      {activeTab === 'tax' && (
        <form onSubmit={handleSaveSettingsSubmit} className="space-y-4 max-w-4xl">
          <div className="admin-card p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Percent className="w-4 h-4 text-[#a0673f]" />
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
                Biaya Layanan, Pajak PBJT &amp; Batas Wewenang Kasir
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
                Biaya Layanan (%)
                <input
                  type="number"
                  min={0}
                  max={50}
                  step="0.01"
                  value={servicePct}
                  onChange={(e) => setServicePct(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums text-[#2a1d15]"
                />
              </label>
              <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
                PBJT F&amp;B (%)
                <input
                  type="number"
                  min={0}
                  max={50}
                  step="0.01"
                  value={taxFnbPct}
                  onChange={(e) => setTaxFnbPct(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums text-[#2a1d15]"
                />
              </label>
              <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
                PBJT Hiburan (%)
                <input
                  type="number"
                  min={0}
                  max={50}
                  step="0.01"
                  value={taxHiburanPct}
                  onChange={(e) => setTaxHiburanPct(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums text-[#2a1d15]"
                />
              </label>
              <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
                PBJT Hiburan Khusus (%)
                <input
                  type="number"
                  min={0}
                  max={50}
                  step="0.01"
                  value={taxHiburanKhususPct}
                  onChange={(e) => setTaxHiburanKhususPct(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums text-[#2a1d15]"
                />
              </label>
              <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
                Batas Diskon Kasir (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={cashierMaxDiscountPct}
                  onChange={(e) => setCashierMaxDiscountPct(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums text-[#2a1d15]"
                />
              </label>
              <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
                Wajib Catatan Selisih Kas (Rp)
                <CurrencyInput
                  value={cashVarianceThreshold}
                  onValueChange={setCashVarianceThreshold}
                  ariaLabel="Batas wajib catatan selisih kas (Rp)"
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums text-[#2a1d15]"
                />
              </label>
            </div>
          </div>

          <div className="admin-card p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#a0673f]" />
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
                Jam Operasional, Sesi Biliar &amp; Hari Libur
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
                Jam Buka
                <input
                  type="time"
                  value={openTime}
                  onChange={(e) => setOpenTime(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums text-[#2a1d15]"
                />
              </label>
              <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
                Jam Tutup
                <input
                  type="time"
                  value={closeTime}
                  onChange={(e) => setCloseTime(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums text-[#2a1d15]"
                />
              </label>
              <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
                Batas Ganti Hari (0-23)
                <input
                  type="number"
                  min={0}
                  max={23}
                  step={1}
                  value={dayStartHour}
                  onChange={(e) => setDayStartHour(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums text-[#2a1d15]"
                />
              </label>
              <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
                Minimum Sesi (Menit)
                <input
                  type="number"
                  min={1}
                  max={480}
                  step={1}
                  value={sessionMinMinutes}
                  onChange={(e) => setSessionMinMinutes(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums text-[#2a1d15]"
                />
              </label>
              <label className="block text-[11px] font-semibold uppercase text-[#5e4d41]">
                Pembulatan Sesi (Menit)
                <input
                  type="number"
                  min={1}
                  max={120}
                  step={1}
                  value={sessionRoundUpMinutes}
                  onChange={(e) => setSessionRoundUpMinutes(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums text-[#2a1d15]"
                />
              </label>
            </div>

            <div className="pt-2 border-t border-[#2a1d15]/10 space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#5e4d41]">
                <CalendarDays className="w-3.5 h-3.5 text-[#a0673f]" />
                <span>Hari Libur Nasional (Otomatis Pakai Tarif Akhir Pekan)</span>
              </div>
              <div className="flex gap-2 max-w-sm">
                <input
                  type="date"
                  value={newHolidayDate}
                  onChange={(e) => setNewHolidayDate(e.target.value)}
                  className="flex-1 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs tabular-nums"
                />
                <button
                  type="button"
                  onClick={handleAddHoliday}
                  className="rounded-xl bg-[#3a2619] text-[#f0cfa6] px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {holidays.length === 0 ? (
                  <span className="text-[11px] text-[#5e4d41]">Belum ada tanggal hari libur.</span>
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
                        className="text-[#5e4d41] hover:text-rose-700 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="min-h-[42px] px-6 rounded-full text-xs font-bold text-[#3b1a08] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingSettings ? 'Menyimpan...' : 'Simpan Pajak & Operasional'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 3: QRIS PEMBAYARAN */}
      {activeTab === 'qris' && (
        <form onSubmit={handleSaveSettingsSubmit} className="admin-card p-5 sm:p-6 space-y-4 max-w-3xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <QrCode className="w-4 h-4 text-[#a0673f]" />
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
                QRIS Pembayaran di Layar Kasir
              </h2>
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
                className="rounded-full bg-[#3a2619]/10 hover:bg-[#3a2619]/18 text-[#2a1d15] px-3 py-1 text-[11px] font-semibold cursor-pointer"
              >
                Isi Contoh Kode QRIS Demo
              </button>
            )}
          </div>

          <p className="text-xs text-[#5e4d41] leading-relaxed">
            Anda cukup mengunggah foto QRIS resmi outlet (opsi 1). Jika ingin kasir otomatis
            mengisi nominal tagihan pas saat tamu memindai QRIS, tempelkan teks isi QRIS resmi
            merchant pada opsi 2.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
            <div className="sm:col-span-5 space-y-2.5">
              <div className="text-xs font-semibold text-[#2a1d15]">1. Foto QRIS Statis Outlet</div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-xl bg-[#3a2619] text-[#f0cfa6] px-3.5 py-2 text-xs font-semibold cursor-pointer">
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
                    width={120}
                    height={120}
                    className="w-[120px] h-[120px] object-contain"
                  />
                </div>
              ) : (
                <p className="text-[11px] text-[#5e4d41]">
                  Belum ada gambar QRIS statis terunggah.
                </p>
              )}
            </div>

            <div className="sm:col-span-7 space-y-2">
              <label className="block text-xs font-semibold text-[#2a1d15]">
                2. Teks Kode QRIS Nominal Otomatis (Opsional)
                <textarea
                  rows={4}
                  value={qrisEmvPayload}
                  onChange={(e) => setQrisEmvPayload(e.target.value)}
                  placeholder="Tempel teks hasil pindai QRIS statis merchant (dimulai dengan 000201...)"
                  className="mt-1.5 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-[11px] font-mono text-[#2a1d15]"
                />
              </label>
              {emvValidation &&
                (emvValidation.valid ? (
                  <div className="rounded-xl bg-[#163B28]/10 border border-[#163B28]/25 p-3 flex items-center gap-3 text-[11px] text-[#163B28]">
                    {emvValidation.previewUri && (
                      <img
                        src={emvValidation.previewUri}
                        alt="Pratinjau QRIS Nominal Otomatis"
                        width={56}
                        height={56}
                        className="w-[56px] h-[56px] rounded-lg bg-white p-1 shrink-0"
                      />
                    )}
                    <div>
                      <div className="font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Siap Dipakai: {emvValidation.merchantName} ({emvValidation.merchantCity})
                        </span>
                      </div>
                      <div className="text-[10.5px] opacity-90 mt-0.5">
                        Kasir otomatis menampilkan QRIS dengan nominal pas tanpa perlu internet.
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

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="min-h-[42px] px-6 rounded-full text-xs font-bold text-[#3b1a08] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan QRIS'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 4: STAF & AKSES */}
      {activeTab === 'staff' && (
        <div className="admin-card p-5 sm:p-6 space-y-4 max-w-4xl">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#a0673f]" />
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
                Kelola Akun Staf &amp; PIN Kasir
              </h2>
            </div>
            <span className="text-[11px] font-semibold text-[#5e4d41] tabular-nums">
              {userList.length} akun
            </span>
          </div>

          <form
            onSubmit={handleCreateUser}
            className="rounded-2xl bg-[#fbf5ec]/85 border border-[#2a1d15]/10 p-4 space-y-3"
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#5e4d41]">
              Tambah Staf Baru
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nama lengkap staf"
                className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs"
              />
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as StaffRole)}
                className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs"
              >
                <option value="cashier">Kasir (Aplikasi Kasir)</option>
                <option value="manager">Manajer (Panel Pengelola + PIN Otorisasi)</option>
                <option value="owner">Pemilik (Akses Penuh)</option>
              </select>
              <input
                type="email"
                required={newRole === 'owner' || newRole === 'manager'}
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder={
                  newRole === 'owner' || newRole === 'manager'
                    ? 'Email login admin (wajib)'
                    : 'Email (opsional)'
                }
                className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs"
              />
              <input
                type="text"
                inputMode="numeric"
                required={newRole === 'cashier'}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder={
                  newRole === 'cashier' ? 'PIN Kasir (wajib, 4-6 digit)' : 'PIN Otorisasi (4-6 digit)'
                }
                className="rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-mono"
              />
              {(newRole === 'owner' || newRole === 'manager') && (
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Kata sandi awal admin (min. 8 karakter)"
                  className="sm:col-span-2 rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs"
                />
              )}
            </div>
            <button
              type="submit"
              disabled={creatingUser}
              className="w-full sm:w-auto min-h-[40px] rounded-full bg-[#3a2619] hover:bg-[#4e3422] text-[#f0cfa6] px-5 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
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
                      <div className="text-[11px] text-[#5e4d41] mt-0.5">
                        {u.email ? u.email : 'Masuk Kasir via PIN'}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingUserId(null) : startEditUser(u))}
                        className="rounded-full bg-[#2a1d15]/7 hover:bg-[#2a1d15]/14 text-[#2a1d15] px-3 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3 text-[#a0673f]" />
                        <span>{isEditing ? 'Tutup' : 'Ubah / PIN'}</span>
                      </button>

                      {u.id === currentUser.id ? (
                        <span className="rounded-full bg-[#3a2619] text-[#f0cfa6] px-3 py-1.5 text-[11px] font-semibold">
                          Anda (Aktif)
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={togglingUserId === u.id}
                          onClick={() => void handleToggleUser(u)}
                          className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50 cursor-pointer ${
                            confirmDeactivateId === u.id
                              ? 'bg-rose-600 text-white'
                              : u.active
                                ? 'bg-[#163B28]/14 text-[#163B28] hover:bg-[#163B28]/22'
                                : 'bg-rose-500/15 text-rose-700 hover:bg-rose-500/25'
                          }`}
                        >
                          {togglingUserId === u.id
                            ? 'Memproses...'
                            : confirmDeactivateId === u.id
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
                      className="rounded-2xl bg-[#fbf5ec] border border-[#a0673f]/25 p-3.5 space-y-2.5"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
                            <option value="owner">Pemilik</option>
                            {editOrigRole === 'kitchen' && <option value="kitchen">Dapur</option>}
                          </select>
                        </label>
                        <label className="block text-[11px] font-semibold text-[#5c4536]">
                          Email Admin
                          <input
                            type="email"
                            required={editRole === 'owner' || editRole === 'manager'}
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
                              placeholder={
                                editOrigRole !== 'owner' && editOrigRole !== 'manager'
                                  ? 'Wajib diisi untuk peran Manajer/Pemilik'
                                  : 'Biarkan kosong jika tetap'
                              }
                              className="mt-1 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-1.5 text-xs font-normal text-[#2a1d15]"
                            />
                          </label>
                        )}
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingUserId(null)}
                          className="rounded-full px-3 py-1.5 text-[11px] font-semibold text-[#5e4d41] hover:text-[#2a1d15] cursor-pointer"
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
        </div>
      )}

      {/* TAB 5: AKUN SAYA */}
      {activeTab === 'account' && changePasswordCard}
    </div>
  );
}
