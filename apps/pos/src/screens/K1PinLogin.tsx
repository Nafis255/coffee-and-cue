import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Delete, KeyRound, Link2, Lock, ShieldCheck } from 'lucide-react';
import { ManagerPinModal } from '../components/ManagerPinModal.js';
import { posAsset } from '../lib/assets.js';
import { checkPinLockout, recordPinAttempt, type LocalUser } from '../lib/db.js';
import { verifyStaffPin } from '../lib/sync.js';

interface K1PinLoginProps {
  users: LocalUser[];
  theme: 'night' | 'day';
  deviceToken?: string;
  openShiftOwnerName?: string | null;
  lockNotice?: string | null;
  onPairDevice?: (token: string) => Promise<{ ok: boolean; error?: string }>;
  onLoginSuccess: (user: LocalUser) => void;
}

const IS_DEMO_MODE =
  import.meta.env.VITE_DEMO_MODE === 'true' ||
  (import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== 'false');

const ROLE_LABELS: Record<LocalUser['role'], string> = {
  owner: 'Pemilik',
  manager: 'Manajer',
  cashier: 'Kasir',
  kitchen: 'Dapur',
};

export function K1PinLogin({
  users,
  theme,
  deviceToken = '',
  openShiftOwnerName,
  lockNotice,
  onPairDevice,
  onLoginSuccess,
}: K1PinLoginProps) {
  const [selectedUserId, setSelectedUserId] = useState<string>(users[0]?.id ?? '');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [lockRemainingSec, setLockRemainingSec] = useState<number>(0);
  const [showPairing, setShowPairing] = useState(false);
  const [showPairManagerModal, setShowPairManagerModal] = useState(false);
  const [pairTokenInput, setPairTokenInput] = useState(deviceToken);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairFeedback, setPairFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const isNight = theme === 'night';
  const activeUsers = users.filter((u) => u.active && u.role !== 'kitchen');
  const needsInitialPairing = activeUsers.length === 0 || !deviceToken;
  const pairingOpen = showPairing || needsInitialPairing;
  const selectedUser = activeUsers.find((u) => u.id === selectedUserId) ?? activeUsers[0];
  const hasKnownDemoPin = Boolean(IS_DEMO_MODE && selectedUser?.pin && selectedUser.pin.length >= 4);

  useEffect(() => {
    setPairTokenInput(deviceToken);
  }, [deviceToken]);

  useEffect(() => {
    if (!selectedUserId && activeUsers[0]?.id) {
      setSelectedUserId(activeUsers[0].id);
    }
  }, [activeUsers, selectedUserId]);

  const handleSubmitPairing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onPairDevice || pairingBusy) return;
    setPairingBusy(true);
    setPairFeedback(null);
    try {
      const res = await onPairDevice(pairTokenInput);
      if (res.ok) {
        setPairFeedback({
          ok: true,
          text: 'Perangkat berhasil terhubung. Daftar staf dan menu terbaru sudah siap.',
        });
        setShowPairing(false);
      } else {
        setPairFeedback({
          ok: false,
          text: res.error ?? 'Gagal menghubungkan perangkat. Periksa kode perangkat dan koneksi.',
        });
      }
    } finally {
      setPairingBusy(false);
    }
  };
  const targetPinLen = hasKnownDemoPin
    ? Math.min(6, Math.max(4, selectedUser!.pin.length))
    : Math.min(6, Math.max(4, pin.length));

  useEffect(() => {
    let active = true;
    const syncLock = async () => {
      if (!selectedUser) return;
      const status = await checkPinLockout(selectedUser.id);
      if (active) setLockRemainingSec(status.locked ? status.remainingSeconds : 0);
    };
    void syncLock();
    const timer = window.setInterval(() => void syncLock(), 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [selectedUser]);

  const verifyPin = useCallback(
    async (candidate: string) => {
      if (!selectedUser || verifying) return;
      const lock = await checkPinLockout(selectedUser.id);
      if (lock.locked) {
        setLockRemainingSec(lock.remainingSeconds);
        setError(`Akun dikunci sementara. Coba lagi dalam ${lock.remainingSeconds} detik.`);
        setPin('');
        return;
      }
      setVerifying(true);
      try {
        const result = await verifyStaffPin(selectedUser, candidate);
        if (result.ok) {
          await recordPinAttempt(selectedUser.id, true);
          onLoginSuccess(result.user);
        } else {
          setPin('');
          const isWrongPinAttempt =
            result.serverRejected || result.message === 'PIN tidak sesuai.';
          if (!isWrongPinAttempt) {
            // Do not count offline/network/policy errors toward the 5-attempt PIN lockout
            setError(result.message);
            return;
          }
          const res = await recordPinAttempt(selectedUser.id, false);
          if (res.locked) {
            setLockRemainingSec(res.remainingSeconds);
            setError('5 kali salah PIN. Akun dikunci sementara selama 5 menit.');
          } else if (result.serverRejected) {
            setError(`${result.message} (${res.fails}/5 percobaan).`);
          } else {
            setError(
              result.message === 'PIN tidak sesuai.'
                ? `PIN tidak sesuai (${res.fails}/5 percobaan).`
                : result.message
            );
          }
        }
      } finally {
        setVerifying(false);
      }
    },
    [selectedUser, verifying, onLoginSuccess]
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (lockRemainingSec > 0 || verifying) return;
      setError(null);
      if (pin.length >= 6) return;
      const next = pin + digit;
      setPin(next);
      if (hasKnownDemoPin && selectedUser && next.length === selectedUser.pin.length) {
        void verifyPin(next);
      }
    },
    [lockRemainingSec, verifying, pin, hasKnownDemoPin, selectedUser, verifyPin]
  );

  const handleBackspace = useCallback(() => {
    setError(null);
    setPin((p) => p.slice(0, -1));
  }, []);

  const handleClear = useCallback(() => {
    setError(null);
    setPin('');
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showPairManagerModal || pairingOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClear();
      } else if (e.key === 'Enter' && pin.length >= 4 && !verifying && lockRemainingSec === 0) {
        e.preventDefault();
        void verifyPin(pin);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPairManagerModal, pairingOpen, handleDigit, handleBackspace, handleClear, pin, verifying, lockRemainingSec, verifyPin]);

  return (
    <div
      className={`min-h-screen flex items-center justify-center p-6 ${
        isNight ? 'bg-pos-night text-[#F5ECE2]' : 'bg-pos-day text-[#1A100A]'
      }`}
    >
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
        {/* Left: Staff Selection */}
        <div className={`rounded-3xl p-7 flex flex-col justify-between ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <div>
            <div className="flex items-center gap-3 mb-6">
              <img
                src={posAsset(isNight ? '/images/logo-mark-white.webp' : '/images/logo-mark-black.webp')}
                alt="Coffee & Cue"
                className="h-11 w-auto object-contain"
              />
              <div>
                <h1 className="font-display text-3xl font-semibold leading-none">Coffee &amp; Cue</h1>
                <p className={`text-xs mt-1 ${isNight ? 'text-[#C8B8A6]' : 'text-[#5C4A3B]'}`}>
                  Terminal Kasir POS · Makassar
                </p>
              </div>
            </div>

            <div className="text-xs font-semibold uppercase tracking-widest text-[#D9A66C] mb-3">
              Pilih Kasir / Staf Aktif
            </div>

            {lockNotice && (
              <div className="mb-3 rounded-2xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2.5 text-xs font-medium leading-relaxed flex items-start gap-2">
                <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{lockNotice}</span>
              </div>
            )}

            {openShiftOwnerName && (
              <div className="mb-3 rounded-2xl border border-[#D9A66C]/35 bg-[#D9A66C]/12 px-3.5 py-2.5 text-xs leading-relaxed">
                Laci kas masih dipegang <strong className="font-semibold">{openShiftOwnerName}</strong>.
                Masuk untuk melanjutkan sementara, atau tutup shift di menu nama kasir kanan atas.
              </div>
            )}

            <div className="space-y-2.5">
              {activeUsers.length === 0 && (
                <div
                  className={`rounded-2xl border p-4 text-xs leading-relaxed ${
                    isNight
                      ? 'border-[#D9A66C]/35 bg-[#D9A66C]/10 text-[#E9DFD4]'
                      : 'border-[#8D5B2B]/30 bg-[#D9A66C]/15 text-[#3A271B]'
                  }`}
                >
                  Perangkat kasir ini belum terhubung ke server outlet. Masukkan{' '}
                  <strong className="font-semibold">Kode Aktivasi Kasir</strong> dari Panel Pengelola
                  (menu Perangkat Kasir) di bawah untuk mengunduh daftar staf dan menu.
                </div>
              )}
              {activeUsers.map((u) => {
                const isSelected = selectedUser?.id === u.id;
                const holdsOpenShift = Boolean(openShiftOwnerName && u.name === openShiftOwnerName);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setSelectedUserId(u.id);
                      setPin('');
                      setError(null);
                    }}
                    className={`w-full flex items-center justify-between rounded-2xl px-4 py-3.5 text-left transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#D9A66C] text-[#1A100A] shadow-md'
                        : isNight
                          ? 'bg-white/5 hover:bg-white/10 text-[#F5ECE2]'
                          : 'bg-[#1A100A]/5 hover:bg-[#1A100A]/10 text-[#1A100A]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{u.name}</span>
                        {holdsOpenShift && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                              isSelected
                                ? 'bg-[#1A100A]/18 text-[#1A100A]'
                                : isNight
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-emerald-100 text-emerald-900'
                            }`}
                          >
                            Shift Aktif
                          </span>
                        )}
                      </div>
                      <div className={`text-xs ${isSelected ? 'text-[#1A100A]/75' : 'opacity-65'}`}>
                        {ROLE_LABELS[u.role] ?? u.role}
                      </div>
                    </div>
                    {IS_DEMO_MODE && u.pin && (
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums ${
                          isSelected
                            ? 'bg-[#1A100A]/15 text-[#1A100A]'
                            : isNight
                              ? 'bg-white/10 text-[#D9A66C]'
                              : 'bg-[#1A100A]/10 text-[#5C4A3B]'
                        }`}
                      >
                        Demo PIN: {u.pin}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {pairingOpen && onPairDevice && (
              <form
                onSubmit={(e) => void handleSubmitPairing(e)}
                className={`mt-4 rounded-2xl border p-4 space-y-2.5 ${
                  isNight
                    ? 'border-white/12 bg-black/25'
                    : 'border-[#1A100A]/12 bg-white/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                      isNight ? 'text-[#D9A66C]' : 'text-[#7C4A1D]'
                    }`}
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Hubungkan Perangkat Kasir
                  </span>
                  {!needsInitialPairing && (
                    <button
                      type="button"
                      onClick={() => setShowPairing(false)}
                      className="text-[11px] underline opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      Tutup
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  value={pairTokenInput}
                  onChange={(e) => setPairTokenInput(e.target.value)}
                  placeholder="Tempel kode aktivasi kasir dari Panel Pengelola..."
                  autoComplete="off"
                  className={`w-full rounded-xl border px-3 py-2 text-xs font-mono outline-none ${
                    isNight
                      ? 'border-white/15 bg-black/35 text-[#F5ECE2] placeholder:text-[#9D8C7C]'
                      : 'border-[#1A100A]/15 bg-white text-[#1A100A] placeholder:text-[#7D6A5A]'
                  }`}
                />
                {pairFeedback && (
                  <p
                    className={`text-[11px] font-semibold ${
                      pairFeedback.ok
                        ? isNight
                          ? 'text-emerald-300'
                          : 'text-emerald-800'
                        : isNight
                          ? 'text-rose-300'
                          : 'text-rose-700'
                    }`}
                  >
                    {pairFeedback.text}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={pairingBusy || !pairTokenInput.trim()}
                  className="w-full h-9 rounded-full bg-[#D9A66C] hover:bg-[#E8C79F] text-[#1A100A] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {pairingBusy ? 'Menghubungkan & Menarik Data...' : 'Hubungkan & Tarik Data Staf'}
                </button>
              </form>
            )}
          </div>

          <div
            className={`mt-6 flex flex-wrap items-center justify-between gap-2 text-xs ${
              isNight ? 'text-[#B5A391]' : 'text-[#6B5746]'
            }`}
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Tetap bisa masuk dan bertransaksi meski internet mati.</span>
            </div>
            {onPairDevice && !pairingOpen && (
              <button
                type="button"
                onClick={() => {
                  setPairFeedback(null);
                  if (deviceToken && activeUsers.some((u) => u.role === 'owner' || u.role === 'manager')) {
                    setShowPairManagerModal(true);
                  } else {
                    setShowPairing(true);
                  }
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D9A66C] hover:underline cursor-pointer"
              >
                <Link2 className="h-3.5 w-3.5" />
                Ganti Perangkat
              </button>
            )}
          </div>
        </div>

        {/* Right: Tactile PIN Pad */}
        <div className={`rounded-3xl p-7 flex flex-col justify-between ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <div className="text-center">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#D9A66C]/15 px-3 py-1 text-xs font-semibold text-[#D9A66C]">
              <KeyRound className="h-3.5 w-3.5" />
              <span>Masuk Kasir</span>
            </div>
            <h2 className="font-display text-2xl font-semibold mt-3">
              {selectedUser ? `Halo, ${selectedUser.name}` : 'Masukkan PIN 4-6 Digit'}
            </h2>

            {/* PIN Dots (supports 4-6 digits) */}
            <div className="mt-5 flex items-center justify-center gap-3">
              {Array.from({ length: targetPinLen }).map((_, idx) => (
                <div
                  key={idx}
                  className={`h-4 w-4 rounded-full transition-all ${
                    idx < pin.length
                      ? 'bg-[#D9A66C] scale-110'
                      : isNight
                        ? 'bg-white/15'
                        : 'bg-[#1A100A]/15'
                  }`}
                />
              ))}
            </div>

            {lockRemainingSec > 0 && (
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-3 py-1 text-xs font-semibold text-rose-400 tabular-nums">
                <Lock className="h-3.5 w-3.5" />
                <span>Terkunci {Math.floor(lockRemainingSec / 60)}m {lockRemainingSec % 60}d</span>
              </p>
            )}

            {error && (
              <p className="mt-3 text-xs font-medium text-red-400" role="alert">
                {error}
              </p>
            )}
          </div>

          <div className="mt-6 grid grid-cols-3 gap-3">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDigit(d)}
                className={`h-14 rounded-2xl text-xl font-semibold tabular-nums transition active:scale-95 cursor-pointer ${
                  isNight
                    ? 'bg-white/6 hover:bg-white/12 text-[#F5ECE2]'
                    : 'bg-[#1A100A]/6 hover:bg-[#1A100A]/12 text-[#1A100A]'
                }`}
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={handleClear}
              className={`h-14 rounded-2xl text-xs font-semibold uppercase tracking-wider transition cursor-pointer ${
                isNight ? 'bg-white/5 hover:bg-white/10 text-[#C8B8A6]' : 'bg-[#1A100A]/5 hover:bg-[#1A100A]/10 text-[#5C4A3B]'
              }`}
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => handleDigit('0')}
              className={`h-14 rounded-2xl text-xl font-semibold tabular-nums transition active:scale-95 cursor-pointer ${
                isNight
                  ? 'bg-white/6 hover:bg-white/12 text-[#F5ECE2]'
                  : 'bg-[#1A100A]/6 hover:bg-[#1A100A]/12 text-[#1A100A]'
              }`}
            >
              0
            </button>
            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Hapus digit"
              className={`h-14 rounded-2xl flex items-center justify-center transition cursor-pointer ${
                isNight ? 'bg-white/5 hover:bg-white/10 text-[#D9A66C]' : 'bg-[#1A100A]/5 hover:bg-[#1A100A]/10 text-[#1A100A]'
              }`}
            >
              <Delete className="h-5 w-5" />
            </button>
          </div>
          {pin.length >= 4 && lockRemainingSec === 0 && (
            <button
              type="button"
              disabled={verifying}
              onClick={() => void verifyPin(pin)}
              className="mt-3 w-full h-11 rounded-full bg-[#D9A66C] text-[#1A100A] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <span>{verifying ? 'Memverifikasi...' : 'Masuk Kasir'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <ManagerPinModal
        open={showPairManagerModal}
        title="Otorisasi Ganti Perangkat Kasir"
        description="Perangkat ini sudah terhubung dengan server. Masukkan PIN Manajer atau Pemilik untuk mengganti Kode Aktivasi Kasir."
        requiredPermission="admin:devices"
        users={users}
        theme={theme}
        onApprove={() => {
          setShowPairManagerModal(false);
          setShowPairing(true);
        }}
        onCancel={() => setShowPairManagerModal(false)}
      />
    </div>
  );
}
