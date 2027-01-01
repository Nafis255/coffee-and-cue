import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Banknote,
  Building2,
  CheckCircle2,
  CreditCard,
  Delete,
  Maximize2,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  buildDynamicEmvQris,
  formatOrderCode,
  parseAndValidateEmvQris,
  renderQrDataUri,
  type PaymentMethod,
  type ReceiptPaperWidth,
} from '@coffee-and-cue/shared';
import type { LocalOrder, LocalOutletSettings, LocalPayment, LocalUser } from '../lib/db.js';
import { formatRp, newUuid } from '../lib/sync.js';
import { printThermalReceipt, resolvePublicWebOrigin } from '../lib/receipt.js';
import type { PosNotifyInput } from '../components/PosToast.js';

interface K6PaymentProps {
  order: LocalOrder;
  activeUser: LocalUser;
  outletSettings: LocalOutletSettings;
  theme: 'night' | 'day';
  isOffline?: boolean;
  returnLabel?: string;
  onBack: () => void;
  onFinishNewOrder?: () => void;
  onCompletePayment: (orderId: string, payments: LocalPayment[]) => Promise<LocalOrder>;
  onNotify?: (toast: PosNotifyInput) => void;
}

const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 460, damping: 32 };

const METHODS: Array<{ id: PaymentMethod; label: string; icon: typeof Banknote }> = [
  { id: 'cash', label: 'Tunai', icon: Banknote },
  { id: 'qris', label: 'QRIS', icon: QrCode },
  { id: 'transfer', label: 'Transfer', icon: Building2 },
  { id: 'debit', label: 'Debit', icon: CreditCard },
];

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
  debit: 'Debit',
};

const NUMPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'BACK'];

export function K6Payment({
  order,
  activeUser,
  outletSettings,
  theme,
  isOffline = false,
  returnLabel = 'Kembali ke Pesanan',
  onBack,
  onFinishNewOrder,
  onCompletePayment,
  onNotify,
}: K6PaymentProps) {
  const isDark = theme === 'night';
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>('cash');
  const [inputDigits, setInputDigits] = useState<string>('0');
  const [reference, setReference] = useState('');
  const [splitPayments, setSplitPayments] = useState<
    Array<{ id: string; method: PaymentMethod; amount: number; tendered?: number; reference?: string }>
  >([]);
  const [paidOrder, setPaidOrder] = useState<LocalOrder | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmRemoveSplitId, setConfirmRemoveSplitId] = useState<string | null>(null);
  const [qrisDisplayMode, setQrisDisplayMode] = useState<'dynamic' | 'static'>('dynamic');
  const [showQrisFullscreen, setShowQrisFullscreen] = useState(false);

  const alreadyPaid = splitPayments.reduce((s, p) => s + p.amount, 0);
  const remainingDue = Math.max(0, order.total - alreadyPaid);
  const numericInput = Number(inputDigits) || 0;
  const cashChange = selectedMethod === 'cash' ? Math.max(0, numericInput - remainingDue) : 0;

  const qrisTargetAmount =
    numericInput > 0 && numericInput < remainingDue ? numericInput : remainingDue;

  const qrisInfo = useMemo(() => {
    const staticImageUrl = outletSettings.qrisImageUrl?.trim() || null;
    const rawEmv = outletSettings.qrisEmvPayload?.trim() || null;
    let dynamicDataUri: string | null = null;
    let merchantName = outletSettings.outletName;

    if (rawEmv && qrisTargetAmount > 0) {
      const parsed = parseAndValidateEmvQris(rawEmv);
      if (parsed.valid) {
        merchantName = parsed.merchantName || outletSettings.outletName;
        try {
          const dynamicPayload = buildDynamicEmvQris(parsed.normalized, qrisTargetAmount);
          dynamicDataUri = renderQrDataUri(dynamicPayload);
        } catch {
          dynamicDataUri = null;
        }
      }
    }

    const activeSrc =
      qrisDisplayMode === 'static' && staticImageUrl
        ? staticImageUrl
        : (dynamicDataUri ?? staticImageUrl);
    const activeIsDynamic = Boolean(
      dynamicDataUri && (qrisDisplayMode === 'dynamic' || !staticImageUrl)
    );

    return {
      staticImageUrl,
      dynamicDataUri,
      hasBoth: Boolean(dynamicDataUri && staticImageUrl),
      activeSrc,
      activeIsDynamic,
      merchantName,
    };
  }, [
    outletSettings.qrisImageUrl,
    outletSettings.qrisEmvPayload,
    outletSettings.outletName,
    qrisTargetAmount,
    qrisDisplayMode,
  ]);

  const handlePrintAction = async (
    targetOrder: LocalOrder,
    width: ReceiptPaperWidth,
    isReprint = false
  ) => {
    try {
      await printThermalReceipt(targetOrder, width, {
        cashier: activeUser,
        isOffline,
        isReprint,
      });
      onNotify?.({
        tone: 'success',
        message: isReprint ? 'Struk ulang dikirim ke printer.' : 'Struk dikirim ke printer.',
      });
    } catch (err) {
      onNotify?.({
        tone: 'warning',
        message:
          err instanceof Error ? err.message : 'Gagal mencetak struk pada perangkat ini.',
      });
    }
  };

  const handleSelectMethod = useCallback(
    (nextMethod: PaymentMethod) => {
      setSelectedMethod(nextMethod);
      if (nextMethod !== 'cash' && remainingDue > 0) {
        setInputDigits(String(remainingDue));
      } else if (nextMethod === 'cash') {
        setInputDigits('0');
      }
    },
    [remainingDue]
  );

  const handleNumpad = useCallback((key: string) => {
    if (key === 'C') setInputDigits('0');
    else if (key === 'BACK') setInputDigits((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)));
    else if (key === '000') setInputDigits((prev) => (prev === '' || prev === '0' ? '0' : `${prev}000`));
    else setInputDigits((prev) => (prev === '0' ? key : `${prev}${key}`));
  }, []);

  const handleAddPartial = () => {
    if (numericInput <= 0 || remainingDue <= 0) return;
    const applied = Math.min(numericInput, remainingDue);
    const next = [
      ...splitPayments,
      {
        id: newUuid(),
        method: selectedMethod,
        amount: applied,
        ...(selectedMethod === 'cash' ? { tendered: numericInput } : {}),
        ...(reference.trim() ? { reference: reference.trim() } : {}),
      },
    ];
    const nextRemaining = Math.max(0, order.total - next.reduce((s, p) => s + p.amount, 0));
    setSplitPayments(next);
    setInputDigits(selectedMethod !== 'cash' && nextRemaining > 0 ? String(nextRemaining) : '0');
    setReference('');
  };

  const handleSettle = useCallback(async () => {
    let finalPayments = [...splitPayments];
    if (remainingDue > 0 && numericInput >= remainingDue) {
      finalPayments.push({
        id: newUuid(),
        method: selectedMethod,
        amount: remainingDue,
        ...(selectedMethod === 'cash' ? { tendered: numericInput } : {}),
        ...(reference.trim() ? { reference: reference.trim() } : {}),
      });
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
  }, [
    splitPayments,
    remainingDue,
    numericInput,
    selectedMethod,
    reference,
    order.id,
    order.total,
    onCompletePayment,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showQrisFullscreen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowQrisFullscreen(false);
        }
        return;
      }
      if (paidOrder) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handleNumpad(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleNumpad('BACK');
      } else if (e.key === 'Escape' || e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        handleNumpad('C');
      } else if (e.key === 'Enter' && !submitting && (remainingDue === 0 || numericInput >= remainingDue)) {
        e.preventDefault();
        void handleSettle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showQrisFullscreen, paidOrder, submitting, remainingDue, numericInput, handleNumpad, handleSettle]);

  const cardSurface = isDark ? 'pos-card-night text-ink-primary' : 'pos-card-day text-ink-parchment';
  const subSurface = isDark
    ? 'glass-dark-subtle text-ink-primary border border-border-subtle'
    : 'pos-day-sub text-ink-parchment';
  const subtleText = isDark ? 'text-ink-muted' : 'text-[#5C4536]';
  const accentValue = isDark ? 'text-caramel-300' : 'text-[#7C4A1D]';
  const positiveText = isDark ? 'text-felt-400' : 'text-emerald-800';
  const dividerCls = isDark ? 'border-border-subtle' : 'border-roast-600/15';
  const dashedDividerCls = isDark ? 'border-caramel-400/35' : 'border-[#7C4A1D]/30';
  const servicePctLabel = Number((outletSettings.serviceBps / 100).toFixed(2));

  if (paidOrder) {
    const totalChange = paidOrder.payments.reduce(
      (s, p) => s + Math.max(0, (p.tendered ?? p.amount) - p.amount),
      0
    );
    const primaryWidth: ReceiptPaperWidth = outletSettings.receiptWidthMm === 58 ? '58mm' : '80mm';
    const receiptUrl = `${resolvePublicWebOrigin()}/r/${encodeURIComponent(paidOrder.receiptToken)}`;
    return (
      <div className="max-w-xl mx-auto p-6">
        <div className={`rounded-3xl p-8 text-center ${cardSurface}`}>
          <CheckCircle2 className={`mx-auto h-14 w-14 ${positiveText}`} />
          <h1 className="mt-4 font-display text-3xl font-semibold">Pembayaran Lunas</h1>
          <p className={`mt-1 text-xs ${subtleText}`}>
            Transaksi tersimpan aman di perangkat dan otomatis disinkronkan ke server.
          </p>

          <div className={`mt-6 rounded-2xl p-4 text-sm space-y-2 ${subSurface}`}>
            <div className="flex justify-between">
              <span className={subtleText}>Total Tagihan</span>
              <span className="font-bold tabular-nums">{formatRp(paidOrder.total)}</span>
            </div>
            <div className="flex justify-between">
              <span className={subtleText}>Kembalian</span>
              <span className={`font-bold tabular-nums ${positiveText}`}>{formatRp(totalChange)}</span>
            </div>
            <div className={`pt-3 mt-1 border-t ${dividerCls} flex flex-col items-center gap-2`}>
              <img
                src={renderQrDataUri(receiptUrl)}
                alt="QR Struk Digital"
                width={116}
                height={116}
                className="rounded-xl bg-white p-1.5 border border-black/10"
              />
              <a
                href={receiptUrl}
                target="_blank"
                rel="noreferrer"
                data-receipt-token={paidOrder.receiptToken}
                className={`text-xs font-bold underline hover:opacity-80 ${accentValue}`}
              >
                Buka Struk Digital
              </a>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handlePrintAction(paidOrder, primaryWidth, false)}
              className={`min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold cursor-pointer ${subSurface}`}
            >
              <Printer className="h-4 w-4" />
              <span>Cetak Struk ({primaryWidth})</span>
            </button>
            <button
              type="button"
              onClick={onFinishNewOrder ?? onBack}
              className="min-h-[48px] inline-flex items-center justify-center rounded-full bg-[#D9A66C] hover:bg-[#E8C79F] px-5 py-2.5 text-sm font-bold text-[#1A100A] shadow-md cursor-pointer"
            >
              Pesanan Baru
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={onBack}
          className={`min-h-[44px] px-4 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${subSurface}`}
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>{returnLabel}</span>
        </motion.button>
        <span className={`text-xs font-bold ${subtleText}`}>Pembayaran Kasir</span>
      </div>

      <div className="grid lg:grid-cols-12 gap-5">
        {/* Bill Summary */}
        <section className={`lg:col-span-5 rounded-3xl p-5 sm:p-6 flex flex-col justify-between ${cardSurface}`}>
          <div className="space-y-4">
            <div className={`flex items-center justify-between border-b pb-3.5 border-dashed ${dashedDividerCls}`}>
              <div>
                <h1 className="font-display font-semibold text-2xl tracking-tight leading-none">
                  Tagihan #{formatOrderCode(order.id)}
                </h1>
                <p className={`text-xs mt-1 ${subtleText}`}>
                  {order.type === 'dine_in'
                    ? `Makan di Tempat${order.dineInTable ? ` · Meja ${order.dineInTable}` : ''}`
                    : order.type === 'table_play'
                      ? 'Main Meja Biliar + F&B'
                      : 'Bawa Pulang'}
                </p>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                  isDark ? 'bg-caramel-400/20 text-caramel-300' : 'bg-[#7C4A1D]/15 text-[#7C4A1D]'
                }`}
              >
                {order.items.filter((l) => l.status === 'active').length + (order.sessions?.length ?? 0)} Baris
              </span>
            </div>

            <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
              {(order.sessions ?? []).map((ses) => (
                <div key={ses.id} className="space-y-1 text-xs">
                  <div className={`flex justify-between font-bold ${accentValue}`}>
                    <span>
                      Sesi Meja {ses.tableCode}
                      {ses.billedMinutes ? ` (${ses.billedMinutes} mnt)` : ''}
                    </span>
                    <span className="tabular-nums">{formatRp(ses.amount)}</span>
                  </div>
                  {ses.rateBreakdown
                    .filter((rb) => rb.note !== 'transferred_prepaid' && (rb.minutes > 0 || rb.amount > 0))
                    .map((rb, idx) => (
                      <div key={idx} className={`flex justify-between text-[11px] pl-2.5 ${subtleText}`}>
                        <span>
                          • {rb.label || 'Tarif Meja'} ({rb.minutes} mnt)
                        </span>
                        <span className="tabular-nums">{formatRp(rb.amount)}</span>
                      </div>
                    ))}
                </div>
              ))}
              {order.items
                .filter((l) => l.status === 'active')
                .map((line) => (
                  <div key={line.id} className="flex justify-between gap-2 text-xs font-semibold">
                    <span>
                      {line.qty}× {line.name}
                    </span>
                    <span className="tabular-nums shrink-0">{formatRp(line.qty * line.unitPrice)}</span>
                  </div>
                ))}
            </div>

            <div className={`pt-3.5 border-t border-dashed ${dashedDividerCls} space-y-1.5 text-xs tabular-nums`}>
              <div className="flex justify-between">
                <span className={subtleText}>Subtotal</span>
                <span className="font-semibold">{formatRp(order.subtotal)}</span>
              </div>
              {order.discount > 0 && (
                <div className={`flex justify-between font-semibold ${positiveText}`}>
                  <span>Diskon</span>
                  <span>-{formatRp(order.discount)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className={subtleText}>Biaya Layanan ({servicePctLabel}%)</span>
                <span>{formatRp(order.service)}</span>
              </div>
              {order.taxBreakdown.length > 0 ? (
                order.taxBreakdown.map((tb) => (
                  <div key={tb.category} className="flex justify-between">
                    <span className={subtleText}>
                      PBJT{' '}
                      {tb.category === 'fnb'
                        ? 'F&B'
                        : tb.category === 'hiburan'
                          ? 'Hiburan'
                          : 'Hiburan Khusus'}{' '}
                      ({(tb.taxRateBps / 100).toFixed(0)}%)
                    </span>
                    <span>{formatRp(tb.tax)}</span>
                  </div>
                ))
              ) : (
                <div className="flex justify-between">
                  <span className={subtleText}>PBJT</span>
                  <span>{formatRp(order.tax)}</span>
                </div>
              )}
              <div className={`flex justify-between items-center pt-3 mt-2 border-t ${dividerCls}`}>
                <span className="font-display font-semibold text-xl">Total Tagihan</span>
                <span className={`font-bold text-2xl tabular-nums ${accentValue}`}>{formatRp(order.total)}</span>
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
                {splitPayments.map((sp) => (
                  <div key={sp.id} className={`flex items-center justify-between pl-3 pr-1 py-1 rounded-xl text-xs ${subSurface}`}>
                    <span className="font-bold">
                      {METHOD_LABELS[sp.method]}
                      {sp.reference ? ` · ${sp.reference}` : ''}
                    </span>
                    <div className="flex items-center gap-1">
                      <span className="font-semibold tabular-nums">{formatRp(sp.amount)}</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirmRemoveSplitId !== sp.id) {
                            setConfirmRemoveSplitId(sp.id);
                            window.setTimeout(() => {
                              setConfirmRemoveSplitId((curr) => (curr === sp.id ? null : curr));
                            }, 4000);
                            return;
                          }
                          setConfirmRemoveSplitId(null);
                          setSplitPayments((prev) => prev.filter((p) => p.id !== sp.id));
                        }}
                        className={`min-h-[44px] min-w-[44px] rounded-xl inline-flex items-center justify-center gap-1 transition cursor-pointer ${
                          confirmRemoveSplitId === sp.id
                            ? 'bg-rose-600 text-white px-3 text-[11px] font-bold'
                            : isDark
                              ? 'text-rose-300 hover:bg-rose-500/15'
                              : 'text-rose-700 hover:bg-rose-100'
                        }`}
                      >
                        <Trash2 className="w-4 h-4" />
                        {confirmRemoveSplitId === sp.id && <span>Yakin?</span>}
                      </button>
                    </div>
                  </div>
                ))}
                <div className="flex justify-between text-xs font-extrabold pt-1 tabular-nums">
                  <span>Sisa Tagihan</span>
                  <span className={accentValue}>{formatRp(remainingDue)}</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Payment Controls */}
        <section className={`lg:col-span-7 rounded-3xl p-5 sm:p-6 space-y-4 ${cardSurface}`}>
          {isOffline && (
            <div
              role="alert"
              className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
                isDark
                  ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
                  : 'bg-amber-100 border-amber-600/40 text-amber-950'
              }`}
            >
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>Sedang Offline: pembayaran disimpan aman di perangkat ini dan akan terkirim otomatis saat internet kembali menyala.</span>
            </div>
          )}

          <div className="grid grid-cols-4 gap-2" role="group" aria-label="Metode pembayaran">
            {METHODS.map((m) => {
              const Icon = m.icon;
              const active = selectedMethod === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelectMethod(m.id)}
                  className={`relative min-h-[64px] rounded-2xl flex flex-col items-center justify-center gap-1 text-xs font-extrabold transition-colors cursor-pointer ${
                    active ? 'text-ink-on-accent' : isDark ? 'text-ink-primary/80' : 'text-roast-700'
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
                    <Icon className="w-5 h-5" />
                    <span>{m.label}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div
            className={`rounded-2xl p-4 min-h-[92px] flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${subSurface}`}
          >
            <div className="min-w-0">
              <div className={`text-[11px] font-bold uppercase tracking-wider ${subtleText}`}>
                {selectedMethod === 'cash'
                  ? 'Uang Tunai Diterima'
                  : `Nominal ${METHOD_LABELS[selectedMethod]}`}
              </div>
              <motion.div
                key={inputDigits}
                initial={{ opacity: 0.7, y: 2 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14 }}
                className="font-bold text-3xl tracking-tight tabular-nums mt-0.5 truncate"
              >
                {formatRp(numericInput)}
              </motion.div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              {selectedMethod === 'cash' ? (
                <motion.div
                  key="cash-change"
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.16 }}
                  className="text-left sm:text-right shrink-0"
                >
                  <div className={`text-[11px] font-bold uppercase tracking-wider ${subtleText}`}>
                    Kembalian
                  </div>
                  <div
                    className={`font-bold text-2xl tabular-nums mt-0.5 ${
                      cashChange > 0 ? positiveText : subtleText
                    }`}
                  >
                    {formatRp(cashChange)}
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="non-cash-ref"
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.16 }}
                  className="sm:w-56 shrink-0"
                >
                  <label className={`block text-[11px] font-bold uppercase tracking-wider ${subtleText}`}>
                    No. Referensi (Opsional)
                  </label>
                  <input
                    type="text"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="mis. QR-8841201"
                    className={`w-full min-h-[40px] mt-1 px-3 py-1.5 rounded-xl border text-xs font-mono font-bold outline-none transition-colors ${
                      isDark
                        ? 'bg-surface-base border-border-subtle text-ink-primary focus:border-caramel-400'
                        : 'bg-white border-roast-600/20 text-ink-parchment focus:border-caramel-600'
                    }`}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Live QRIS Customer Scan Card (Dynamic EMVCo Nominal & Static QRIS Image) */}
          {selectedMethod === 'qris' && remainingDue > 0 && (
            <div className={`rounded-2xl p-3.5 space-y-3 ${subSurface}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <QrCode className={`w-4 h-4 ${accentValue}`} />
                    <span>
                      {qrisInfo.activeIsDynamic
                        ? 'QRIS Nominal Otomatis'
                        : 'QRIS Statis Outlet'}
                    </span>
                  </div>
                  <div className={`text-[11px] ${subtleText}`}>
                    {qrisInfo.merchantName} · Tagihan QRIS{' '}
                    <strong className={accentValue}>{formatRp(qrisTargetAmount)}</strong>
                  </div>
                </div>

                {qrisInfo.hasBoth && (
                  <div className="inline-flex rounded-full bg-black/15 p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setQrisDisplayMode('dynamic')}
                      className={`px-2.5 py-1 rounded-full cursor-pointer ${
                        qrisInfo.activeIsDynamic
                          ? 'bg-[#D9A66C] text-[#1A100A] font-bold'
                          : 'opacity-75'
                      }`}
                    >
                      Otomatis
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrisDisplayMode('static')}
                      className={`px-2.5 py-1 rounded-full cursor-pointer ${
                        !qrisInfo.activeIsDynamic
                          ? 'bg-[#D9A66C] text-[#1A100A] font-bold'
                          : 'opacity-75'
                      }`}
                    >
                      Gambar Statis
                    </button>
                  </div>
                )}
              </div>

              {qrisInfo.activeSrc ? (
                <div className="flex flex-col sm:flex-row items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => setShowQrisFullscreen(true)}
                    title="Perbesar QRIS untuk dipindai tamu"
                    className="shrink-0 rounded-2xl bg-white p-2 border border-black/10 shadow-sm cursor-pointer hover:scale-[1.02] transition-transform"
                  >
                    <img
                      src={qrisInfo.activeSrc}
                      alt={`QRIS ${qrisInfo.merchantName}`}
                      width={124}
                      height={124}
                      className="w-[124px] h-[124px] object-contain"
                    />
                  </button>
                  <div className="flex-1 space-y-2 text-xs w-full">
                    <p className={`text-[11px] leading-relaxed ${subtleText}`}>
                      {qrisInfo.activeIsDynamic
                        ? `Tamu cukup memindai kode ini, nominal ${formatRp(qrisTargetAmount)} otomatis terisi di aplikasi bank/e-wallet.`
                        : `Tamu memindai QRIS statis outlet dan memasukkan nominal ${formatRp(qrisTargetAmount)} secara manual.`}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setShowQrisFullscreen(true)}
                        className={`min-h-[44px] inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11px] font-bold cursor-pointer ${
                          isDark
                            ? 'bg-[#D9A66C]/20 text-[#D9A66C] hover:bg-[#D9A66C]/30'
                            : 'bg-[#7C4A1D]/15 text-[#7C4A1D] hover:bg-[#7C4A1D]/25'
                        }`}
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                        <span>Layar Tamu</span>
                      </button>
                      {numericInput !== qrisTargetAmount && (
                        <button
                          type="button"
                          onClick={() => setInputDigits(String(qrisTargetAmount))}
                          className="min-h-[44px] inline-flex items-center gap-1 rounded-full bg-[#D9A66C] text-[#1A100A] px-3.5 py-1.5 text-[11px] font-bold cursor-pointer"
                        >
                          <span>Isi Nominal Pas ({formatRp(qrisTargetAmount)})</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <p className={`text-[11px] leading-relaxed ${subtleText}`}>
                  Gambar atau kode EMVCo QRIS belum diatur di Pengaturan Outlet (Panel Pengelola). Tamu tetap dapat membayar lewat QRIS meja/EDC lalu kasir mencatat nominalnya di sini.
                </p>
              )}
            </div>
          )}

          {/* Structured Quick Actions: Row 1 (Uang Pas + Bersihkan), Row 2 (3-col Denominations aligned with 3x4 Numpad) */}
          <div className="space-y-2">
            <div className="grid grid-cols-12 gap-2">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => setInputDigits(String(remainingDue))}
                className={`col-span-8 min-h-[42px] px-4 rounded-2xl text-xs font-bold transition-colors cursor-pointer tabular-nums ${subSurface} ${
                  isDark
                    ? 'text-[#F5ECE2] hover:bg-white/10 hover:border-caramel-400/45'
                    : 'text-[#1E130D] hover:bg-[#1A100A]/6 hover:border-caramel-600/45'
                }`}
              >
                Uang Pas ({formatRp(remainingDue)})
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => handleNumpad('C')}
                disabled={numericInput === 0}
                className={`col-span-4 min-h-[42px] px-3 rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 ${
                  isDark
                    ? 'bg-rose-500/15 border border-rose-400/35 text-rose-300 hover:bg-rose-500/25'
                    : 'bg-rose-100 border border-rose-400/40 text-rose-700 hover:bg-rose-200'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Bersihkan (C)</span>
              </motion.button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[50_000, 100_000, 200_000].map((v) => (
                <motion.button
                  key={v}
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => setInputDigits(String(v))}
                  className={`min-h-[40px] px-3 rounded-2xl text-xs font-bold tabular-nums transition-colors cursor-pointer ${subSurface} ${
                    isDark ? 'hover:border-caramel-400/40' : 'hover:border-caramel-600/40'
                  }`}
                >
                  {formatRp(v)}
                </motion.button>
              ))}
            </div>
          </div>

          {/* Tactile 3x4 Numpad */}
          <div className="grid grid-cols-3 gap-2">
            {NUMPAD_KEYS.map((k) => {
              const isActionKey = k === 'BACK' || k === '000';
              return (
                <motion.button
                  key={k}
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => handleNumpad(k)}
                  className={`min-h-[52px] rounded-2xl text-base font-bold tabular-nums flex items-center justify-center transition-colors cursor-pointer ${subSurface} ${
                    isActionKey
                      ? isDark
                        ? 'text-caramel-300 hover:bg-white/10'
                        : 'text-caramel-700 hover:bg-[#1A100A]/8'
                      : isDark
                        ? 'hover:bg-white/10'
                        : 'hover:bg-[#1A100A]/6'
                  }`}
                >
                  {k === 'BACK' ? <Delete className="w-5 h-5" /> : k}
                </motion.button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-1">
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              disabled={remainingDue <= 0 || numericInput <= 0 || numericInput >= remainingDue}
              onClick={handleAddPartial}
              className={`sm:col-span-4 min-h-[52px] rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 cursor-pointer ${subSurface}`}
            >
              <Plus className="w-4 h-4" />
              <span>Bayar Campuran</span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              disabled={submitting || (remainingDue > 0 && numericInput < remainingDue)}
              onClick={handleSettle}
              className="sm:col-span-8 min-h-[52px] rounded-full bg-[#D9A66C] hover:bg-[#E8C79F] text-[#1A100A] text-sm font-bold shadow-lg transition-colors disabled:opacity-40 cursor-pointer"
            >
              {submitting ? 'Memproses...' : 'Selesaikan Pembayaran'}
            </motion.button>
          </div>
        </section>
      </div>

      {/* Fullscreen High-Contrast Customer QRIS Modal */}
      {showQrisFullscreen && qrisInfo.activeSrc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Kode QRIS Pembayaran"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowQrisFullscreen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white text-[#1A100A] p-6 text-center space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#7A5435]">
                {qrisInfo.activeIsDynamic ? 'QRIS Nominal Otomatis' : 'QRIS Statis Outlet'}
              </span>
              <button
                type="button"
                onClick={() => setShowQrisFullscreen(false)}
                aria-label="Tutup tampilan QRIS"
                className="rounded-full p-1.5 bg-[#1A100A]/8 hover:bg-[#1A100A]/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <div className="font-display text-2xl font-bold">{qrisInfo.merchantName}</div>
              <div className="text-2xl font-extrabold tabular-nums text-[#7A4B1E] mt-1">
                {formatRp(qrisTargetAmount)}
              </div>
            </div>

            <div className="mx-auto w-[256px] h-[256px] rounded-2xl border-2 border-[#1A100A]/10 p-3 flex items-center justify-center bg-white">
              <img
                src={qrisInfo.activeSrc}
                alt={`QRIS ${qrisInfo.merchantName}`}
                width={232}
                height={232}
                className="w-full h-full object-contain"
              />
            </div>

            <p className="text-xs text-[#5C4536]">
              {qrisInfo.activeIsDynamic
                ? 'Pindai dengan aplikasi mobile banking atau e-wallet. Nominal tagihan terisi otomatis.'
                : `Pindai QRIS dan masukkan nominal ${formatRp(qrisTargetAmount)} pada aplikasi pembayaran Anda.`}
            </p>

            <button
              type="button"
              onClick={() => {
                setInputDigits(String(qrisTargetAmount));
                setShowQrisFullscreen(false);
              }}
              className="w-full min-h-[44px] rounded-full bg-[#1A100A] text-[#F5ECE2] text-xs font-bold cursor-pointer"
            >
              Selesai Pindai &amp; Isi Nominal Pas
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
