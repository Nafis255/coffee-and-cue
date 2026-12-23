import { useState } from 'react';
import { ArrowRight, Banknote, LogOut } from 'lucide-react';
import type { LocalUser } from '../lib/db.js';
import { formatRp } from '../lib/sync.js';

interface K2OpenShiftProps {
  user: LocalUser;
  theme: 'night' | 'day';
  carryOverOrdersCount?: number;
  carryOverTablesCount?: number;
  onOpenShift: (openingCash: number) => Promise<void>;
  onSwitchUser: () => void;
}

const PRESETS = [300_000, 500_000, 1_000_000, 1_500_000];

export function K2OpenShift({
  user,
  theme,
  carryOverOrdersCount = 0,
  carryOverTablesCount = 0,
  onOpenShift,
  onSwitchUser,
}: K2OpenShiftProps) {
  const [cashText, setCashText] = useState('500000');
  const [submitting, setSubmitting] = useState(false);

  const isNight = theme === 'night';
  const parsedCash = Math.max(0, Number.parseInt(cashText.replace(/\D/g, '') || '0', 10));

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
        isNight ? 'bg-pos-night text-[#F5EFE6]' : 'bg-pos-day text-[#1A100A]'
      }`}
    >
      <form
        onSubmit={handleSubmit}
        className={`w-full max-w-lg rounded-3xl p-8 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}
      >
        <div className="flex items-center justify-between mb-6">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#D9A66C]/15 px-3 py-1 text-xs font-semibold text-[#D9A66C]">
            <Banknote className="h-3.5 w-3.5" />
            <span>K2 · Buka Shift Kasir</span>
          </div>
          <button
            type="button"
            onClick={onSwitchUser}
            className="inline-flex items-center gap-1 text-xs opacity-70 hover:opacity-100 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Ganti Kasir</span>
          </button>
        </div>

        <h1 className="font-display text-3xl font-semibold">Mulai Shift Hari Ini</h1>
        <p className={`mt-1 text-sm ${isNight ? 'text-[#C8B8A6]' : 'text-[#5C4A3B]'}`}>
          Kasir bertugas: <strong>{user.name}</strong>. Hitung modal uang tunai awal di laci kas sebelum menerima transaksi.
        </p>

        {(carryOverOrdersCount > 0 || carryOverTablesCount > 0) && (
          <div className="mt-4 rounded-2xl border border-[#D9A66C]/35 bg-[#D9A66C]/12 px-4 py-3 text-xs">
            <strong className="text-[#D9A66C]">Serah Terima Shift (POS-10):</strong> Terdapat{' '}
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

        <div className="mt-6">
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#D9A66C] mb-2">
            Modal Kas Awal (Rupiah)
          </label>
          <input
            type="text"
            inputMode="numeric"
            value={cashText}
            onChange={(e) => setCashText(e.target.value.replace(/\D/g, ''))}
            className={`w-full rounded-2xl px-4 py-3.5 text-2xl font-bold tabular-nums outline-none transition ${
              isNight
                ? 'bg-black/35 border border-[#D9A66C]/25 text-[#F5EFE6] focus:border-[#D9A66C]'
                : 'bg-white/80 border border-[#1A100A]/15 text-[#1A100A] focus:border-[#1A100A]'
            }`}
          />
          <div className="mt-1.5 text-xs font-semibold tabular-nums text-[#D9A66C]">
            Terbaca: {formatRp(parsedCash)}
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
