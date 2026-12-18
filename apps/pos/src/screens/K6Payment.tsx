import { useState } from 'react';
import { ArrowLeft, CheckCircle2, Printer, Plus, Trash2 } from 'lucide-react';
import type { PaymentMethod } from '@coffee-and-cue/shared';
import type { LocalOrder, LocalPayment } from '../lib/db.js';
import { formatRp, newUuid } from '../lib/sync.js';
import { printThermalReceipt } from '../lib/receipt.js';

interface K6PaymentProps {
  order: LocalOrder;
  theme: 'night' | 'day';
  onBack: () => void;
  onCompletePayment: (orderId: string, payments: LocalPayment[]) => Promise<LocalOrder>;
}

const METHODS: Array<{ id: PaymentMethod; label: string }> = [
  { id: 'cash', label: 'Tunai' },
  { id: 'qris', label: 'QRIS' },
  { id: 'transfer', label: 'Transfer' },
  { id: 'debit', label: 'Kartu Debit' },
];

export function K6Payment({ order, theme, onBack, onCompletePayment }: K6PaymentProps) {
  const isNight = theme === 'night';
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [amountText, setAmountText] = useState(String(order.total));
  const [splits, setSplits] = useState<Array<{ id: string; method: PaymentMethod; amount: number; tendered?: number }>>([]);
  const [paidOrder, setPaidOrder] = useState<LocalOrder | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const paidSoFar = splits.reduce((s, p) => s + p.amount, 0);
  const remaining = Math.max(0, order.total - paidSoFar);
  const entered = Math.max(0, Number.parseInt(amountText.replace(/\D/g, '') || '0', 10));

  const addSplitPayment = () => {
    if (entered <= 0 || remaining <= 0) return;
    const appliedAmount = method === 'cash' ? Math.min(entered, remaining) : Math.min(entered, remaining);
    const nextSplits = [
      ...splits,
      {
        id: newUuid(),
        method,
        amount: appliedAmount,
        ...(method === 'cash' ? { tendered: entered } : {}),
      },
    ];
    setSplits(nextSplits);
    const nextRemaining = Math.max(0, order.total - nextSplits.reduce((s, p) => s + p.amount, 0));
    setAmountText(String(nextRemaining));
  };

  const handleSettle = async () => {
    let finalPayments = [...splits];
    if (finalPayments.length === 0 && entered >= order.total) {
      finalPayments = [
        {
          id: newUuid(),
          method,
          amount: order.total,
          ...(method === 'cash' ? { tendered: entered } : {}),
        },
      ];
    }
    const sum = finalPayments.reduce((s, p) => s + p.amount, 0);
    if (sum !== order.total) return;

    setSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const updated = await onCompletePayment(
        order.id,
        finalPayments.map((p) => ({ ...p, createdAt: nowIso }))
      );
      setPaidOrder(updated);
    } finally {
      setSubmitting(false);
    }
  };

  const changeAmount =
    splits.length === 0 && method === 'cash' && entered > order.total
      ? entered - order.total
      : splits.reduce((s, p) => s + Math.max(0, (p.tendered ?? p.amount) - p.amount), 0);

  if (paidOrder) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <div className={`rounded-3xl p-8 text-center ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-400" />
          <h1 className="mt-4 font-display text-3xl font-semibold">Pembayaran Lunas</h1>
          <p className="mt-1 text-xs opacity-75">
            Transaksi tersimpan di perangkat &amp; masuk antrean sinkronisasi server.
          </p>

          <div className={`mt-6 rounded-2xl p-4 text-sm space-y-2 ${isNight ? 'bg-black/30' : 'bg-[#1A100A]/5'}`}>
            <div className="flex justify-between">
              <span className="opacity-70">Total Tagihan</span>
              <span className="font-bold tabular-nums">{formatRp(paidOrder.total)}</span>
            </div>
            <div className="flex justify-between">
              <span className="opacity-70">Kembalian</span>
              <span className="font-bold tabular-nums text-emerald-400">{formatRp(changeAmount)}</span>
            </div>
            <div className="flex justify-between text-xs pt-2 border-t border-white/10">
              <span className="opacity-70">Token Struk Digital</span>
              <span className="font-mono text-[#D9A66C]">{paidOrder.receiptToken}</span>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={() => printThermalReceipt(paidOrder, '80mm')}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#D9A66C] px-5 py-2.5 text-xs font-bold text-[#1A100A] cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              <span>Cetak Thermal 80mm</span>
            </button>
            <button
              type="button"
              onClick={() => printThermalReceipt(paidOrder, '58mm')}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-semibold cursor-pointer ${
                isNight ? 'bg-white/10 hover:bg-white/15' : 'bg-[#1A100A]/10 hover:bg-[#1A100A]/15'
              }`}
            >
              <Printer className="h-4 w-4" />
              <span>58mm</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onBack}
            className="mt-5 text-xs font-semibold text-[#D9A66C] hover:underline cursor-pointer"
          >
            Kembali ke Beranda Kasir (K3)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl p-4 grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Bill summary */}
      <div className={`lg:col-span-5 rounded-3xl p-6 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs opacity-70 hover:opacity-100 mb-4 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Kembali ke Kasir</span>
        </button>

        <h1 className="font-display text-3xl font-semibold">K6 · Pembayaran</h1>
        <p className="text-xs opacity-70 mt-1">
          {order.type === 'dine_in' ? `Dine-In (${order.dineInTable ?? '-'})` : 'Takeaway'} · {order.items.length} item
        </p>

        <div className="mt-5 space-y-2 border-t border-white/10 pt-4 text-xs">
          {order.items
            .filter((i) => i.status === 'active')
            .map((it) => (
              <div key={it.id} className="flex justify-between">
                <span>
                  {it.qty}× {it.name}
                </span>
                <span className="tabular-nums font-medium">{formatRp(it.qty * it.unitPrice)}</span>
              </div>
            ))}
        </div>

        <div className="mt-5 space-y-1.5 border-t border-white/10 pt-4 text-xs">
          <div className="flex justify-between opacity-75">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatRp(order.subtotal)}</span>
          </div>
          {order.discount > 0 && (
            <div className="flex justify-between text-amber-400">
              <span>Diskon</span>
              <span className="tabular-nums">-{formatRp(order.discount)}</span>
            </div>
          )}
          <div className="flex justify-between opacity-75">
            <span>Service + PBJT</span>
            <span className="tabular-nums">{formatRp(order.service + order.tax)}</span>
          </div>
          <div className="flex justify-between pt-2 text-lg font-bold">
            <span>Total</span>
            <span className="tabular-nums text-[#D9A66C]">{formatRp(order.total)}</span>
          </div>
        </div>
      </div>

      {/* Right: Payment controls */}
      <div className={`lg:col-span-7 rounded-3xl p-6 flex flex-col justify-between ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[#D9A66C] mb-3">
            Metode Pembayaran
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {METHODS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMethod(m.id)}
                className={`rounded-2xl py-2.5 text-xs font-semibold transition cursor-pointer ${
                  method === m.id
                    ? 'bg-[#D9A66C] text-[#1A100A]'
                    : isNight
                      ? 'bg-white/6 hover:bg-white/10'
                      : 'bg-[#1A100A]/6 hover:bg-[#1A100A]/10'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="mt-5">
            <label className="block text-xs font-semibold uppercase tracking-wider opacity-70 mb-2">
              Nominal Diterima (Sisa Tagihan: {formatRp(remaining)})
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value.replace(/\D/g, ''))}
                className={`flex-1 rounded-2xl px-4 py-3 text-xl font-bold tabular-nums outline-none ${
                  isNight
                    ? 'bg-black/35 border border-white/15 text-[#F5EFE6]'
                    : 'bg-white border border-[#1A100A]/15 text-[#1A100A]'
                }`}
              />
              <button
                type="button"
                onClick={addSplitPayment}
                disabled={remaining <= 0 || entered <= 0}
                className={`inline-flex items-center gap-1 rounded-2xl px-4 text-xs font-semibold transition disabled:opacity-40 cursor-pointer ${
                  isNight ? 'bg-white/10 hover:bg-white/15' : 'bg-[#1A100A]/10 hover:bg-[#1A100A]/15'
                }`}
              >
                <Plus className="h-4 w-4" />
                <span>Split</span>
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setAmountText(String(remaining))}
                className="rounded-full bg-[#D9A66C]/20 px-3 py-1 text-xs font-semibold text-[#D9A66C] cursor-pointer"
              >
                Uang Pas ({formatRp(remaining)})
              </button>
              {[50_000, 100_000, 200_000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setAmountText(String(v))}
                  className={`rounded-full px-3 py-1 text-xs font-semibold tabular-nums cursor-pointer ${
                    isNight ? 'bg-white/8 hover:bg-white/12' : 'bg-[#1A100A]/8 hover:bg-[#1A100A]/12'
                  }`}
                >
                  {formatRp(v)}
                </button>
              ))}
            </div>
          </div>

          {splits.length > 0 && (
            <div className="mt-5 space-y-2">
              <div className="text-xs font-semibold opacity-70">Rincian Split Bill</div>
              {splits.map((s) => (
                <div
                  key={s.id}
                  className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs ${
                    isNight ? 'bg-white/5' : 'bg-[#1A100A]/5'
                  }`}
                >
                  <span className="uppercase font-semibold">{s.method}</span>
                  <div className="flex items-center gap-3">
                    <span className="tabular-nums font-bold">{formatRp(s.amount)}</span>
                    <button
                      type="button"
                      onClick={() => setSplits((prev) => prev.filter((x) => x.id !== s.id))}
                      className="text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-6 border-t border-white/10 pt-4">
          <div className="flex justify-between text-sm mb-4">
            <span className="opacity-75">Kembalian</span>
            <span className="font-bold tabular-nums text-emerald-400">{formatRp(changeAmount)}</span>
          </div>
          <button
            type="button"
            disabled={submitting || (splits.length > 0 ? remaining > 0 : entered < order.total)}
            onClick={handleSettle}
            className="w-full rounded-full bg-[#D9A66C] py-3.5 text-sm font-bold text-[#1A100A] shadow-lg transition hover:brightness-105 disabled:opacity-40 cursor-pointer"
          >
            {submitting ? 'Memproses...' : `Selesaikan Pembayaran · ${formatRp(order.total)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
