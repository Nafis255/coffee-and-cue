import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Printer,
  Share2,
} from 'lucide-react';
import { renderQrDataUri } from '@coffee-and-cue/shared';
import { formatRp } from '../lib/api.js';
import { OUTLET_SETTINGS } from '../lib/publicCatalog.js';

interface PublicReceiptResponse {
  store: {
    name: string;
    address: string;
    phone?: string | null;
    receiptWidthMm?: 58 | 80;
  };
  receipt: {
    orderId: string;
    receiptToken: string;
    type: string;
    dineInTable: string | null;
    cashierName?: string | null;
    status: string;
    subtotal: number;
    discount: number;
    discountReason?: string | null;
    service: number;
    tax: number;
    total: number;
    taxBreakdown: Array<{
      category: string;
      subtotal?: number;
      base?: number;
      service?: number;
      taxRateBps?: number;
      tax: number;
    }>;
    createdAt: string;
    paidAt: string | null;
    items: Array<{
      id: string;
      name: string;
      qty: number;
      unitPrice: number;
      lineTotal: number;
    }>;
    sessions: Array<{
      id: string;
      tableId: string;
      tableCode?: string | null;
      startedAt: string;
      endedAt: string | null;
      amount: number;
      rateBreakdown: Array<{
        planName?: string;
        label?: string;
        minutes?: number;
        amount?: number;
        pricePerHour?: number;
        note?: string;
      }>;
    }>;
    payments: Array<{
      method: string;
      amount: number;
      tendered: number | null;
    }>;
  };
}

interface P2DigitalReceiptProps {
  token: string;
  onBack: () => void;
}

const METHOD_LABELS: Record<string, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer Bank',
  debit: 'Kartu Debit',
  credit: 'Kartu Kredit',
};

const TAX_LABELS: Record<string, string> = {
  fnb: 'PBJT Makanan & Minuman',
  hiburan: 'PBJT Hiburan Biliar',
  hiburan_khusus: 'PBJT Hiburan Khusus (VIP)',
};

const DEMO_RECEIPT: PublicReceiptResponse = {
  store: {
    name: OUTLET_SETTINGS.outletName,
    address: OUTLET_SETTINGS.outletAddress,
    phone: OUTLET_SETTINGS.outletPhone,
    receiptWidthMm: 80,
  },
  receipt: {
    orderId: '7f3a91c2-0000-4000-8000-000000000001',
    receiptToken: 'demo',
    type: 'table_play',
    dineInTable: 'Meja B1 (Reguler)',
    cashierName: 'Sari Dewi',
    status: 'paid',
    subtotal: 215000,
    discount: 10000,
    service: 10250,
    tax: 21525,
    total: 236775,
    taxBreakdown: [
      { category: 'fnb', base: 105000, service: 5250, taxRateBps: 1000, tax: 11025 },
      { category: 'hiburan', base: 100000, service: 5000, taxRateBps: 1000, tax: 10500 },
    ],
    createdAt: '2026-11-29T18:26:00+08:00',
    paidAt: '2026-11-29T18:26:00+08:00',
    items: [
      {
        id: 'itm-1',
        name: 'Velvet Palm Espresso Latte',
        qty: 2,
        unitPrice: 28000,
        lineTotal: 56000,
      },
      {
        id: 'itm-2',
        name: 'Lounge Billiard Platter',
        qty: 1,
        unitPrice: 54000,
        lineTotal: 54000,
      },
    ],
    sessions: [
      {
        id: 'ses-1',
        tableId: 'B1',
        tableCode: 'B1',
        startedAt: '2026-11-29T17:00:00+08:00',
        endedAt: '2026-11-29T19:00:00+08:00',
        amount: 105000,
        rateBreakdown: [
          { planName: 'Regular Siang (10:00-18:00)', minutes: 60, amount: 45000 },
          { planName: 'Regular Malam (18:00-02:00)', minutes: 60, amount: 60000 },
        ],
      },
    ],
    payments: [
      { method: 'qris', amount: 150000, tendered: null },
      { method: 'cash', amount: 86775, tendered: 100000 },
    ],
  },
};

const IS_DEMO_MODE =
  import.meta.env.VITE_DEMO_MODE === 'true' ||
  (import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== 'false');

export const P2DigitalReceipt: React.FC<P2DigitalReceiptProps> = ({ token, onBack }) => {
  const isDemoReceipt = IS_DEMO_MODE && token === 'demo';
  const [paperWidth, setPaperWidth] = useState<'80mm' | '58mm'>('80mm');
  const [data, setData] = useState<PublicReceiptResponse | null>(
    isDemoReceipt ? DEMO_RECEIPT : null
  );
  const [loading, setLoading] = useState(!isDemoReceipt);
  const [errorKind, setErrorKind] = useState<'not_found' | 'network' | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [copied, setCopied] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isDemoReceipt) {
      setData(DEMO_RECEIPT);
      setLoading(false);
      setErrorKind(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setErrorKind(null);
    fetch(`/api/v1/public/receipts/${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (res.status === 404) {
          throw new Error('NOT_FOUND');
        }
        if (!res.ok) {
          throw new Error('SERVER_ERROR');
        }
        return (await res.json()) as PublicReceiptResponse;
      })
      .then((json) => {
        if (!cancelled) {
          setData(json);
          if (json.store.receiptWidthMm === 58) setPaperWidth('58mm');
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorKind(err instanceof Error && err.message === 'NOT_FOUND' ? 'not_found' : 'network');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, isDemoReceipt, reloadTick]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const scheduleReset = () => {
    if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      setFeedbackMessage('');
    }, 2800);
  };

  const handleCopyLink = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : `https://coffeecue.id/r/${token}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: data?.store.name ?? 'Struk Digital', url });
        return;
      } catch {
        // Fallback to clipboard below
      }
    }
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('CLIPBOARD_UNAVAILABLE');
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setFeedbackMessage('Tautan struk digital disalin.');
      scheduleReset();
    } catch {
      setCopied(false);
      setFeedbackMessage('Tidak dapat menyalin otomatis. Salin tautan dari bilah alamat browser.');
      scheduleReset();
    }
  };

  const receipt = data?.receipt;
  const orderCode = receipt
    ? (receipt.orderId.startsWith('0000000')
        ? receipt.orderId.slice(-6)
        : receipt.orderId.slice(0, 8)
      ).toUpperCase()
    : '';

  const totalCashTendered = (receipt?.payments ?? [])
    .filter((p) => p.method === 'cash')
    .reduce((s, p) => s + (p.tendered ?? p.amount), 0);
  const totalCashApplied = (receipt?.payments ?? [])
    .filter((p) => p.method === 'cash')
    .reduce((s, p) => s + p.amount, 0);
  const changeAmount = Math.max(0, totalCashTendered - totalCashApplied);

  return (
    <main className="min-h-screen bg-smoked-stage text-[#F5ECE2] py-6 sm:py-8 px-4 overflow-x-hidden">
      <div className="max-w-3xl mx-auto space-y-5">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 print-hide">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[40px] px-4 rounded-full glass-dark text-xs font-semibold text-[#F5ECE2] hover:border-[#D9A66C]/50 inline-flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#D9A66C]" aria-hidden="true" />
            <span>Kembali ke Coffee &amp; Cue</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full glass-dark p-1 text-xs font-semibold">
              {(['80mm', '58mm'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setPaperWidth(w)}
                  className={`px-3 py-1 rounded-full transition-colors cursor-pointer ${
                    paperWidth === w
                      ? 'bg-[#D9A66C] text-[#1A100A]'
                      : 'text-[#C4B2A2] hover:text-[#F5ECE2]'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="min-h-[38px] px-3.5 rounded-full glass-dark text-xs font-semibold text-[#F5ECE2] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#5EB585]" aria-hidden="true" />
              ) : (
                <Share2 className="w-3.5 h-3.5 text-[#D9A66C]" aria-hidden="true" />
              )}
              <span>{copied ? 'Tersalin' : 'Bagikan'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[38px] px-4 rounded-full bg-[#D9A66C] text-[#1A100A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cetak Struk</span>
            </button>
          </div>
        </div>

        <AnimatePresence>
          {feedbackMessage && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="rounded-2xl bg-[#163B28] text-[#F5ECE2] px-4 py-2.5 text-xs font-semibold flex items-center gap-2 print-hide"
            >
              <CheckCircle2 className="w-4 h-4 text-[#5EB585]" aria-hidden="true" />
              <span>{feedbackMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Receipt Paper */}
        {loading ? (
          <div className="glass-dark rounded-3xl p-10 text-center text-sm text-[#C4B2A2]">
            Memuat struk digital...
          </div>
        ) : errorKind === 'network' ? (
          <div className="glass-dark rounded-3xl p-10 text-center space-y-4">
            <AlertCircle className="w-10 h-10 text-[#D9A66C] mx-auto" aria-hidden="true" />
            <h1 className="font-display text-2xl font-semibold text-[#F5ECE2]">
              Gagal Terhubung ke Server
            </h1>
            <p className="text-xs text-[#C4B2A2] max-w-sm mx-auto">
              Koneksi internet sedang tidak stabil. Pastikan jaringan aktif lalu muat ulang struk
              Anda.
            </p>
            <button
              type="button"
              onClick={() => setReloadTick((n) => n + 1)}
              className="min-h-[44px] px-6 rounded-full bg-[#D9A66C] text-[#1A100A] text-xs font-bold cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : errorKind === 'not_found' || !receipt || !data ? (
          <div className="glass-dark rounded-3xl p-10 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-[#D9A66C] mx-auto" aria-hidden="true" />
            <h1 className="font-display text-2xl font-semibold text-[#F5ECE2]">
              Struk Tidak Ditemukan
            </h1>
            <p className="text-xs text-[#C4B2A2] max-w-sm mx-auto">
              Kode struk <span className="font-mono text-[#F5ECE2]">{token}</span> tidak tersedia
              atau pesanan belum selesai tersinkron dari perangkat kasir.
            </p>
            <button
              type="button"
              onClick={() => setReloadTick((n) => n + 1)}
              className="min-h-[44px] px-6 rounded-full bg-[#D9A66C] text-[#1A100A] text-xs font-bold cursor-pointer"
            >
              Muat Ulang
            </button>
          </div>
        ) : (
          <motion.article
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className={`receipt-print-card mx-auto bg-[#FBF7F1] text-[#1E130D] rounded-3xl shadow-[0_28px_70px_-24px_rgba(0,0,0,0.85)] border border-[#E2D2BE] overflow-hidden transition-all ${
              paperWidth === '58mm'
                ? 'receipt-width-58 max-w-[300px] p-5 text-[11px]'
                : 'receipt-width-80 max-w-[400px] p-7 text-xs'
            }`}
          >
            {/* Header */}
            <header className="text-center pb-4 border-b border-dashed border-[#594336]/30 space-y-1.5">
              <img
                src="/images/v2/logo-black.webp"
                alt={data.store.name}
                width={120}
                height={84}
                className="h-12 w-auto mx-auto object-contain"
              />
              <h1 className="font-display text-xl font-bold text-[#1E130D]">{data.store.name}</h1>
              <p className="text-[11px] text-[#594336] leading-snug">{data.store.address}</p>
              {data.store.phone && (
                <p className="text-[10.5px] text-[#594336]">{data.store.phone}</p>
              )}
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#163B28]/12 text-[#163B28] px-3 py-0.5 text-[10.5px] font-semibold mt-1">
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                <span>
                  {receipt.status === 'paid'
                    ? 'Lunas · Terverifikasi Server'
                    : receipt.status === 'void'
                      ? 'Dibatalkan'
                      : 'Pesanan Terbuka'}
                </span>
              </div>
            </header>

            {/* Metadata */}
            <div className="py-3 border-b border-dashed border-[#594336]/30 space-y-1 text-[11px] text-[#594336] tabular-nums">
              <div className="flex justify-between">
                <span>No. Pesanan</span>
                <span className="font-mono font-bold text-[#1E130D]">#{orderCode}</span>
              </div>
              <div className="flex justify-between">
                <span>Waktu</span>
                <span className="text-[#1E130D]">
                  {new Date(receipt.paidAt ?? receipt.createdAt).toLocaleString('id-ID', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: 'Asia/Makassar',
                  })}{' '}
                  WITA
                </span>
              </div>
              {receipt.dineInTable && (
                <div className="flex justify-between">
                  <span>Meja</span>
                  <span className="font-semibold text-[#1E130D]">{receipt.dineInTable}</span>
                </div>
              )}
              {receipt.cashierName && (
                <div className="flex justify-between">
                  <span>Kasir</span>
                  <span className="font-semibold text-[#1E130D]">{receipt.cashierName}</span>
                </div>
              )}
            </div>

            {/* Line Items + Billiard Sessions */}
            <div className="py-3.5 border-b border-dashed border-[#594336]/30 space-y-2.5 tabular-nums">
              {receipt.sessions
                .filter((s) => {
                  const isZeroTransferred =
                    s.amount === 0 &&
                    Array.isArray(s.rateBreakdown) &&
                    s.rateBreakdown.some((rb) => rb.note === 'transferred_prepaid');
                  return !isZeroTransferred;
                })
                .map((s) => {
                  const visibleBreakdown = Array.isArray(s.rateBreakdown)
                    ? s.rateBreakdown.filter((rb) => rb.note !== 'transferred_prepaid')
                    : [];
                  const startFmt = new Date(s.startedAt).toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: 'Asia/Makassar',
                  });
                  const endFmt = s.endedAt
                    ? new Date(s.endedAt).toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit',
                        timeZone: 'Asia/Makassar',
                      })
                    : null;
                  return (
                    <div key={s.id} className="space-y-1">
                      <div className="flex justify-between font-semibold text-[#1E130D]">
                        <div>
                          <span>Sesi Meja Biliar{s.tableCode ? ` (${s.tableCode})` : ''}</span>
                          <div className="text-[10px] font-normal text-[#594336]">
                            {startFmt}
                            {endFmt ? ` - ${endFmt} WITA` : ' WITA'}
                          </div>
                        </div>
                        <span>{formatRp(s.amount)}</span>
                      </div>
                      {visibleBreakdown.map((rb, idx) => (
                        <div
                          key={idx}
                          className="flex justify-between text-[10.5px] text-[#594336] pl-2.5 border-l-2 border-[#C68B59]/40"
                        >
                          <span>
                            {rb.planName ?? rb.label ?? 'Tarif'}{' '}
                            {rb.minutes ? `(${rb.minutes} mnt)` : ''}
                          </span>
                          <span>{formatRp(rb.amount ?? 0)}</span>
                        </div>
                      ))}
                    </div>
                  );
                })}

              {receipt.items.map((it) => (
                <div key={it.id} className="flex justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#1E130D]">{it.name}</div>
                    <div className="text-[10.5px] text-[#594336]">
                      {it.qty} × {formatRp(it.unitPrice)}
                    </div>
                  </div>
                  <div className="font-semibold text-[#1E130D] shrink-0">
                    {formatRp(it.lineTotal)}
                  </div>
                </div>
              ))}
            </div>

            {/* Totals & Multi-PBJT */}
            <div className="py-3.5 border-b border-dashed border-[#594336]/30 space-y-1.5 tabular-nums">
              <div className="flex justify-between text-[#594336]">
                <span>Subtotal</span>
                <span>{formatRp(receipt.subtotal)}</span>
              </div>
              {receipt.discount > 0 && (
                <div className="flex justify-between text-rose-700">
                  <span>
                    Diskon{receipt.discountReason ? ` (${receipt.discountReason})` : ''}
                  </span>
                  <span>-{formatRp(receipt.discount)}</span>
                </div>
              )}
              {receipt.service > 0 && (
                <div className="flex justify-between text-[#594336]">
                  <span>Biaya Layanan</span>
                  <span>{formatRp(receipt.service)}</span>
                </div>
              )}
              {Array.isArray(receipt.taxBreakdown) && receipt.taxBreakdown.filter((tb) => tb.tax > 0).length > 0 ? (
                receipt.taxBreakdown
                  .filter((tb) => tb.tax > 0)
                  .map((tb) => {
                    const pct =
                      typeof tb.taxRateBps === 'number' && tb.taxRateBps > 0
                        ? ` (${Number.isInteger(tb.taxRateBps / 100) ? tb.taxRateBps / 100 : (tb.taxRateBps / 100).toFixed(1)}%)`
                        : '';
                    return (
                      <div key={tb.category} className="flex justify-between text-[#594336]">
                        <span>
                          {TAX_LABELS[tb.category] ?? `PBJT ${tb.category}`}
                          {pct}
                        </span>
                        <span>{formatRp(tb.tax)}</span>
                      </div>
                    );
                  })
              ) : receipt.tax > 0 ? (
                <div className="flex justify-between text-[#594336]">
                  <span>PBJT</span>
                  <span>{formatRp(receipt.tax)}</span>
                </div>
              ) : null}
              <div className="flex justify-between text-base font-bold text-[#1E130D] pt-2 border-t border-[#594336]/20">
                <span>Total Bayar</span>
                <span>{formatRp(receipt.total)}</span>
              </div>
            </div>

            {/* Payments */}
            <div className="py-3 border-b border-dashed border-[#594336]/30 space-y-1 tabular-nums text-[11px]">
              {receipt.payments.map((pm, idx) => (
                <div key={idx} className="space-y-0.5">
                  <div className="flex justify-between">
                    <span className="text-[#594336]">
                      Bayar ({METHOD_LABELS[pm.method] ?? pm.method})
                    </span>
                    <span className="font-semibold text-[#1E130D]">{formatRp(pm.amount)}</span>
                  </div>
                  {pm.method === 'cash' && pm.tendered !== null && pm.tendered > pm.amount && (
                    <div className="flex justify-between text-[10.5px] text-[#594336] pl-2">
                      <span>Uang Tunai Diterima</span>
                      <span>{formatRp(pm.tendered)}</span>
                    </div>
                  )}
                </div>
              ))}
              {changeAmount > 0 && (
                <div className="flex justify-between text-[#163B28] font-semibold">
                  <span>Kembalian Tunai</span>
                  <span>{formatRp(changeAmount)}</span>
                </div>
              )}
            </div>

            {/* QR Footer */}
            <footer className="pt-4 text-center space-y-2">
              {(() => {
                const origin =
                  typeof window !== 'undefined' ? window.location.origin : 'https://coffeecue.id';
                const receiptUrl = `${origin}/r/${encodeURIComponent(receipt.receiptToken)}`;
                return (
                  <img
                    src={renderQrDataUri(receiptUrl)}
                    alt={`QR Struk Digital ${receipt.receiptToken}`}
                    width={104}
                    height={104}
                    className="w-[104px] h-[104px] mx-auto rounded-xl bg-white p-1.5 border border-[#594336]/20"
                  />
                );
              })()}
              <div className="font-mono text-[10px] text-[#594336]">
                /r/{receipt.receiptToken}
              </div>
              <p className="text-[11px] text-[#594336]">
                Terima kasih telah berkunjung ke {data.store.name}.
              </p>
            </footer>
          </motion.article>
        )}
      </div>
    </main>
  );
};
