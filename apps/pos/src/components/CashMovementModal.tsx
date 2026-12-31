import { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Trash2, Wallet, X } from 'lucide-react';
import type { LocalCashMovement, LocalUser } from '../lib/db.js';
import { formatRp } from '../lib/sync.js';
import { ManagerPinModal } from './ManagerPinModal.js';

interface CashMovementModalProps {
  open: boolean;
  theme: 'night' | 'day';
  movements: LocalCashMovement[];
  requiresManagerPin?: boolean;
  users?: LocalUser[];
  onAdd: (
    entry: { type: 'in' | 'out'; amount: number; reason: string },
    approver?: LocalUser
  ) => Promise<void>;
  onDelete: (id: string, approver?: LocalUser) => Promise<void>;
  onClose: () => void;
}

const OUT_PRESETS = [
  'Beli Es Batu / Galon',
  'Bayar Kurir / COD',
  'Belanja Bahan Dadakan',
  'Setor Sebagian ke Brankas',
];

const IN_PRESETS = ['Tambah Uang Kembalian', 'Modal Tambahan Manajer'];

function cleanDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

function formatInputNumber(digits: string): string {
  if (!digits) return '';
  const n = Number.parseInt(digits, 10);
  return Number.isFinite(n) ? n.toLocaleString('id-ID') : '';
}

export function CashMovementModal({
  open,
  theme,
  movements,
  requiresManagerPin = false,
  users = [],
  onAdd,
  onDelete,
  onClose,
}: CashMovementModalProps) {
  const [type, setType] = useState<'out' | 'in'>('out');
  const [amountText, setAmountText] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<
    | { kind: 'add'; entry: { type: 'in' | 'out'; amount: number; reason: string } }
    | { kind: 'delete'; id: string }
    | null
  >(null);

  useEffect(() => {
    if (open) {
      setType('out');
      setAmountText('');
      setReason('');
      setError(null);
      setConfirmDeleteId(null);
      setPendingAction(null);
    }
  }, [open]);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const t = window.setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => window.clearTimeout(t);
  }, [confirmDeleteId]);

  useEffect(() => {
    if (!open || pendingAction !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, pendingAction, onClose]);

  if (!open) return null;

  const isDark = theme === 'night';
  const amount = Math.max(0, Number.parseInt(amountText || '0', 10));
  const presets = type === 'out' ? OUT_PRESETS : IN_PRESETS;

  const executeAdd = async (
    entry: { type: 'in' | 'out'; amount: number; reason: string },
    approver?: LocalUser
  ) => {
    setError(null);
    setSubmitting(true);
    try {
      await onAdd(entry, approver);
      setAmountText('');
      setReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan catatan kas.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0) {
      setError('Masukkan nominal uang terlebih dahulu.');
      return;
    }
    if (!reason.trim()) {
      setError('Pilih atau tulis keterangan singkat.');
      return;
    }
    const entry = { type, amount, reason: reason.trim() };
    if (requiresManagerPin) {
      setPendingAction({ kind: 'add', entry });
      return;
    }
    await executeAdd(entry);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Kas Masuk dan Keluar"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div
        className={`w-full max-w-lg rounded-3xl p-6 border shadow-2xl max-h-[90vh] overflow-y-auto ${
          isDark
            ? 'bg-[#18100C] text-[#F5ECE2] border-[#D9A66C]/25'
            : 'bg-[#FBF7F1] text-[#1E130D] border-[#2a1d15]/15'
        }`}
      >
        <div className="flex items-start justify-between gap-3 mb-5">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-10 h-10 rounded-2xl grid place-items-center shrink-0 ${
                isDark ? 'bg-[#D9A66C]/20 text-[#D9A66C]' : 'bg-[#7C4A1D]/15 text-[#7C4A1D]'
              }`}
            >
              <Wallet className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display text-2xl font-semibold leading-tight">
                Kas Masuk / Keluar
              </h2>
              <p className="text-xs opacity-75 mt-0.5">
                Otomatis dihitung dalam rekap laci saat tutup shift.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className={`w-11 h-11 rounded-full grid place-items-center cursor-pointer ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-black/10'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setType('out');
                setReason('');
                setError(null);
              }}
              className={`min-h-[44px] rounded-2xl px-3.5 py-2.5 text-xs font-semibold border flex items-center justify-center gap-1.5 transition cursor-pointer ${
                type === 'out'
                  ? isDark
                    ? 'bg-rose-500/20 border-rose-400 text-rose-300'
                    : 'bg-rose-100 border-rose-600/45 text-rose-800'
                  : isDark
                    ? 'bg-black/25 border-white/12 text-[#C8B8A6] hover:bg-white/8'
                    : 'bg-white border-[#1A100A]/15 text-[#4A372B] hover:bg-black/5'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>Kas Keluar (-)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setType('in');
                setReason('');
                setError(null);
              }}
              className={`min-h-[44px] rounded-2xl px-3.5 py-2.5 text-xs font-semibold border flex items-center justify-center gap-1.5 transition cursor-pointer ${
                type === 'in'
                  ? isDark
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                    : 'bg-emerald-100 border-emerald-700/45 text-emerald-900'
                  : isDark
                    ? 'bg-black/25 border-white/12 text-[#C8B8A6] hover:bg-white/8'
                    : 'bg-white border-[#1A100A]/15 text-[#4A372B] hover:bg-black/5'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4" />
              <span>Kas Masuk (+)</span>
            </button>
          </div>

          <div>
            <label
              htmlFor="cash-movement-amount"
              className="block text-xs font-semibold uppercase tracking-wider opacity-70 mb-1.5"
            >
              Nominal
            </label>
            <div
              className={`flex items-center rounded-2xl px-4 py-3 transition ${
                isDark
                  ? 'bg-black/35 border border-white/15 focus-within:border-[#D9A66C]'
                  : 'bg-white border border-[#1A100A]/15 focus-within:border-[#1A100A]'
              }`}
            >
              <span className="text-base font-semibold opacity-60 mr-2 select-none">Rp</span>
              <input
                id="cash-movement-amount"
                type="text"
                inputMode="numeric"
                placeholder="0"
                value={formatInputNumber(amountText)}
                onChange={(e) => {
                  setAmountText(cleanDigits(e.target.value));
                  if (error) setError(null);
                }}
                className={`w-full bg-transparent text-xl font-bold tabular-nums outline-none ${
                  isDark ? 'text-[#F5EFE6]' : 'text-[#1A100A]'
                }`}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="cash-movement-reason"
              className="block text-xs font-semibold uppercase tracking-wider opacity-70 mb-1.5"
            >
              Keterangan
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {presets.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setReason(item);
                    if (error) setError(null);
                  }}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    reason === item
                      ? 'bg-[#D9A66C] text-[#1A100A]'
                      : isDark
                        ? 'bg-white/8 hover:bg-white/15 text-[#E5D7C6]'
                        : 'bg-[#1A100A]/8 hover:bg-[#1A100A]/15 text-[#1A100A]'
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
            <input
              id="cash-movement-reason"
              type="text"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError(null);
              }}
              placeholder={
                type === 'out'
                  ? 'Contoh: Beli es batu 2 kantong'
                  : 'Contoh: Tambahan receh 5rb-an dari manajer'
              }
              className={`w-full rounded-2xl px-3.5 py-2.5 text-xs outline-none border ${
                isDark
                  ? 'bg-black/35 border-white/15 text-[#F5EFE6] focus:border-[#D9A66C]'
                  : 'bg-white border-[#1A100A]/15 text-[#1A100A] focus:border-[#1A100A]'
              }`}
            />
          </div>

          {error && (
            <p className="text-xs font-semibold text-rose-400" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-full bg-[#D9A66C] py-3 text-sm font-bold text-[#1A100A] shadow-lg transition hover:brightness-105 disabled:opacity-40 cursor-pointer"
          >
            {submitting
              ? 'Menyimpan...'
              : type === 'out'
                ? 'Simpan Kas Keluar'
                : 'Simpan Kas Masuk'}
          </button>
        </form>

        {movements.length > 0 && (
          <div className="mt-5 pt-4 border-t border-white/10">
            <div className="text-xs font-semibold uppercase tracking-wider opacity-70 mb-2.5">
              Catatan Shift Ini ({movements.length})
            </div>
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {[...movements].reverse().map((mv) => {
                const isConfirming = confirmDeleteId === mv.id;
                return (
                  <div
                    key={mv.id}
                    className={`flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-xs ${
                      isDark ? 'bg-black/25' : 'bg-black/5'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{mv.reason}</div>
                      <div className="text-[11px] opacity-65">
                        {mv.actorName} ·{' '}
                        {new Date(mv.createdAt).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-bold tabular-nums ${
                          mv.type === 'in' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {mv.type === 'in' ? '+' : '-'}
                        {formatRp(mv.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (isConfirming) {
                            setConfirmDeleteId(null);
                            if (requiresManagerPin) {
                              setPendingAction({ kind: 'delete', id: mv.id });
                            } else {
                              void onDelete(mv.id);
                            }
                          } else {
                            setConfirmDeleteId(mv.id);
                          }
                        }}
                        className={`rounded-full px-2 py-1 text-[11px] font-semibold transition cursor-pointer ${
                          isConfirming
                            ? 'bg-rose-500 text-white'
                            : 'opacity-60 hover:opacity-100 hover:bg-white/10'
                        }`}
                        title={isConfirming ? 'Klik lagi untuk menghapus' : 'Hapus catatan'}
                      >
                        {isConfirming ? 'Hapus?' : <Trash2 className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <ManagerPinModal
        open={pendingAction !== null}
        title="Persetujuan Perubahan Kas Shift Lain"
        description="Shift ini dibuka oleh kasir lain. Masukkan PIN Manajer atau Pemilik untuk mencatat atau menghapus kas masuk/keluar."
        requiredPermission="admin:reports"
        users={users}
        theme={theme}
        onCancel={() => setPendingAction(null)}
        onApprove={(approver) => {
          if (!pendingAction) return;
          const act = pendingAction;
          setPendingAction(null);
          if (act.kind === 'add') {
            void executeAdd(act.entry, approver);
          } else {
            void onDelete(act.id, approver);
          }
        }}
      />
    </div>
  );
}
