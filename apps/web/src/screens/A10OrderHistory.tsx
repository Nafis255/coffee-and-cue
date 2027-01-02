import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ReceiptText,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { formatOrderCode } from '@coffee-and-cue/shared';
import {
  api,
  formatRp,
  type ApiOrderDetail,
  type ApiOrderSummary,
} from '../lib/api.js';
import { FeedbackBanner } from '../components/FeedbackBanner.js';
import { useRealtimeRefresh } from '../lib/useRealtimeEvents.js';

interface A10OrderHistoryProps {
  initialSearch?: string;
  onConsumeInitialSearch?: () => void;
}

const STATUS_BADGES: Record<string, { label: string; cls: string }> = {
  paid: { label: 'Lunas', cls: 'bg-[#163B28]/12 text-[#163B28]' },
  open: { label: 'Terbuka', cls: 'bg-amber-500/15 text-amber-800' },
  void: { label: 'Dibatalkan', cls: 'bg-rose-600/15 text-rose-700' },
};

const TYPE_LABELS: Record<string, string> = {
  dine_in: 'Makan di Tempat',
  takeaway: 'Bawa Pulang',
  table_play: 'Meja Biliar',
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  debit: 'Kartu Debit',
  transfer: 'Transfer Bank',
};

export const A10OrderHistory: React.FC<A10OrderHistoryProps> = ({
  initialSearch,
  onConsumeInitialSearch,
}) => {
  const [orders, setOrders] = useState<ApiOrderSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ApiOrderDetail | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [search, setSearch] = useState<string>(initialSearch ?? '');
  const [debouncedSearch, setDebouncedSearch] = useState<string>(initialSearch ?? '');
  const [loading, setLoading] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);
  const detailReqSeqRef = useRef(0);
  const detailPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialSearch) {
      setSearch(initialSearch);
      setDebouncedSearch(initialSearch);
      onConsumeInitialSearch?.();
    }
  }, [initialSearch, onConsumeInitialSearch]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  // 2-step void confirmation state with 4s auto-reset
  const [voidReason, setVoidReason] = useState('');
  const [confirmVoidArmed, setConfirmVoidArmed] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [voiding, setVoiding] = useState(false);

  const loadOrders = useCallback(
    async (appendCursor?: string) => {
      if (!appendCursor) {
        abortRef.current?.abort();
        abortRef.current = new AbortController();
      }
      const signal = !appendCursor ? abortRef.current?.signal : undefined;
      if (appendCursor) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await api.getOrders(
          {
            status: statusFilter || undefined,
            type: typeFilter || undefined,
            search: debouncedSearch.trim() || undefined,
            from: fromDate || undefined,
            to: toDate || undefined,
            limit: 40,
            cursor: appendCursor,
          },
          signal
        );
        if (appendCursor) {
          setOrders((prev) => {
            const seen = new Set(prev.map((o) => o.id));
            return [...prev, ...res.orders.filter((o) => !seen.has(o.id))];
          });
        } else {
          setOrders(res.orders);
          setSelectedId((prev) =>
            prev && res.orders.some((o) => o.id === prev) ? prev : (res.orders[0]?.id ?? null)
          );
        }
        setNextCursor(res.nextCursor ?? null);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Gagal memuat riwayat pesanan');
      } finally {
        if (appendCursor) {
          setLoadingMore(false);
        } else {
          setLoading(false);
        }
      }
    },
    [statusFilter, typeFilter, debouncedSearch, fromDate, toDate]
  );

  useEffect(() => {
    void loadOrders();
    return () => abortRef.current?.abort();
  }, [loadOrders]);

  const loadDetail = useCallback(async (id: string, silent = false) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    const reqSeq = detailReqSeqRef.current + 1;
    detailReqSeqRef.current = reqSeq;

    if (!silent) {
      setLoadingDetail(true);
      setConfirmVoidArmed(false);
      setVoidReason('');
    }
    try {
      const res = await api.getOrderDetail(id, controller.signal);
      if (detailReqSeqRef.current !== reqSeq || controller.signal.aborted) return;
      setDetail(res.order);
    } catch (err) {
      if (controller.signal.aborted || detailReqSeqRef.current !== reqSeq) return;
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Gagal memuat detail pesanan');
      }
    } finally {
      if (!silent && detailReqSeqRef.current === reqSeq) {
        setLoadingDetail(false);
      }
    }
  }, []);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    } else {
      detailAbortRef.current?.abort();
      setDetail(null);
    }
    return () => detailAbortRef.current?.abort();
  }, [selectedId, loadDetail]);

  useRealtimeRefresh(
    ['order.updated', 'table.updated'],
    () => {
      // Preserve loaded pagination when user already loaded older pages
      if (orders.length <= 40) {
        void loadOrders();
      }
      if (selectedId) {
        void loadDetail(selectedId, true);
      }
    },
    true
  );

  useEffect(() => {
    if (!confirmVoidArmed) return;
    const t = window.setTimeout(() => setConfirmVoidArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmVoidArmed]);

  const handleVoidAction = async () => {
    if (!detail || !selectedId || detail.id !== selectedId || loadingDetail) return;
    const trimmed = voidReason.trim();
    if (!trimmed) {
      setError('Alasan pembatalan wajib diisi sebelum membatalkan pesanan.');
      return;
    }
    if (!confirmVoidArmed) {
      setError(null);
      setConfirmVoidArmed(true);
      return;
    }
    setVoiding(true);
    setError(null);
    try {
      const res = await api.voidOrder(detail.id, trimmed);
      setConfirmVoidArmed(false);
      setVoidReason('');
      setToast(
        `Pesanan #${detail.orderCode} dibatalkan.${res.order.stockRestored ? ' Stok resep otomatis dikembalikan.' : ''}`
      );
      window.setTimeout(() => setToast(null), 4000);
      await Promise.all([loadOrders(), loadDetail(detail.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membatalkan pesanan');
    } finally {
      setVoiding(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="admin-hero p-5 sm:px-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            Riwayat Pesanan &amp; Pembatalan
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#fbf1e6] mt-0.5">
            Daftar Transaksi, Struk &amp; Pembatalan
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadOrders()}
          className="min-h-[38px] px-4 rounded-full text-xs font-medium text-[#faecdc] border border-white/15 hover:bg-white/10 inline-flex items-center gap-1.5 self-start md:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Muat Ulang</span>
        </button>
      </div>

      {toast && <FeedbackBanner tone="success" message={toast} onDismiss={() => setToast(null)} />}

      {error && <FeedbackBanner tone="error" message={error} onDismiss={() => setError(null)} />}

      {/* Search & Filter Bar */}
      <div className="admin-card p-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            className="w-4 h-4 text-[#5e4d41] absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode pesanan, kasir, meja, atau menu..."
            className="w-full rounded-full bg-white border border-[#2a1d15]/12 pl-9 pr-4 py-2 text-xs text-[#2a1d15] placeholder:text-[#5e4d41]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-full bg-white border border-[#2a1d15]/12 px-3.5 py-2 text-xs font-semibold text-[#2a1d15]"
        >
          <option value="">Semua Status</option>
          <option value="paid">Lunas</option>
          <option value="open">Terbuka</option>
          <option value="void">Dibatalkan</option>
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-full bg-white border border-[#2a1d15]/12 px-3.5 py-2 text-xs font-semibold text-[#2a1d15]"
        >
          <option value="">Semua Tipe</option>
          <option value="dine_in">Makan di Tempat</option>
          <option value="takeaway">Bawa Pulang</option>
          <option value="table_play">Meja Biliar</option>
        </select>
        <div className="flex items-center gap-1.5 text-xs">
          <input
            type="date"
            aria-label="Tanggal mulai"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-full bg-white border border-[#2a1d15]/12 px-3 py-1.5 text-xs font-semibold text-[#2a1d15] tabular-nums"
          />
          <span className="text-[#5e4d41]">s/d</span>
          <input
            type="date"
            aria-label="Tanggal akhir"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-full bg-white border border-[#2a1d15]/12 px-3 py-1.5 text-xs font-semibold text-[#2a1d15] tabular-nums"
          />
        </div>
      </div>

      {/* Master-Detail Split */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
        <div className="admin-card overflow-hidden md:col-span-7 min-w-0">
          <div className="max-h-[580px] overflow-y-auto divide-y divide-[#2a1d15]/8">
            {orders.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#5e4d41]">
                Tidak ada pesanan sesuai filter.
              </div>
            ) : (
              orders.map((o) => {
                const badge = STATUS_BADGES[o.status] ?? {
                  label: o.status,
                  cls: 'bg-[#2a1d15]/10 text-[#2a1d15]',
                };
                const displayCode = formatOrderCode(o.id);
                const active = selectedId === o.id;
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(o.id);
                      if (typeof window !== 'undefined' && window.innerWidth < 768) {
                        window.requestAnimationFrame(() => {
                          detailPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        });
                      }
                    }}
                    className={`w-full text-left px-4 py-3.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      active ? 'bg-[#f3e2cc]/65' : 'hover:bg-white/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#2a1d15]">
                          #{displayCode}
                        </span>
                        <span className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-full ${badge.cls}`}>
                          {badge.label}
                        </span>
                        <span className="text-[10.5px] text-[#5e4d41]">
                          {TYPE_LABELS[o.type] ?? o.type}
                          {o.dineInTable ? ` · ${o.dineInTable}` : ''}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#6a5546] truncate mt-1">
                        {o.cashierName} · {new Date(o.createdAt).toLocaleString('id-ID')}
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="text-sm font-semibold text-[#2a1d15]">{formatRp(o.total)}</div>
                      <div className="text-[10.5px] text-[#5e4d41]">
                        {o.paymentMethods
                          .map((m) => PAYMENT_METHOD_LABELS[m] ?? m)
                          .join(', ') || '-'}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
          {orders.length > 0 && (
            <div className="px-4 py-3 border-t border-[#2a1d15]/8 flex items-center justify-between gap-3 bg-white/50">
              <span className="text-[11px] text-[#6a5546] tabular-nums">
                Menampilkan {orders.length} pesanan
              </span>
              {nextCursor && (
                <button
                  type="button"
                  disabled={loadingMore || loading}
                  onClick={() => void loadOrders(nextCursor)}
                  className="px-3.5 py-1.5 rounded-full bg-[#2e1f17] text-[#fbf1e6] text-xs font-semibold hover:bg-[#4a3122] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {loadingMore ? 'Memuat...' : 'Muat Pesanan Sebelumnya'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Detail Card */}
        <div
          ref={detailPanelRef}
          className="admin-card p-5 space-y-4 md:col-span-5 md:sticky md:top-4 min-w-0 scroll-mt-4"
        >
          {loadingDetail ? (
            <div className="py-10 text-center text-xs text-[#5e4d41]">Memuat detail pesanan...</div>
          ) : !detail ? (
            <div className="py-10 text-center text-xs text-[#5e4d41]">
              Pilih salah satu pesanan untuk melihat rincian struk atau membatalkan pesanan.
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-[#2a1d15]/10 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <ReceiptText className="w-4 h-4 text-[#a0673f]" aria-hidden="true" />
                    <h2 className="font-mono text-base font-bold text-[#2a1d15]">
                      #{formatOrderCode(detail.id)}
                    </h2>
                    <span
                      className={`text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full ${
                        STATUS_BADGES[detail.status]?.cls ?? ''
                      }`}
                    >
                      {STATUS_BADGES[detail.status]?.label ?? detail.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5e4d41] mt-1">
                    {detail.cashierName} ({detail.deviceName}) ·{' '}
                    {new Date(detail.createdAt).toLocaleString('id-ID')}
                  </p>
                </div>
                {detail.status === 'paid' && (
                  <a
                    href={`/r/${encodeURIComponent(detail.receiptToken)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 rounded-full bg-[#2e1f17] text-[#fbf1e6] px-3 py-1.5 text-[11px] font-semibold hover:bg-[#4a3122] transition-colors"
                  >
                    Struk QR
                  </a>
                )}
              </div>

              {/* Items */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5e4d41]">
                  Item &amp; Sesi Meja
                </div>
                <div className="space-y-1.5 text-xs tabular-nums">
                  {detail.items.map((it) => (
                    <div
                      key={it.id}
                      className={`flex justify-between ${it.status === 'void' ? 'line-through text-rose-700/70' : 'text-[#2a1d15]'}`}
                    >
                      <span>
                        {it.qty}× {it.name}
                      </span>
                      <span className="font-semibold">{formatRp(it.qty * it.unitPrice)}</span>
                    </div>
                  ))}
                  {detail.sessions.map((s) => (
                    <div key={s.id} className="space-y-0.5 text-[#7a4a2b]">
                      <div className="flex justify-between">
                        <span>Meja {s.tableCode} (Sesi Biliar)</span>
                        <span className="font-semibold">{formatRp(s.amount)}</span>
                      </div>
                      {Array.isArray(s.rateBreakdown) &&
                        s.rateBreakdown
                          .filter(
                            (rb) =>
                              (rb as { note?: string }).note !== 'transferred_prepaid'
                          )
                          .map((rb, idx) => {
                            const row = rb as {
                              planName?: string;
                              label?: string;
                              minutes?: number;
                              amount?: number;
                            };
                            return (
                              <div
                                key={idx}
                                className="flex justify-between pl-3 text-[11px] text-[#5e4d41]"
                              >
                                <span>
                                  • {row.planName ?? row.label ?? 'Tarif Meja'} (
                                  {row.minutes ?? 0} mnt)
                                </span>
                                <span>{formatRp(row.amount ?? 0)}</span>
                              </div>
                            );
                          })}
                    </div>
                  ))}
                </div>
              </div>

              {/* Totals */}
              <div className="space-y-1 text-xs pt-3 border-t border-[#2a1d15]/10 tabular-nums">
                <div className="flex justify-between text-[#5e4d41]">
                  <span>Subtotal</span>
                  <span>{formatRp(detail.subtotal)}</span>
                </div>
                {detail.discount > 0 && (
                  <div className="flex justify-between text-rose-700">
                    <span>Diskon {detail.discountReason ? `(${detail.discountReason})` : ''}</span>
                    <span>-{formatRp(detail.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#5e4d41]">
                  <span>Biaya Layanan</span>
                  <span>{formatRp(detail.service)}</span>
                </div>
                {Array.isArray(detail.taxBreakdown) && detail.taxBreakdown.length > 0 ? (
                  detail.taxBreakdown.map((tb) => (
                    <div key={tb.category} className="flex justify-between text-[#5e4d41]">
                      <span>
                        PBJT {tb.category === 'fnb' ? 'F&B' : tb.category === 'hiburan' ? 'Hiburan' : 'Hiburan Khusus'} (
                        {(tb.taxRateBps / 100).toFixed(0)}%)
                      </span>
                      <span>{formatRp(tb.tax)}</span>
                    </div>
                  ))
                ) : (
                  <div className="flex justify-between text-[#5e4d41]">
                    <span>PBJT</span>
                    <span>{formatRp(detail.tax)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold text-[#2a1d15] pt-1.5 border-t border-[#2a1d15]/10">
                  <span>Total Tagihan</span>
                  <span>{formatRp(detail.total)}</span>
                </div>
              </div>

              {/* Payments */}
              {detail.payments.length > 0 && (
                <div className="space-y-1 text-xs pt-2 border-t border-[#2a1d15]/10 tabular-nums">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5e4d41]">
                    Pembayaran
                  </div>
                  {detail.payments.map((pm) => (
                    <div key={pm.id} className="flex justify-between">
                      <span className="font-semibold text-[#5e4d41]">
                        {PAYMENT_METHOD_LABELS[pm.method] ?? pm.method}
                      </span>
                      <span className="font-semibold">{formatRp(pm.amount)}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Void Info or Void Action */}
              {detail.status === 'void' ? (
                <div className="rounded-2xl bg-rose-600/10 border border-rose-600/20 p-3.5 text-xs text-rose-900 space-y-1">
                  <div className="font-semibold inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Pesanan Dibatalkan</span>
                  </div>
                  <div>Alasan: {detail.voidReason ?? '-'}</div>
                  <div className="text-[11px] text-rose-800/80">
                    Oleh {detail.voidedByName ?? 'Admin'} ·{' '}
                    {detail.voidedAt ? new Date(detail.voidedAt).toLocaleString('id-ID') : ''}
                  </div>
                </div>
              ) : (
                <div className="pt-3 border-t border-[#2a1d15]/10 space-y-2.5">
                  {detail.sessions.some((s) => !s.endedAt) && (
                    <div className="rounded-xl bg-amber-500/15 border border-amber-600/30 px-3 py-2 text-[11px] font-semibold text-amber-950 flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-800" />
                      <span>
                        Perhatian: Meja biliar pada pesanan ini masih aktif berjalan. Membatalkan
                        pesanan akan langsung menghentikan sesi meja sekarang juga.
                      </span>
                    </div>
                  )}
                  <label className="block text-xs font-semibold text-[#2a1d15]">
                    Batalkan Pesanan
                    <input
                      type="text"
                      value={voidReason}
                      onChange={(e) => setVoidReason(e.target.value)}
                      placeholder="Wajib isi alasan pembatalan (mis. salah input kasir)..."
                      className="mt-1.5 w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-normal text-[#2a1d15]"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={voiding || loadingDetail || detail.id !== selectedId}
                    onClick={() => void handleVoidAction()}
                    className={`w-full min-h-[42px] rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      confirmVoidArmed
                        ? 'bg-rose-700 text-white hover:bg-rose-800'
                        : 'bg-rose-600/12 text-rose-800 hover:bg-rose-600/20'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {voiding
                        ? 'Memproses Pembatalan...'
                        : confirmVoidArmed
                          ? 'Klik Sekali Lagi untuk Konfirmasi Batal'
                          : detail.sessions.some((s) => !s.endedAt)
                            ? 'Batalkan Pesanan & Hentikan Meja Aktif'
                            : detail.status === 'paid' && detail.items.some((i) => i.status === 'active')
                              ? 'Batalkan Pesanan & Kembalikan Stok'
                              : 'Batalkan Pesanan'}
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
