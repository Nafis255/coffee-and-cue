import { useMemo, useState } from 'react';
import { CheckCircle2, AlertTriangle, Wallet } from 'lucide-react';
import type { LocalOrder, LocalShift, LocalUser } from '../lib/db.js';
import { formatRp } from '../lib/sync.js';

interface K8CloseShiftProps {
  shift: LocalShift;
  activeUser: LocalUser;
  shiftOwnerName?: string;
  orders: LocalOrder[];
  theme: 'night' | 'day';
  varianceNoteThreshold?: number;
  onCloseShift: (closingCash: number, closeNote: string) => Promise<void>;
}

export function K8CloseShift({
  shift,
  activeUser,
  shiftOwnerName,
  orders,
  theme,
  varianceNoteThreshold = 10_000,
  onCloseShift,
}: K8CloseShiftProps) {
  const isNight = theme === 'night';
  const ownerName = shiftOwnerName ?? shift.userName;
  const isDifferentCloser = shift.userId !== activeUser.id;
  const openOrders = useMemo(() => orders.filter((o) => o.status === 'open'), [orders]);
  const openCount = openOrders.length;
  const runningTableCount = useMemo(
    () => openOrders.filter((o) => (o.sessions ?? []).some((s) => s.endedAt === null)).length,
    [openOrders]
  );

  // ADR-10: attribute payments by payment.shiftId (fallback order.shiftId) & subtract cash voids in this shift
  const summary = useMemo(() => {
    let paidCount = 0;
    let voidCount = 0;
    let cashSales = 0;
    let cashVoidRefunds = 0;
    let qrisSales = 0;
    let transferSales = 0;
    let debitSales = 0;

    for (const o of orders) {
      if (o.status === 'paid') {
        let contributedToThisShift = false;
        for (const pm of o.payments) {
          if ((pm.shiftId ?? o.shiftId) !== shift.id) continue;
          contributedToThisShift = true;
          if (pm.method === 'cash') cashSales += pm.amount;
          if (pm.method === 'qris') qrisSales += pm.amount;
          if (pm.method === 'transfer') transferSales += pm.amount;
          if (pm.method === 'debit') debitSales += pm.amount;
        }
        if (contributedToThisShift) paidCount += 1;
      } else if (o.status === 'void' && (o.voidedShiftId ?? o.shiftId) === shift.id) {
        voidCount += 1;
        if (o.paidAt) {
          for (const pm of o.payments) {
            if (pm.method === 'cash') cashVoidRefunds += pm.amount;
          }
        }
      }
    }

    const expectedCash = shift.openingCash + cashSales - cashVoidRefunds;
    return {
      paidCount,
      voidCount,
      cashSales,
      cashVoidRefunds,
      qrisSales,
      transferSales,
      debitSales,
      totalSales: cashSales + qrisSales + transferSales + debitSales,
      expectedCash,
    };
  }, [orders, shift.id, shift.openingCash]);

  const [countedText, setCountedText] = useState(String(summary.expectedCash));
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const countedCash = Math.max(0, Number.parseInt(countedText.replace(/\D/g, '') || '0', 10));
  const variance = countedCash - summary.expectedCash;
  const requiresNote = Math.abs(variance) > varianceNoteThreshold;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requiresNote && !note.trim()) {
      setNoteError(
        `Selisih kas melampaui ${formatRp(varianceNoteThreshold)}. Catatan penjelasan wajib diisi (PRD §8.4).`
      );
      return;
    }
    setNoteError(null);
    setSubmitting(true);
    try {
      await onCloseShift(countedCash, note.trim());
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl p-4">
      <div className="mb-5">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#D9A66C]/15 px-3 py-1 text-xs font-semibold text-[#D9A66C]">
          <Wallet className="h-3.5 w-3.5" />
          <span>K8 · Tutup Shift &amp; Rekonsiliasi Kas</span>
        </div>
        <h1 className="mt-2 font-display text-3xl font-semibold">Ringkasan Shift {ownerName}</h1>
        <p className="text-xs opacity-70 mt-1">
          Dibuka oleh {ownerName} pukul{' '}
          {new Date(shift.openedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}
          {isDifferentCloser ? ` · Ditutup oleh ${activeUser.name}` : ''}
        </p>
      </div>

      {isDifferentCloser && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-[#D9A66C]/40 bg-[#D9A66C]/12 p-4 text-xs leading-relaxed">
          <AlertTriangle className="h-5 w-5 shrink-0 text-[#D9A66C] mt-0.5" />
          <div>
            Shift laci kas ini dibuka oleh <strong>{ownerName}</strong> dan belum ditutup saat ganti kasir.
            Anda saat ini masuk sebagai <strong>{activeUser.name}</strong>. Setelah shift ini ditutup,
            Anda dapat membuka shift baru atas nama Anda sendiri.
          </div>
        </div>
      )}

      {openCount > 0 && (
        <div className="mb-5 flex items-center gap-3 rounded-2xl border border-[#D9A66C]/40 bg-[#D9A66C]/12 p-4 text-xs">
          <AlertTriangle className="h-5 w-5 shrink-0 text-[#D9A66C]" />
          <span>
            Masih ada <strong>{openCount} pesanan terbuka</strong>
            {runningTableCount > 0 ? ` (${runningTableCount} meja biliar berjalan)` : ''}. Sesuai
            kebijakan serah-terima shift (ADR-10), Anda tetap dapat menutup shift ini dan seluruh
            pesanan terbuka akan diteruskan ke kasir shift berikutnya.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Left: Expected Summary */}
        <div className={`rounded-3xl p-6 space-y-3 text-sm ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <h2 className="font-display text-2xl font-semibold">Rekap Sistem</h2>
          <div className="space-y-2 text-xs pt-2 border-t border-white/10">
            <div className="flex justify-between">
              <span className="opacity-70">Transaksi Lunas / Void</span>
              <span className="tabular-nums font-semibold">
                {summary.paidCount} lunas · {summary.voidCount} void
              </span>
            </div>
            <div className="flex justify-between">
              <span className="opacity-70">Modal Kas Awal</span>
              <span className="tabular-nums font-semibold">{formatRp(shift.openingCash)}</span>
            </div>
            <div className="flex justify-between">
              <span className="opacity-70">Penjualan Tunai</span>
              <span className="tabular-nums font-semibold">{formatRp(summary.cashSales)}</span>
            </div>
            {summary.cashVoidRefunds > 0 && (
              <div className="flex justify-between text-rose-400">
                <span>Pengembalian Tunai (Void Lunas)</span>
                <span className="tabular-nums font-semibold">-{formatRp(summary.cashVoidRefunds)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="opacity-70">QRIS</span>
              <span className="tabular-nums">{formatRp(summary.qrisSales)}</span>
            </div>
            <div className="flex justify-between">
              <span className="opacity-70">Transfer</span>
              <span className="tabular-nums">{formatRp(summary.transferSales)}</span>
            </div>
            <div className="flex justify-between">
              <span className="opacity-70">Kartu Debit</span>
              <span className="tabular-nums">{formatRp(summary.debitSales)}</span>
            </div>
          </div>

          <div className="border-t border-white/10 pt-3 flex justify-between text-base font-bold">
            <span>Kas Seharusnya di Laci</span>
            <span className="tabular-nums text-[#D9A66C]">{formatRp(summary.expectedCash)}</span>
          </div>
        </div>

        {/* Right: Counted Cash Form */}
        <form
          onSubmit={handleSubmit}
          className={`rounded-3xl p-6 flex flex-col justify-between ${isNight ? 'pos-card-night' : 'pos-card-day'}`}
        >
          <div>
            <h2 className="font-display text-2xl font-semibold">Hitung Kas Fisik</h2>
            <div className="mt-4">
              <label className="block text-xs font-semibold uppercase tracking-wider opacity-70 mb-1.5">
                Uang Tunai di Laci (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={countedText}
                onChange={(e) => setCountedText(e.target.value.replace(/\D/g, ''))}
                className={`w-full rounded-2xl px-4 py-3 text-xl font-bold tabular-nums outline-none ${
                  isNight
                    ? 'bg-black/35 border border-white/15 text-[#F5EFE6]'
                    : 'bg-white border border-[#1A100A]/15 text-[#1A100A]'
                }`}
              />
            </div>

            <div className="mt-3 flex items-center justify-between rounded-2xl bg-black/20 px-4 py-2.5 text-xs">
              <span className="opacity-75">Selisih (Variance)</span>
              <span
                className={`font-bold tabular-nums ${
                  variance === 0 ? 'text-emerald-400' : variance > 0 ? 'text-sky-400' : 'text-red-400'
                }`}
              >
                {variance === 0 ? 'Cocok (Rp 0)' : formatRp(variance)}
              </span>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-semibold uppercase tracking-wider opacity-70 mb-1.5">
                Catatan Tutup Shift {requiresNote ? '(Wajib — Selisih > Rp 10.000)' : '(Opsional)'}
              </label>
              <textarea
                rows={3}
                required={requiresNote}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  if (noteError) setNoteError(null);
                }}
                placeholder="Catatan serah terima atau penjelasan selisih kas..."
                className={`w-full rounded-2xl px-3.5 py-2.5 text-xs outline-none ${
                  isNight
                    ? 'bg-black/35 border border-white/15 text-[#F5EFE6]'
                    : 'bg-white border border-[#1A100A]/15 text-[#1A100A]'
                }`}
              />
              {noteError && (
                <p className="mt-1.5 text-xs font-semibold text-rose-400" role="alert">
                  {noteError}
                </p>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="mt-6 w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#D9A66C] py-3.5 text-sm font-bold text-[#1A100A] shadow-lg transition hover:brightness-105 disabled:opacity-40 cursor-pointer"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{submitting ? 'Menutup Shift...' : 'Tutup Shift & Keluar ke K1'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
