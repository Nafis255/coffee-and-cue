import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  WifiOff,
  Printer,
  Share2,
  ArrowLeft,
  QrCode,
  Check,
} from 'lucide-react';
import {
  calculateOrderTotals,
  calculateSessionCharge,
  formatRp,
  type OrderLineInput,
  type PaymentMethod,
} from '../lib/engine';
import { DEMO_RATE_PLANS, OUTLET_SETTINGS } from '../data/demoData';
import { SPRING_SNAPPY } from '../components/MotionPrimitives';

export interface ReceiptPayload {
  orderNumber: string;
  orderDateLabel: string;
  cashierName: string;
  orderTypeLabel: string;
  tableLabel: string;
  lines: OrderLineInput[];
  discount: number;
  discountReason?: string;
  payments: { method: PaymentMethod; amount: number; tendered?: number; reference?: string }[];
  isOfflineUnsynced: boolean;
}

interface P2DigitalReceiptProps {
  receipt: ReceiptPayload | null;
  onBack: () => void;
}

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer Bank',
  debit: 'Kartu Debit',
};

function buildDefaultReceipt(): ReceiptPayload {
  const session = calculateSessionCharge({
    tableType: 'regular',
    dayType: 'weekday',
    startHour: 16,
    startMinute: 10,
    actualMinutes: 135,
    ratePlans: DEMO_RATE_PLANS,
  });

  return {
    orderNumber: '7F3A91C2',
    orderDateLabel: '29 Nov 2026 · 18.26 WITA',
    cashierName: 'Sari Dewi',
    orderTypeLabel: 'Main Meja + F&B',
    tableLabel: 'Meja B1 (Reguler)',
    lines: [
      {
        id: 'ses-1',
        name: `Sesi Biliar B1 (${session.actualMinutes} mnt → tagih ${session.billedMinutes} mnt)`,
        qty: 1,
        unitPrice: session.totalAmount,
        taxCategory: 'hiburan',
        status: 'active',
        isTableSession: true,
        rateBreakdown: session.rows,
      },
      {
        id: 'itm-1',
        name: 'Velvet Palm Espresso Latte',
        qty: 2,
        unitPrice: 28000,
        taxCategory: 'fnb',
        status: 'active',
      },
      {
        id: 'itm-2',
        name: 'Lounge Billiard Platter',
        qty: 1,
        unitPrice: 54000,
        taxCategory: 'fnb',
        status: 'active',
      },
      {
        id: 'itm-3',
        name: 'Truffle Parmesan Fries',
        qty: 1,
        unitPrice: 28000,
        taxCategory: 'fnb',
        status: 'void',
        voidReason: 'Batal sebelum dimasak',
      },
    ],
    discount: 10000,
    discountReason: 'Promo Member Komunitas Cue',
    payments: [
      { method: 'qris', amount: 150000, reference: 'QR-99284102' },
      { method: 'cash', amount: 72652, tendered: 100000 },
    ],
    isOfflineUnsynced: false,
  };
}

export const P2DigitalReceipt: React.FC<P2DigitalReceiptProps> = ({ receipt, onBack }) => {
  const activeReceipt = receipt ?? buildDefaultReceipt();
  const [paperWidth, setPaperWidth] = useState<'80mm' | '58mm'>('80mm');
  const [previewOffline, setPreviewOffline] = useState<boolean>(activeReceipt.isOfflineUnsynced);
  const [copied, setCopied] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string>('');
  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const totals = calculateOrderTotals(activeReceipt.lines, activeReceipt.discount, OUTLET_SETTINGS);

  const paymentsDisplay =
    receipt != null
      ? activeReceipt.payments
      : [
          { method: 'qris' as PaymentMethod, amount: 150000, reference: 'QR-99284102' },
          {
            method: 'cash' as PaymentMethod,
            amount: Math.max(0, totals.total - 150000),
            tendered: Math.ceil(Math.max(0, totals.total - 150000) / 50000) * 50000,
          },
        ];

  const totalTenderedCash = paymentsDisplay
    .filter((p) => p.method === 'cash')
    .reduce((s, p) => s + (p.tendered ?? p.amount), 0);
  const cashApplied = paymentsDisplay
    .filter((p) => p.method === 'cash')
    .reduce((s, p) => s + p.amount, 0);
  const changeAmount = Math.max(0, totalTenderedCash - cashApplied);

  const receiptShortUrl = `coffeecue.id/r/${activeReceipt.orderNumber.toLowerCase()}`;

  const scheduleFeedbackReset = () => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      setFeedbackMessage('');
    }, 2400);
  };

  const handleCopyLink = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`https://${receiptShortUrl}`);
      }
    } catch {
      // Clipboard API may be unavailable in restricted preview contexts
    }
    setCopied(true);
    setFeedbackMessage(`Tautan struk ${receiptShortUrl} disalin.`);
    scheduleFeedbackReset();
  };

  const handlePrint = () => {
    setFeedbackMessage('Membuka dialog cetak struk thermal.');
    scheduleFeedbackReset();
    window.print();
  };

  return (
    <main className="min-h-screen bg-smoked-stage text-ink-primary py-6 sm:py-8 px-4 overflow-x-hidden">
      <div className="max-w-xl mx-auto w-full">
        <div className="flex flex-wrap items-center justify-between gap-2.5 mb-6">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={onBack}
            aria-label="Kembali ke halaman sebelumnya"
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-full bg-[#1E140F]/85 border border-[#D9A66C]/22 text-[#F5ECE2] text-xs font-semibold hover:border-[#D9A66C]/50 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0 text-[#D9A66C]" aria-hidden="true" />
            <span>Kembali</span>
          </motion.button>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Pilih lebar kertas thermal"
              className="inline-flex items-center rounded-full bg-[#1E140F]/85 border border-[#D9A66C]/18 p-1 text-xs font-semibold"
            >
              {(['80mm', '58mm'] as const).map((w) => {
                const active = paperWidth === w;
                return (
                  <button
                    key={w}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPaperWidth(w)}
                    className={`relative min-h-[44px] px-3.5 py-2 rounded-full transition-colors cursor-pointer ${
                      active
                        ? 'text-[#1A100A]'
                        : 'text-[#C4B2A2] hover:text-[#F5ECE2]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="p2-width-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-full bg-[#D9A66C]"
                      />
                    )}
                    <span className="relative z-10">{w === '80mm' ? '80 mm' : '58 mm'}</span>
                  </button>
                );
              })}
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              aria-pressed={previewOffline}
              aria-label={
                previewOffline
                  ? 'Beralih ke pratinjau struk tersinkron'
                  : 'Beralih ke pratinjau struk mode offline'
              }
              onClick={() => setPreviewOffline((v) => !v)}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                previewOffline
                  ? 'bg-[#D9A66C] text-[#1A100A] border-[#E8C79F]'
                  : 'bg-[#1E140F]/85 text-felt-400 border-felt-400/40'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{previewOffline ? 'Mode Offline' : 'Tersinkron'}</span>
            </motion.button>
          </div>
        </div>

        <motion.div
          layout
          transition={SPRING_SNAPPY}
          className={`mx-auto w-full ${paperWidth === '58mm' ? 'max-w-[324px]' : 'max-w-[440px]'}`}
        >
          <article
            aria-label={`Struk digital pesanan ${activeReceipt.orderNumber}`}
            className="bg-[#F8F2EA] text-[#1E130D] rounded-2xl border border-[#D9A66C]/28 shadow-2xl shadow-roast-950/70 overflow-hidden"
          >
            <header className="bg-[#120C09] text-[#F5ECE2] px-5 sm:px-6 py-6 text-center border-b border-[#D9A66C]/20">
              <img
                src="/images/v2/logo-mark-white.png"
                alt="Logo Coffee & Cue"
                width={58}
                height={48}
                className="h-12 w-auto mx-auto mb-2.5 object-contain"
              />
              <h1 className="font-display text-2xl sm:text-[1.75rem] font-semibold tracking-tight text-[#F5ECE2] leading-tight">
                {OUTLET_SETTINGS.outletName}
              </h1>
              <p className="text-xs text-[#C4B2A2] mt-1">{OUTLET_SETTINGS.outletAddress}</p>
              <p className="text-xs text-[#C4B2A2]/80 mt-0.5 tabular-nums">
                Telp. {OUTLET_SETTINGS.outletPhone}
              </p>

              <div className="mt-3.5 flex justify-center min-h-[30px]">
                <AnimatePresence mode="wait">
                  {previewOffline ? (
                    <motion.span
                      key="offline"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={SPRING_SNAPPY}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-caramel-400 text-ink-on-accent text-xs font-extrabold tracking-wide uppercase"
                    >
                      <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Belum Tersinkron (Offline)</span>
                    </motion.span>
                  ) : (
                    <motion.span
                      key="synced"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={SPRING_SNAPPY}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-felt-700 text-parchment-50 border border-felt-400/40 text-xs font-bold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-felt-400" aria-hidden="true" />
                      <span>Struk Digital Terverifikasi</span>
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>
            </header>

            <div className="p-5 sm:p-6 font-sans text-xs text-[#1E130D] space-y-4">
              <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 pb-3.5 border-b border-dashed border-[#1E130D]/20">
                <span className="text-[#594336]">No. Pesanan</span>
                <span className="text-right font-mono font-semibold tabular-nums">
                  #{activeReceipt.orderNumber}
                </span>
                <span className="text-[#594336]">Waktu</span>
                <span className="text-right tabular-nums">{activeReceipt.orderDateLabel}</span>
                <span className="text-[#594336]">Kasir</span>
                <span className="text-right">{activeReceipt.cashierName}</span>
                <span className="text-[#594336]">Layanan</span>
                <span className="text-right font-semibold">{activeReceipt.tableLabel}</span>
              </div>

              <div className="space-y-3 pb-3.5 border-b border-dashed border-[#1E130D]/20">
                {activeReceipt.lines.map((line) => {
                  const isVoid = line.status === 'void';
                  return (
                    <div key={line.id} className={isVoid ? 'text-[#594336]/80' : ''}>
                      <div className="flex justify-between gap-2 items-start">
                        <div className="flex-1 min-w-0">
                          <div
                            className={`font-semibold text-xs sm:text-[13px] break-words ${
                              isVoid ? 'line-through' : 'text-[#1E130D]'
                            }`}
                          >
                            {line.name}
                          </div>
                          {!line.isTableSession && (
                            <div className="text-xs text-[#594336] tabular-nums mt-0.5">
                              {line.qty} × {formatRp(line.unitPrice)}
                              {isVoid && line.voidReason ? ` · BATAL (${line.voidReason})` : ''}
                            </div>
                          )}
                        </div>
                        <div
                          className={`font-semibold tabular-nums text-right shrink-0 ${
                            isVoid ? 'line-through' : 'text-[#1E130D]'
                          }`}
                        >
                          {formatRp(line.qty * line.unitPrice)}
                        </div>
                      </div>

                      {line.rateBreakdown && line.rateBreakdown.length > 0 && (
                        <div className="mt-2 px-3 py-2.5 rounded-xl bg-[#EFE5D8] border border-[#1E130D]/14 space-y-1.5">
                          <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#7C4A1D]">
                            Rincian Paket Tarif Meja
                          </div>
                          {line.rateBreakdown.map((rb, idx) => (
                            <div
                              key={idx}
                              className="flex justify-between gap-2 text-xs text-[#1E130D] tabular-nums"
                            >
                              <span className="min-w-0 break-words">
                                {rb.startLabel}-{rb.endLabel} ({rb.minutes}m ·{' '}
                                {rb.planName.split('(')[0].trim()})
                              </span>
                              <span className="font-semibold text-right shrink-0">
                                {formatRp(rb.amount)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="space-y-1.5 pb-3.5 border-b border-dashed border-[#1E130D]/20 tabular-nums">
                <div className="flex justify-between gap-2">
                  <span className="text-[#594336]">Subtotal</span>
                  <span className="font-semibold text-right shrink-0">
                    {formatRp(totals.subtotal)}
                  </span>
                </div>
                {totals.discount > 0 && (
                  <div className="flex justify-between gap-2 text-felt-600 font-semibold">
                    <span className="min-w-0 break-words">
                      Diskon{' '}
                      {activeReceipt.discountReason ? (
                        <span className="text-xs font-normal text-[#594336]">
                          ({activeReceipt.discountReason})
                        </span>
                      ) : null}
                    </span>
                    <span className="text-right shrink-0">
                      -{formatRp(totals.discount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-[#594336]">Service Charge (5%)</span>
                  <span className="text-right shrink-0">{formatRp(totals.service)}</span>
                </div>
                {totals.taxBreakdown.map((tb) => (
                  <div key={tb.category} className="flex justify-between gap-2 text-xs text-[#594336]">
                    <span className="min-w-0 break-words">
                      {tb.label} ({tb.taxRateBps / 100}%)
                    </span>
                    <span className="text-right shrink-0">{formatRp(tb.tax)}</span>
                  </div>
                ))}

                <div className="flex justify-between items-baseline gap-2 pt-2.5 mt-2 border-t border-[#1E130D]/16 text-[#1E130D]">
                  <span className="font-display font-semibold text-xl">Total Bayar</span>
                  <span className="text-xl font-bold tabular-nums text-right shrink-0">
                    {formatRp(totals.total)}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 pb-3.5 border-b border-dashed border-[#1E130D]/20 tabular-nums">
                <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#7C4A1D]">
                  Pembayaran
                </div>
                {paymentsDisplay.map((p, idx) => (
                  <div key={idx} className="flex justify-between gap-2">
                    <span className="min-w-0 break-words">
                      {METHOD_LABELS[p.method]}
                      {p.reference ? ` (${p.reference})` : ''}
                      {p.method === 'cash' && p.tendered && p.tendered > p.amount
                        ? ` · Terima ${formatRp(p.tendered)}`
                        : ''}
                    </span>
                    <span className="font-semibold text-right shrink-0">
                      {formatRp(p.amount)}
                    </span>
                  </div>
                ))}
                {changeAmount > 0 && (
                  <div className="flex justify-between gap-2 text-felt-600 font-bold pt-1">
                    <span>Kembalian Tunai</span>
                    <span className="text-right shrink-0">{formatRp(changeAmount)}</span>
                  </div>
                )}
              </div>

              <div className="pt-1 flex flex-col items-center text-center space-y-2">
                <div className="p-3.5 rounded-xl bg-[#F8F2EA] border border-[#1E130D]/16 inline-flex flex-col items-center max-w-full">
                  <QrCode className="w-20 h-20 text-[#1E130D]" strokeWidth={1.5} aria-hidden="true" />
                  <span className="font-mono text-[11px] text-[#594336] mt-1.5 break-all">
                    {receiptShortUrl}
                  </span>
                </div>
                <p className="text-xs font-semibold text-felt-700">
                  Terima kasih telah berkunjung ke Coffee &amp; Cue!
                </p>
                <p className="font-display italic text-xl text-[#7C4A1D] font-medium">
                  Kopi Sangrai Gelap, Permainan Presisi.
                </p>
              </div>
            </div>

            <div
              className={`px-5 py-4 bg-[#EFE5D8] border-t border-[#1E130D]/12 grid gap-2.5 ${
                paperWidth === '58mm' ? 'grid-cols-1' : 'grid-cols-2'
              }`}
            >
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={handlePrint}
                aria-label="Cetak struk thermal"
                className="min-h-[44px] py-2.5 px-4 rounded-full bg-[#1E130D] text-[#F5ECE2] text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#322117] transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Cetak Thermal</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={handleCopyLink}
                aria-label="Salin tautan struk digital"
                className="min-h-[44px] py-2.5 px-4 rounded-full bg-[#F8F2EA] text-[#1E130D] text-xs font-semibold border border-[#1E130D]/20 flex items-center justify-center gap-1.5 hover:bg-[#E2D2BE] transition-colors cursor-pointer"
              >
                {copied ? (
                  <Check className="w-4 h-4 shrink-0 text-felt-600" aria-hidden="true" />
                ) : (
                  <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>{copied ? 'Tautan Disalin' : 'Salin Tautan'}</span>
              </motion.button>
            </div>
          </article>

          <div
            role="status"
            aria-live="polite"
            className="mt-3 min-h-[20px] text-center text-xs font-semibold text-[#E8C79F]"
          >
            {feedbackMessage}
          </div>

          <p className="mt-1.5 text-xs text-[#C4B2A2]/80 text-center">
            Struk digital publik via QR tanpa login · Outlet Coffee &amp; Cue Makassar
          </p>
        </motion.div>
      </div>
    </main>
  );
};
