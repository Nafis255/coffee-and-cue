import { useEffect, useState } from 'react';
import { can, type PermissionAction } from '@coffee-and-cue/shared';
import { KeyRound, ShieldAlert, X } from 'lucide-react';
import { checkPinLockout, recordPinAttempt, type LocalUser } from '../lib/db.js';
import { verifyStaffPin } from '../lib/sync.js';

interface ManagerPinModalProps {
  open: boolean;
  title: string;
  description: string;
  requiredPermission: PermissionAction;
  users: LocalUser[];
  theme: 'night' | 'day';
  onApprove: (approver: LocalUser) => void;
  onCancel: () => void;
}

const IS_DEMO_MODE =
  import.meta.env.VITE_DEMO_MODE === 'true' ||
  (import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== 'false');

export function ManagerPinModal({
  open,
  title,
  description,
  requiredPermission,
  users,
  theme,
  onApprove,
  onCancel,
}: ManagerPinModalProps) {
  const approvers = users.filter((u) => u.active && can(u.role, requiredPermission));
  const [selectedId, setSelectedId] = useState<string>(approvers[0]?.id ?? '');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedId(approvers[0]?.id ?? '');
      setPin('');
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const isDark = theme === 'night';
  const selected = approvers.find((u) => u.id === selectedId) ?? approvers[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) {
      setError('Tidak ada akun manajer/pemilik aktif di perangkat ini.');
      return;
    }
    const lock = await checkPinLockout(selected.id);
    if (lock.locked) {
      setError(`PIN ${selected.name} dikunci sementara (${Math.ceil(lock.remainingSeconds / 60)} menit).`);
      return;
    }
    const result = await verifyStaffPin(selected, pin, { mode: 'approve' });
    if (result.ok) {
      await recordPinAttempt(selected.id, true);
      onApprove(result.user);
    } else {
      setPin('');
      const isWrongPinAttempt = result.serverRejected || result.message === 'PIN tidak sesuai.';
      if (!isWrongPinAttempt) {
        setError(result.message);
        return;
      }
      const res = await recordPinAttempt(selected.id, false);
      if (res.locked) {
        setError(`5x salah PIN. Akun ${selected.name} dikunci selama 5 menit.`);
      } else {
        setError(
          result.message === 'PIN tidak sesuai.'
            ? `PIN manajer tidak sesuai (${res.fails}/5 percobaan).`
            : `${result.message} (${res.fails}/5 percobaan).`
        );
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className={`w-full max-w-md rounded-3xl p-6 space-y-4 border shadow-2xl ${
          isDark
            ? 'bg-[#18100C] text-[#F5ECE2] border-[#D9A66C]/25'
            : 'bg-[#FBF7F1] text-[#1E130D] border-[#2a1d15]/15'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-10 h-10 rounded-2xl grid place-items-center shrink-0 ${
                isDark ? 'bg-[#D9A66C]/20 text-[#D9A66C]' : 'bg-[#7C4A1D]/15 text-[#7C4A1D]'
              }`}
            >
              <ShieldAlert className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display text-2xl font-semibold leading-tight">{title}</h2>
              <p className="text-xs opacity-80 mt-0.5">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Tutup"
            className={`w-11 h-11 rounded-full grid place-items-center cursor-pointer ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-black/10'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className={`rounded-2xl border px-3.5 py-2.5 text-xs font-semibold ${
              isDark
                ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                : 'bg-rose-100 border-rose-300 text-rose-800'
            }`}
          >
            {error}
          </div>
        )}

        <div className="space-y-3">
          <label className="block text-xs font-semibold">
            Penyetuju (Manajer / Pemilik)
            <select
              value={selected?.id ?? ''}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setPin('');
                setError(null);
              }}
              className={`mt-1.5 w-full rounded-2xl px-3.5 py-2.5 text-xs font-semibold border ${
                isDark
                  ? 'bg-[#120C09] border-white/15 text-[#F5ECE2]'
                  : 'bg-white border-[#2a1d15]/15 text-[#1E130D]'
              }`}
            >
              {approvers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role === 'owner' ? 'Pemilik' : 'Manajer'}
                  {IS_DEMO_MODE && u.pin ? ` · Demo PIN: ${u.pin}` : ''})
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-semibold">
            PIN Otorisasi (4-6 Digit)
            <div className="relative mt-1.5">
              <KeyRound className="w-4 h-4 opacity-60 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4,6}"
                maxLength={6}
                autoFocus
                required
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Masukkan PIN Manajer"
                className={`w-full rounded-2xl pl-10 pr-4 py-2.5 text-sm font-semibold tracking-widest tabular-nums border ${
                  isDark
                    ? 'bg-[#120C09] border-white/15 text-[#F5ECE2]'
                    : 'bg-white border-[#2a1d15]/15 text-[#1E130D]'
                }`}
              />
            </div>
          </label>
        </div>

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 min-h-[42px] rounded-full text-xs font-semibold border border-current/20 hover:bg-white/5 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={pin.length < 4}
            className="flex-1 min-h-[42px] rounded-full text-xs font-bold bg-[#D9A66C] text-[#1A100A] disabled:opacity-45 cursor-pointer"
          >
            Setujui &amp; Tandatangani
          </button>
        </div>
      </form>
    </div>
  );
}
