import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Banknote,
  QrCode,
  Building2,
  CreditCard,
  Delete,
  CheckCircle2,
  WifiOff,
  Receipt,
  Plus,
  Trash2,
  ArrowLeft,
} from 'lucide-react';
import { OUTLET_SETTINGS } from '../data/demoData';
import { calculateOrderTotals, formatRp, type PaymentMethod } from '../lib/engine';
import type { ActivePosOrder } from './K3PosHome';
import type { ReceiptPayload } from './P2DigitalReceipt';
import { AnimatedRupiah, SPRING_SNAPPY } from '../components/MotionPrimitives';

interface K6PaymentProps {
  isDark: boolean;
  isOffline: boolean;
  order: ActivePosOrder;
  tableLabel: string;
  onBackToPos: () => void;
  onCompletePayment: (receipt: ReceiptPayload) => void;
}

interface AddedPayment {
  id: string;
  method: PaymentMethod;
  amount: number;
  tendered?: number;
  reference?: string;
}

const METHODS: { id: PaymentMethod; label: string; icon: React.ReactNode }[] = [
  { id: 'cash', label: 'Tunai', icon: <Banknote className="w-5 h-5" aria-hidden="true" /> },
  { id: 'qris', label: 'QRIS', icon: <QrCode className="w-5 h-5" aria-hidden="true" /> },
  { id: 'transfer', label: 'Transfer', icon: <Building2 className="w-5 h-5" aria-hidden="true" /> },
  { id: 'debit', label: 'Debit', icon: <CreditCard className="w-5 h-5" aria-hidden="true" /> },
];

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
  debit: 'Debit',
};

export const K6Payment: React.FC<K6PaymentProps> = ({
  isDark,
  isOffline,
  order,
  tableLabel,
  onBackToPos,
  onCompletePayment,
}) => {
  const totals = useMemo(
    () => calculateOrderTotals(order.lines, order.discount, OUTLET_SETTINGS),
    [order.lines, order.discount]
  );

  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>('cash');
  const [inputDigits, setInputDigits] = useState<string>(String(totals.total));
  const [reference, setReference] = useState<string>('');
  const [splitPayments, setSplitPayments] = useState<AddedPayment[]>([]);

  const alreadyPaid = splitPayments.reduce((s, p) => s + p.amount, 0);
  const remainingDue = Math.max(0, totals.total - alreadyPaid);
  const numericInput = Number(inputDigits) || 0;
  const effectiveApplied = Math.min(numericInput, remainingDue);
  const cashChange = selectedMethod === 'cash' ? Math.max(0, numericInput - remainingDue) : 0;
  const canFinishDirectly = remainingDue === 0 || (numericInput >= remainingDue && remainingDue > 0);

  const handleNumpad = (key: string) => {
    if (key === 'C') setInputDigits('');
    else if (key === 'BACK') setInputDigits((prev) => prev.slice(0, -1));
    else if (key === '000') setInputDigits((prev) => (prev === '' ? '' : `${prev}000`));
    else setInputDigits((prev) => (prev === '0' ? key : `${prev}${key}`));
  };

  const handleAddPartialPayment = () => {
    if (numericInput <= 0 || remainingDue <= 0) return;
    const applied = Math.min(numericInput, remainingDue);
    const nextPayments: AddedPayment[] = [
      ...splitPayments,
      {
        id: `pay-${Date.now()}`,
        method: selectedMethod,
        amount: applied,
        tendered: selectedMethod === 'cash' ? numericInput : undefined,
        reference:
          selectedMethod !== 'cash'
            ? reference || `REF-${Math.floor(100000 + Math.random() * 900000)}`
            : undefined,
      },
    ];
    setSplitPayments(nextPayments);
    const nextRemaining = Math.max(0, totals.total - nextPayments.reduce((s, p) => s + p.amount, 0));
    setInputDigits(nextRemaining > 0 ? String(nextRemaining) : '0');
    setReference('');
  };

  const handleFinalize = () => {
    const finalPayments = [...splitPayments];
    if (remainingDue > 0) {
      if (numericInput < remainingDue) return;
      finalPayments.push({
        id: `pay-${Date.now()}`,
        method: selectedMethod,
        amount: remainingDue,
        tendered: selectedMethod === 'cash' ? numericInput : undefined,
        reference:
          selectedMethod !== 'cash'
            ? reference || `QR-${Math.floor(10000000 + Math.random() * 89999999)}`
            : undefined,
      });
    }

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}.${String(now.getMinutes()).padStart(2, '0')} WITA`;

    onCompletePayment({
      orderNumber: order.orderNumber,
      orderDateLabel: `29 Nov 2026 · ${timeStr}`,
      cashierName: 'Sari Dewi',
      orderTypeLabel:
        order.orderType === 'table_play'
          ? 'Main Meja + F&B'
          : order.orderType === 'takeaway'
            ? 'Takeaway'
            : 'Dine-In',
      tableLabel,
      lines: order.lines,
      discount: order.discount,
      discountReason: order.discountReason || undefined,
      payments: finalPayments.map(({ method, amount, tendered, reference: ref }) => ({
        method,
        amount,
        tendered,
        reference: ref,
      })),
      isOfflineUnsynced: isOffline,
    });
  };

  const stageCls = isDark
    ? 'bg-smoked-stage text-ink-primary'
    : 'bg-frosted-day-stage text-ink-parchment';
  const cardSurface = isDark
    ? 'surface-card'
    : 'bg-parchment-50 border border-roast-600/15 shadow-sm';
  const subSurface = isDark
    ? 'bg-surface-elevated border border-border-subtle'
    : 'bg-parchment-100/80 border border-roast-600/15';
  const subtleText = isDark ? 'text-ink-primary/70' : 'text-roast-700/80';
  const accentValue = isDark ? 'text-caramel-300' : 'text-roast-700';
  const positiveText = isDark ? 'text-felt-400' : 'text-felt-700';
  const dividerCls = isDark ? 'border-border-subtle' : 'border-roast-600/15';
  const dashedDividerCls = isDark ? 'border-caramel-400/35' : 'border-caramel-600/35';

  return (
    <main className={`min-h-[calc(100vh-4rem)] ${stageCls} p-4 sm:p-6 transition-colors duration-200`}>
      <div className="max-w-6xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-3">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={onBackToPos}
            className={`min-h-[44px] px-4 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${subSurface}`}
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Kembali ke Pesanan</span>
          </motion.button>
          <span className={`text-xs font-bold ${subtleText}`}>
            Pembayaran Kasir
          </span>
        </div>

        <div className="grid lg:grid-cols-12 gap-5">
          {/* Bill Summary */}
          <section
            aria-labelledby="bill-summary-heading"
            className={`lg:col-span-5 rounded-3xl p-5 sm:p-6 flex flex-col justify-between ${cardSurface}`}
          >
            <div className="space-y-4">
              <div className={`flex items-center justify-between border-b pb-3.5 border-dashed ${dashedDividerCls}`}>
                <div>
                  <h1 id="bill-summary-heading" className="font-display font-bold text-xl">
                    Tagihan #{order.orderNumber}
                  </h1>
                  <p className={`text-xs ${subtleText}`}>{tableLabel}</p>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                    isDark ? 'bg-caramel-400/20 text-caramel-300' : 'bg-caramel-500/20 text-roast-700'
                  }`}
                >
                  {order.lines.filter((l) => l.status === 'active').length} Item Aktif
                </span>
              </div>

              <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
                {order.lines.map((line) => (
                  <div key={line.id} className={`text-xs ${line.status === 'void' ? 'opacity-45 line-through' : ''}`}>
                    <div className="flex justify-between gap-2 font-semibold">
                      <span>
                        {line.isTableSession ? '' : `${line.qty}× `}
                        {line.name}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {formatRp(line.qty * line.unitPrice)}
                      </span>
                    </div>
                    {line.rateBreakdown && (
                      <div
                        className={`mt-1.5 px-3 py-2 rounded-xl space-y-1 text-xs ${
                          isDark
                            ? 'bg-surface-elevated/80 text-ink-primary/75'
                            : 'bg-parchment-100/90 text-roast-700/85'
                        }`}
                      >
                        {line.rateBreakdown.map((rb, idx) => (
                          <div key={idx} className="flex justify-between gap-2 tabular-nums">
                            <span>
                              {rb.startLabel}–{rb.endLabel} ({rb.minutes} mnt · {rb.planName.split('(')[0].trim()})
                            </span>
                            <span className="font-mono shrink-0">{formatRp(rb.amount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className={`pt-3.5 border-t border-dashed ${dashedDividerCls} space-y-1.5 text-xs tabular-nums`}>
                <div className="flex justify-between">
                  <span className={subtleText}>Subtotal</span>
                  <span className="font-mono font-semibold">{formatRp(totals.subtotal)}</span>
                </div>
                {totals.discount > 0 && (
                  <div className={`flex justify-between font-semibold ${positiveText}`}>
                    <span>Diskon ({order.discountReason})</span>
                    <span className="font-mono">-{formatRp(totals.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className={subtleText}>Service Charge (5%)</span>
                  <span className="font-mono">{formatRp(totals.service)}</span>
                </div>
                {totals.taxBreakdown.map((tb) => (
                  <div key={tb.category} className="flex justify-between">
                    <span className={subtleText}>
                      {tb.label} ({tb.taxRateBps / 100}%)
                    </span>
                    <span className="font-mono">{formatRp(tb.tax)}</span>
                  </div>
                ))}

                <div className={`flex justify-between items-center pt-3 mt-2 border-t ${dividerCls}`}>
                  <span className="font-display font-bold text-base">Total Tagihan</span>
                  <AnimatedRupiah value={totals.total} className={`font-mono font-black text-2xl ${accentValue}`} />
                </div>
              </div>
            </div>

            <AnimatePresence>
              {splitPayments.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className={`mt-4 pt-3 border-t ${dividerCls} space-y-2`}
                >
                  <div className={`text-xs font-extrabold uppercase tracking-wider ${positiveText}`}>
                    Pembayaran Campuran Masuk
                  </div>
                  <AnimatePresence mode="popLayout">
                    {splitPayments.map((sp) => (
                      <motion.div
                        layout
                        key={sp.id}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: 10 }}
                        transition={SPRING_SNAPPY}
                        className={`flex items-center justify-between pl-3 pr-1 py-1 rounded-xl text-xs ${subSurface}`}
                      >
                        <span className="font-bold">
                          {METHOD_LABELS[sp.method]}
                          {sp.reference ? ` · ${sp.reference}` : ''}
                        </span>
                        <div className="flex items-center gap-1">
                          <span className="font-mono font-bold tabular-nums">{formatRp(sp.amount)}</span>
                          <button
                            type="button"
                            onClick={() => setSplitPayments((prev) => prev.filter((p) => p.id !== sp.id))}
                            aria-label={`Hapus pembayaran ${METHOD_LABELS[sp.method]} sebesar ${formatRp(sp.amount)}`}
                            className={`w-11 h-11 min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                              isDark
                                ? 'text-rose-400 hover:bg-rose-500/15'
                                : 'text-rose-700 hover:bg-rose-100'
                            }`}
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                  <div className="flex justify-between text-xs font-extrabold pt-1 tabular-nums">
                    <span>Sisa Tagihan</span>
                    <AnimatedRupiah value={remainingDue} className={`font-mono ${accentValue}`} />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </section>

          {/* Payment Controls */}
          <section
            aria-label="Input pembayaran"
            className={`lg:col-span-7 rounded-3xl p-5 sm:p-6 space-y-4 ${cardSurface}`}
          >
            {isOffline && (
              <div
                role="alert"
                className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
                  isDark
                    ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
                    : 'bg-amber-100 border-amber-600/40 text-amber-950'
                }`}
              >
                <WifiOff
                  className={`w-4 h-4 shrink-0 ${isDark ? 'text-amber-400' : 'text-amber-700'}`}
                  aria-hidden="true"
                />
                <span>
                  Sedang Offline: pembayaran disimpan ke antrean lokal dan struk ditandai belum tersinkron.
                </span>
              </div>
            )}

            <div className="grid grid-cols-4 gap-2" role="group" aria-label="Metode pembayaran">
              {METHODS.map((m) => {
                const active = selectedMethod === m.id;
                return (
                  <button
                    type="button"
                    key={m.id}
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedMethod(m.id);
                      if (m.id !== 'cash' && remainingDue > 0) setInputDigits(String(remainingDue));
                    }}
                    className={`relative min-h-[64px] rounded-2xl flex flex-col items-center justify-center gap-1 text-xs font-extrabold transition-colors cursor-pointer ${
                      active
                        ? 'text-ink-on-accent'
                        : isDark
                          ? 'text-ink-primary/80 hover:text-ink-primary'
                          : 'text-roast-700 hover:text-ink-parchment'
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="payment-method-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-2xl bg-caramel-400"
                      />
                    ) : (
                      <span className={`absolute inset-0 rounded-2xl ${subSurface}`} />
                    )}
                    <span className="relative z-10 flex flex-col items-center gap-1">
                      {m.icon}
                      <span>{m.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className={`rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${subSurface}`}>
              <div>
                <div className={`text-xs font-bold uppercase tracking-wider ${subtleText}`}>
                  {selectedMethod === 'cash' ? 'Uang Tunai Diterima' : `Nominal ${METHOD_LABELS[selectedMethod]}`}
                </div>
                <AnimatedRupiah value={numericInput} className="font-mono font-black text-3xl tracking-tight mt-0.5 block" />
              </div>

              {selectedMethod === 'cash' ? (
                <div className="text-left sm:text-right">
                  <div className={`text-xs font-bold uppercase tracking-wider ${subtleText}`}>Kembalian</div>
                  <AnimatedRupiah
                    value={cashChange}
                    className={`font-mono font-extrabold text-2xl block ${
                      cashChange > 0 ? positiveText : subtleText
                    }`}
                  />
                </div>
              ) : (
                <div className="sm:w-56">
                  <label
                    htmlFor="payment-reference-input"
                    className={`block text-xs font-bold uppercase ${subtleText}`}
                  >
                    No. Referensi
                  </label>
                  <input
                    id="payment-reference-input"
                    type="text"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="mis. QR-8841201"
                    className={`w-full min-h-[44px] mt-1 px-3 py-2 rounded-xl border text-xs font-mono font-bold ${
                      isDark
                        ? 'bg-surface-base border-border-subtle text-ink-primary placeholder:text-ink-primary/40'
                        : 'bg-parchment-50 border-roast-600/25 text-ink-parchment placeholder:text-roast-700/45'
                    }`}
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2" role="group" aria-label="Nominal cepat">
              {[
                { label: 'Uang Pas', val: remainingDue },
                { label: 'Rp50.000', val: 50000 },
                { label: 'Rp100.000', val: 100000 },
                { label: 'Rp200.000', val: 200000 },
                { label: 'Rp300.000', val: 300000 },
              ].map((q) => (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  key={q.label}
                  onClick={() => setInputDigits(String(q.val))}
                  className={`min-h-[44px] px-4 rounded-full text-xs font-bold font-mono tabular-nums transition-colors cursor-pointer ${subSurface} hover:border-caramel-400/60`}
                >
                  {q.label}
                </motion.button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Keypad nominal">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'BACK'].map((key) => (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  transition={SPRING_SNAPPY}
                  key={key}
                  aria-label={key === 'BACK' ? 'Hapus digit terakhir' : `Angka ${key}`}
                  onClick={() => handleNumpad(key)}
                  className={`min-h-[52px] rounded-2xl font-mono font-extrabold text-lg flex items-center justify-center transition-colors cursor-pointer ${subSurface} hover:border-caramel-400/50`}
                >
                  {key === 'BACK' ? <Delete className="w-5 h-5" aria-hidden="true" /> : key}
                </motion.button>
              ))}
            </div>

            <div className="grid sm:grid-cols-5 gap-2.5 pt-1">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={handleAddPartialPayment}
                disabled={numericInput <= 0 || numericInput >= remainingDue || remainingDue === 0}
                className={`sm:col-span-2 min-h-[54px] px-4 rounded-2xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 ${subSurface}`}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Bayar Sebagian</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={handleFinalize}
                disabled={!canFinishDirectly || totals.total === 0}
                className="sm:col-span-3 min-h-[54px] px-5 rounded-2xl bg-caramel-400 hover:bg-caramel-300 text-ink-on-accent font-extrabold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                <span>Selesaikan &amp; Lihat Struk</span>
                <Receipt className="w-4 h-4" aria-hidden="true" />
              </motion.button>
            </div>

            {effectiveApplied < remainingDue && remainingDue > 0 && (
              <p className={`text-xs font-semibold text-center tabular-nums ${isDark ? 'text-caramel-400' : 'text-roast-700'}`}>
                Nominal kurang <span className="font-mono">{formatRp(remainingDue - numericInput)}</span>. Tekan &ldquo;Bayar Sebagian&rdquo; untuk pembayaran campuran.
              </p>
            )}
          </section>
        </div>
      </div>
    </main>
  );
};
