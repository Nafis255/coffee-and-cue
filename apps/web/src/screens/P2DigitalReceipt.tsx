import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Printer,
  QrCode,
  Share2,
} from 'lucide-react';
import { formatRp } from '../lib/api.js';
import { OUTLET_SETTINGS } from '../lib/publicCatalog.js';

interface PublicReceiptResponse {
  store: {
    name: string;
    address: string;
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
        startedAt: '2026-11-29T16:10:00+08:00',
        endedAt: '2026-11-29T18:25:00+08:00',
        amount: 105000,
        rateBreakdown: [
          { planName: 'Tarif Siang (16:10–17:00)', minutes: 50, amount: 33333 },
          { planName: 'Tarif Malam (17:00–18:25)', minutes: 85, amount: 71667 },
        ],
      },
    ],
    payments: [
      { method: 'qris', amount: 150000, tendered: null },
      { method: 'cash', amount: 86775, tendered: 100000 },
    ],
  },
};

export const P2DigitalReceipt: React.FC<P2DigitalReceiptProps> = ({ token, onBack }) => {
  const [paperWidth, setPaperWidth] = useState<'80mm' | '58mm'>('80mm');
  const [data, setData] = useState<PublicReceiptResponse | null>(
    token === 'demo' ? DEMO_RECEIPT : null
  );
  const [loading, setLoading] = useState(token !== 'demo');
  const [notFound, setNotFound] = useState(false);
  const [copied, setCopied] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (token === 'demo') {
      setData(DEMO_RECEIPT);
      setLoading(false);
      setNotFound(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    fetch(`/api/v1/public/receipts/${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error('NOT_FOUND');
        }
        return (await res.json()) as PublicReceiptResponse;
      })
      .then((json) => {
        if (!cancelled) {
          setData(json);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNotFound(true);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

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
    }, 2400);
  };

  const handleCopyLink = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : `https://coffeecue.id/r/${token}`;
    try {
      await navigator.clipboard?.writeText(url);
    } catch {
      // ignore
    }
    setCopied(true);
    setFeedbackMessage('Tautan struk digital disalin.');
    scheduleReset();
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
            Memuat struk digital dari server...
          </div>
        ) : notFound || !receipt || !data ? (
          <div className="glass-dark rounded-3xl p-10 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-[#D9A66C] mx-auto" aria-hidden="true" />
            <h1 className="font-display text-2xl font-semibold text-[#F5ECE2]">
              Struk Tidak Ditemukan
            </h1>
            <p className="text-xs text-[#C4B2A2] max-w-sm mx-auto">
              Token struk <span className="font-mono text-[#F5ECE2]">{token}</span> tidak tersedia
              atau pesanan belum tersinkron dari perangkat kasir.
            </p>
          </div>
        ) : (
          <motion.article
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className={`mx-auto bg-[#FBF7F1] text-[#1E130D] rounded-3xl shadow-[0_28px_70px_-24px_rgba(0,0,0,0.85)] border border-[#E2D2BE] overflow-hidden transition-all ${
              paperWidth === '58mm' ? 'max-w-[300px] p-5 text-[11px]' : 'max-w-[400px] p-7 text-xs'
            }`}
          >
            {/* Header */}
            <header className="text-center pb-4 border-b border-dashed border-[#594336]/30 space-y-1.5">
              <img
                src="/images/v2/logo-black.png"
                alt={data.store.name}
                width={120}
                height={84}
                className="h-12 w-auto mx-auto object-contain"
              />
              <h1 className="font-display text-xl font-bold text-[#1E130D]">{data.store.name}</h1>
              <p className="text-[11px] text-[#594336] leading-snug">{data.store.address}</p>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#163B28]/12 text-[#163B28] px-3 py-0.5 text-[10.5px] font-semibold mt-1">
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                <span>
                  {receipt.status === 'paid'
                    ? 'Lunas · Terverifikasi Server'
                    : receipt.status === 'void'
                      ? 'Dibatalkan (Void)'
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
                  {new Date(receipt.paidAt ?? receipt.createdAt).toLocaleString('id-ID')}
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
              {receipt.sessions.map((s) => (
                <div key={s.id} className="space-y-1">
                  <div className="flex justify-between font-semibold text-[#1E130D]">
                    <span>
                      Sesi Meja Biliar{s.tableCode ? ` (${s.tableCode})` : ''}
                    </span>
                    <span>{formatRp(s.amount)}</span>
                  </div>
                  {Array.isArray(s.rateBreakdown) &&
                    s.rateBreakdown.map((rb, idx) => (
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
              ))}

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
                  <span>Diskon</span>
                  <span>-{formatRp(receipt.discount)}</span>
                </div>
              )}
              {receipt.service > 0 && (
                <div className="flex justify-between text-[#594336]">
                  <span>Service Charge</span>
                  <span>{formatRp(receipt.service)}</span>
                </div>
              )}
              {Array.isArray(receipt.taxBreakdown) && receipt.taxBreakdown.length > 0 ? (
                receipt.taxBreakdown.map((tb) => (
                  <div key={tb.category} className="flex justify-between text-[#594336]">
                    <span>{TAX_LABELS[tb.category] ?? `PBJT ${tb.category}`}</span>
                    <span>{formatRp(tb.tax)}</span>
                  </div>
                ))
              ) : (
                <div className="flex justify-between text-[#594336]">
                  <span>PBJT</span>
                  <span>{formatRp(receipt.tax)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-[#1E130D] pt-2 border-t border-[#594336]/20">
                <span>Total Bayar</span>
                <span>{formatRp(receipt.total)}</span>
              </div>
            </div>

            {/* Payments */}
            <div className="py-3 border-b border-dashed border-[#594336]/30 space-y-1 tabular-nums text-[11px]">
              {receipt.payments.map((pm, idx) => (
                <div key={idx} className="flex justify-between">
                  <span className="text-[#594336]">
                    Bayar ({METHOD_LABELS[pm.method] ?? pm.method})
                  </span>
                  <span className="font-semibold text-[#1E130D]">{formatRp(pm.amount)}</span>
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
                return qrFailed ? (
                  <div className="w-24 h-24 mx-auto rounded-xl bg-[#1E130D] text-[#FBF7F1] grid place-items-center">
                    <QrCode className="w-12 h-12" aria-hidden="true" />
                  </div>
                ) : (
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=128x128&data=${encodeURIComponent(receiptUrl)}`}
                    alt={`QR Struk Digital ${receipt.receiptToken}`}
                    width={104}
                    height={104}
                    onError={() => setQrFailed(true)}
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
