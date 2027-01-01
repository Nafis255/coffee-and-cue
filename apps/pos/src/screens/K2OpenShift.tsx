import { useState } from 'react';
import { ArrowRight, Banknote, LogOut } from 'lucide-react';
import type { LocalUser } from '../lib/db.js';
import { formatRp } from '../lib/sync.js';

export interface PreviousShiftHandover {
  userName: string;
  closedAt: string;
  closingCash: number;
  leftInDrawer: number;
  cashDrop: number;
}

interface K2OpenShiftProps {
  user: LocalUser;
  theme: 'night' | 'day';
  carryOverOrdersCount?: number;
  carryOverTablesCount?: number;
  lastClosedShift?: PreviousShiftHandover | null;
  recoveryNotice?: string | null;
  onOpenShift: (openingCash: number) => Promise<void>;
  onSwitchUser: () => void;
}

const PRESETS = [100_000, 200_000, 300_000, 500_000];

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

export function K2OpenShift({
  user,
  theme,
  carryOverOrdersCount = 0,
  carryOverTablesCount = 0,
  lastClosedShift = null,
  recoveryNotice = null,
  onOpenShift,
  onSwitchUser,
}: K2OpenShiftProps) {
  const [cashText, setCashText] = useState('0');
  const [submitting, setSubmitting] = useState(false);

  const isNight = theme === 'night';
  const parsedCash = Math.max(0, Number.parseInt(cashText || '0', 10));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onOpenShift(parsedCash);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`min-h-screen flex items-center justify-center p-6 ${
        isNight ? 'bg-pos-night text-[#F5ECE2]' : 'bg-pos-day text-[#1A100A]'
      }`}
    >
      <form
        onSubmit={handleSubmit}
        className={`w-full max-w-lg rounded-3xl p-8 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}
      >
        <div className="flex items-center justify-between mb-6">
          <div
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${
              isNight ? 'bg-[#D9A66C]/15 text-[#D9A66C]' : 'bg-[#7C4A1D]/15 text-[#7C4A1D]'
            }`}
          >
            <Banknote className="h-3.5 w-3.5" />
            <span>Buka Shift Kasir</span>
          </div>
          <button
            type="button"
            onClick={onSwitchUser}
            className="min-h-[44px] inline-flex items-center gap-1 px-2 text-xs opacity-80 hover:opacity-100 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Ganti Kasir</span>
          </button>
        </div>

        <h1 className="font-display text-3xl font-semibold">Mulai Shift Hari Ini</h1>
        <p className={`mt-1 text-sm ${isNight ? 'text-[#C8B8A6]' : 'text-[#5C4A3B]'}`}>
          Kasir bertugas: <strong>{user.name}</strong>. Hitung modal uang tunai awal di laci kas sebelum menerima transaksi.
        </p>

        {recoveryNotice && (
          <div
            className={`mt-4 rounded-2xl border px-4 py-3 text-xs leading-relaxed ${
              isNight
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                : 'border-amber-600/40 bg-amber-100 text-amber-950'
            }`}
          >
            <strong className={`font-semibold ${isNight ? 'text-amber-300' : 'text-amber-900'}`}>
              Pemulihan Shift:
            </strong>{' '}
            {recoveryNotice}
          </div>
        )}

        {(carryOverOrdersCount > 0 || carryOverTablesCount > 0) && (
          <div
            className={`mt-4 rounded-2xl border px-4 py-3 text-xs ${
              isNight
                ? 'border-[#D9A66C]/35 bg-[#D9A66C]/12'
                : 'border-[#7C4A1D]/30 bg-amber-50 text-[#2A1D15]'
            }`}
          >
            <strong className={isNight ? 'text-[#D9A66C]' : 'text-[#7C4A1D]'}>
              Serah Terima Shift:
            </strong>{' '}
            Terdapat{' '}
            <strong>{carryOverOrdersCount} pesanan terbuka</strong>
            {carryOverTablesCount > 0 ? (
              <>
                {' '}
                dan <strong>{carryOverTablesCount} meja biliar sedang bermain</strong>
              </>
            ) : null}{' '}
            yang otomatis diteruskan ke shift Anda.
          </div>
        )}

        {lastClosedShift && lastClosedShift.leftInDrawer > 0 && (
          <div
            className={`mt-4 rounded-2xl border px-4 py-3 text-xs ${
              isNight
                ? 'border-white/12 bg-black/25 text-[#E5D7C6]'
                : 'border-[#1A100A]/12 bg-white/70 text-[#2E2018]'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5 leading-relaxed">
                <div className={`font-semibold ${isNight ? 'text-[#D9A66C]' : 'text-[#7C4A1D]'}`}>
                  Serah Terima Modal
                </div>
                <div className="tabular-nums">
                  Shift sebelumnya (<strong>{lastClosedShift.userName}</strong>) meninggalkan{' '}
                  <strong>{formatRp(lastClosedShift.leftInDrawer)}</strong> di laci.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCashText(String(lastClosedShift.leftInDrawer))}
                className={`min-h-[44px] shrink-0 rounded-full border px-3.5 py-1.5 text-[11px] font-semibold transition cursor-pointer tabular-nums ${
                  isNight
                    ? 'bg-[#D9A66C]/20 border-[#D9A66C]/45 text-[#D9A66C] hover:bg-[#D9A66C] hover:text-[#1A100A]'
                    : 'bg-[#7C4A1D]/15 border-[#7C4A1D]/35 text-[#7C4A1D] hover:bg-[#7C4A1D] hover:text-white'
                }`}
              >
                Pakai {formatRp(lastClosedShift.leftInDrawer)}
              </button>
            </div>
          </div>
        )}

        <div className="mt-6">
          <label
            className={`block text-xs font-semibold uppercase tracking-wider mb-2 ${
              isNight ? 'text-[#D9A66C]' : 'text-[#7C4A1D]'
            }`}
          >
            Modal Kas Awal di Laci
          </label>
          <div
            className={`flex items-center rounded-2xl px-4 py-3 transition ${
              isNight
                ? 'bg-black/35 border border-[#D9A66C]/25 focus-within:border-[#D9A66C]'
                : 'bg-white/80 border border-[#1A100A]/15 focus-within:border-[#1A100A]'
            }`}
          >
            <span className="text-lg font-semibold opacity-60 mr-2 select-none">Rp</span>
            <input
              type="text"
              inputMode="numeric"
              placeholder="0"
              value={formatInputNumber(cashText)}
              onChange={(e) => setCashText(cleanDigits(e.target.value))}
              className={`w-full bg-transparent text-2xl font-bold tabular-nums outline-none ${
                isNight ? 'text-[#F5ECE2]' : 'text-[#1A100A]'
              }`}
            />
            {parsedCash > 0 && (
              <button
                type="button"
                onClick={() => setCashText('0')}
                className="ml-2 shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold opacity-65 hover:opacity-100 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {PRESETS.map((amount) => (
            <button
              key={amount}
              type="button"
              onClick={() => setCashText(String(amount))}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold tabular-nums transition cursor-pointer ${
                parsedCash === amount
                  ? 'bg-[#D9A66C] text-[#1A100A]'
                  : isNight
                    ? 'bg-white/5 hover:bg-white/10 text-[#E5D7C6]'
                    : 'bg-[#1A100A]/5 hover:bg-[#1A100A]/10 text-[#1A100A]'
              }`}
            >
              {formatRp(amount)}
            </button>
          ))}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="mt-7 w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#D9A66C] py-3.5 px-6 text-sm font-bold text-[#1A100A] shadow-lg transition hover:brightness-105 disabled:opacity-50 cursor-pointer"
        >
          <span>{submitting ? 'Membuka Shift...' : 'Buka Shift & Masuk Kasir'}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
