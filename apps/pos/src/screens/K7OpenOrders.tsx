import { useEffect, useState } from 'react';
import { can } from '@coffee-and-cue/shared';
import {
  CreditCard,
  Edit3,
  GitMerge,
  Printer,
  Scissors,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import type { LocalOrder, LocalOrderItem, LocalUser } from '../lib/db.js';
import { printCheckerTicket, printThermalReceipt } from '../lib/receipt.js';
import { formatRp } from '../lib/sync.js';
import { ManagerPinModal } from '../components/ManagerPinModal.js';
import type { PosNotifyInput } from '../components/PosToast.js';

interface K7OpenOrdersProps {
  orders: LocalOrder[];
  activeUser: LocalUser;
  users: LocalUser[];
  cashierMaxDiscountBps: number;
  isOffline: boolean;
  theme: 'night' | 'day';
  onEditOrder: (order: LocalOrder) => void;
  onPayOrder: (order: LocalOrder) => void;
  onVoidOrder: (orderId: string, reason: string, approver?: LocalUser) => Promise<void>;
  onVoidOrderItem: (
    orderId: string,
    itemId: string,
    reason: string,
    approver?: LocalUser
  ) => Promise<void>;
  onSplitOrder: (sourceOrderId: string, itemIds: string[], newDineInTable?: string) => Promise<void>;
  onMergeOrder: (sourceOrderId: string, targetOrderId: string) => Promise<void>;
  onNotify: (toast: PosNotifyInput) => void;
}

const VOID_REASON_PRESETS = [
  'Tamu batal pesan',
  'Salah input kasir',
  'Bahan habis di dapur/bar',
  'Salah nomor meja',
];

export function K7OpenOrders({
  orders,
  activeUser,
  users,
  cashierMaxDiscountBps,
  isOffline,
  theme,
  onEditOrder,
  onPayOrder,
  onVoidOrder,
  onVoidOrderItem,
  onSplitOrder,
  onMergeOrder,
  onNotify,
}: K7OpenOrdersProps) {
  const isNight = theme === 'night';
  const [tab, setTab] = useState<'open' | 'paid'>('open');
  const [voidTarget, setVoidTarget] = useState<LocalOrder | null>(null);
  const [voidItemTarget, setVoidItemTarget] = useState<{
    order: LocalOrder;
    item: LocalOrderItem;
  } | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [needApproverModal, setNeedApproverModal] = useState(false);
  const [needVoidItemApprover, setNeedVoidItemApprover] = useState(false);

  // Wave 3A: Split & Merge bill modal states
  const [splitTarget, setSplitTarget] = useState<LocalOrder | null>(null);
  const [splitSelectedIds, setSplitSelectedIds] = useState<string[]>([]);
  const [splitNewLabel, setSplitNewLabel] = useState('');
  const [splitBusy, setSplitBusy] = useState(false);

  const [mergeSource, setMergeSource] = useState<LocalOrder | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>('');
  const [mergeBusy, setMergeBusy] = useState(false);

  const openOrders = [...orders.filter((o) => o.status === 'open')].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  const paidOrders = [...orders.filter((o) => o.status === 'paid')].sort((a, b) =>
    (b.paidAt ?? b.createdAt).localeCompare(a.paidAt ?? a.createdAt)
  );
  const visibleOrders = tab === 'open' ? openOrders : paidOrders;
  const accentTextCls = isNight ? 'text-[#D9A66C]' : 'text-[#7C4A1D]';
  const dividerCls = isNight ? 'border-white/10' : 'border-[#2A1D15]/15';
  const dangerPillCls = isNight
    ? 'bg-red-500/15 text-red-300 hover:bg-red-500/25'
    : 'bg-rose-100 text-rose-700 hover:bg-rose-200';

  useEffect(() => {
    const hasOpenModal =
      Boolean(voidItemTarget) ||
      (Boolean(voidTarget) && !needApproverModal) ||
      Boolean(splitTarget) ||
      Boolean(mergeSource);
    if (!hasOpenModal || needApproverModal || needVoidItemApprover) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setVoidItemTarget(null);
        setVoidTarget(null);
        setVoidReason('');
        setSplitTarget(null);
        setSplitSelectedIds([]);
        setMergeSource(null);
        setMergeTargetId('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [voidItemTarget, voidTarget, needApproverModal, needVoidItemApprover, splitTarget, mergeSource]);

  const targetHasActiveItems =
    (voidTarget?.items.filter((i) => i.status === 'active').length ?? 0) > 0;
  const targetHasSessions = (voidTarget?.sessions?.length ?? 0) > 0;
  const targetNeedsManagerPin =
    voidTarget !== null &&
    !can(activeUser.role, 'pos:void_paid_order') &&
    (voidTarget.status === 'paid' || targetHasActiveItems || targetHasSessions);

  const confirmVoid = async () => {
    if (!voidTarget || !voidReason.trim()) return;
    if (targetNeedsManagerPin) {
      setNeedApproverModal(true);
      return;
    }
    try {
      await onVoidOrder(voidTarget.id, voidReason.trim());
      setVoidTarget(null);
      setVoidReason('');
    } catch (err) {
      onNotify({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Gagal membatalkan pesanan.',
      });
    }
  };

  const confirmVoidItem = async () => {
    if (!voidItemTarget || !voidReason.trim()) return;
    const { order, item } = voidItemTarget;
    const remainingFnbSub = order.items
      .filter((it) => it.status === 'active' && it.id !== item.id)
      .reduce((sum, it) => sum + it.qty * it.unitPrice, 0);
    const remainingSessionSub = (order.sessions ?? [])
      .filter((s) => s.amount > 0)
      .reduce((sum, s) => sum + s.amount, 0);
    const nextSubtotal = remainingFnbSub + remainingSessionSub;

    if (order.discount > nextSubtotal) {
      onNotify({
        tone: 'warning',
        message:
          'Diskon pada pesanan melebihi sisa tagihan setelah item dibatalkan. Kurangi atau hapus diskon lewat tombol Ubah terlebih dahulu.',
      });
      return;
    }

    const maxCashierDiscount = Math.floor((nextSubtotal * cashierMaxDiscountBps) / 10_000);
    if (
      order.discount > 0 &&
      order.discount > maxCashierDiscount &&
      !can(activeUser.role, 'pos:discount_over_limit')
    ) {
      setNeedVoidItemApprover(true);
      return;
    }

    try {
      await onVoidOrderItem(order.id, item.id, voidReason.trim());
      setVoidItemTarget(null);
      setVoidReason('');
    } catch (err) {
      onNotify({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Gagal membatalkan item pesanan.',
      });
    }
  };

  const openSplitModal = (order: LocalOrder) => {
    if (order.discount > 0) {
      onNotify({
        tone: 'warning',
        message:
          'Hapus diskon pada pesanan ini melalui tombol Ubah terlebih dahulu sebelum memisah tagihan.',
      });
      return;
    }
    setSplitTarget(order);
    setSplitSelectedIds([]);
    setSplitNewLabel(order.dineInTable ? `${order.dineInTable} (Pisah)` : '');
  };

  const confirmSplitOrder = async () => {
    if (!splitTarget || splitSelectedIds.length === 0) return;
    setSplitBusy(true);
    try {
      await onSplitOrder(splitTarget.id, splitSelectedIds, splitNewLabel.trim() || undefined);
      onNotify({
        tone: 'success',
        message: `${splitSelectedIds.length} item berhasil dipisahkan menjadi tagihan terbuka baru.`,
      });
      setSplitTarget(null);
      setSplitSelectedIds([]);
      setSplitNewLabel('');
    } catch (err) {
      onNotify({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Gagal memisah tagihan.',
      });
    } finally {
      setSplitBusy(false);
    }
  };

  const openMergeModal = (order: LocalOrder) => {
    if (order.discount > 0) {
      onNotify({
        tone: 'warning',
        message:
          'Hapus diskon pada pesanan ini melalui tombol Ubah terlebih dahulu sebelum menggabungkan tagihan.',
      });
      return;
    }
    const candidates = openOrders.filter((o) => o.id !== order.id);
    setMergeSource(order);
    setMergeTargetId(candidates[0]?.id ?? '');
  };

  const confirmMergeOrder = async () => {
    if (!mergeSource || !mergeTargetId) return;
    setMergeBusy(true);
    try {
      await onMergeOrder(mergeSource.id, mergeTargetId);
      onNotify({
        tone: 'success',
        message: 'Dua tagihan berhasil digabungkan menjadi satu pesanan.',
      });
      setMergeSource(null);
      setMergeTargetId('');
    } catch (err) {
      onNotify({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Gagal menggabungkan tagihan.',
      });
    } finally {
      setMergeBusy(false);
    }
  };

  const getOrderBadgeLabel = (o: LocalOrder) =>
    o.type === 'dine_in'
      ? `Meja ${o.dineInTable || 'Tanpa Nomor'}`
      : o.type === 'table_play'
        ? `Biliar ${(o.sessions ?? []).map((s) => s.tableCode).join(', ') || ''}`
        : 'Bawa Pulang';

  return (
    <div className="mx-auto max-w-6xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="font-display text-3xl font-semibold">Pesanan Terbuka &amp; Riwayat Shift</h1>
          <p className="text-xs opacity-75 mt-1">
            Kelola pesanan yang masih berjalan, cetak ulang struk, dan pembatalan pesanan dengan izin manajer.
          </p>
        </div>
        <div
          className={`inline-flex rounded-full p-1 text-xs font-bold ${
            isNight ? 'bg-white/10' : 'bg-[#2A1D15]/10'
          }`}
        >
          <button
            type="button"
            onClick={() => setTab('open')}
            className={`min-h-[44px] px-4 py-1.5 rounded-full cursor-pointer ${
              tab === 'open' ? 'bg-[#D9A66C] text-[#1A100A]' : 'opacity-80'
            }`}
          >
            Terbuka ({openOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('paid')}
            className={`min-h-[44px] px-4 py-1.5 rounded-full cursor-pointer ${
              tab === 'paid' ? 'bg-[#D9A66C] text-[#1A100A]' : 'opacity-80'
            }`}
          >
            Lunas Shift Ini ({paidOrders.length})
          </button>
        </div>
      </div>

      {visibleOrders.length === 0 ? (
        <div className={`rounded-3xl p-12 text-center text-sm opacity-75 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          {tab === 'open'
            ? 'Belum ada pesanan terbuka. Buat pesanan baru di tab Menu atau Meja Biliar.'
            : 'Belum ada pesanan lunas pada shift ini.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleOrders.map((order) => {
            const hasRunningSession = (order.sessions ?? []).some((s) => s.endedAt === null);
            const hasUnpayableRunningSession = (order.sessions ?? []).some(
              (s) => s.endedAt === null && !(s.plannedMinutes && s.plannedMinutes > 0)
            );
            const orderCode = `#${order.receiptToken.slice(0, 6).toUpperCase()}`;
            return (
              <div
                key={order.id}
                className={`rounded-3xl p-5 flex flex-col justify-between ${isNight ? 'pos-card-night' : 'pos-card-day'}`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          isNight
                            ? 'bg-[#D9A66C]/15 text-[#D9A66C]'
                            : 'bg-[#7C4A1D]/15 text-[#7C4A1D]'
                        }`}
                      >
                        {getOrderBadgeLabel(order)}
                      </span>
                      <span className="font-mono text-[11px] font-bold opacity-75">{orderCode}</span>
                    </div>
                    <span className="text-xs opacity-70 tabular-nums shrink-0">
                      {new Date(order.paidAt ?? order.createdAt).toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  <div className="mt-3 space-y-1 text-xs">
                    {(order.sessions ?? []).map((s) => (
                      <div key={s.id} className={`flex justify-between font-semibold ${accentTextCls}`}>
                        <span>Sesi Meja {s.tableCode}</span>
                        <span className="tabular-nums">
                          {s.endedAt === null
                            ? s.plannedMinutes
                              ? `Paket (${formatRp(s.amount)})`
                              : 'Sedang main'
                            : formatRp(s.amount)}
                        </span>
                      </div>
                    ))}
                    {order.items.map((it) => {
                      const isVoid = it.status === 'void';
                      return (
                        <div
                          key={it.id}
                          className={`flex items-center justify-between gap-2 ${
                            isVoid ? 'line-through opacity-45' : ''
                          }`}
                        >
                          <span className="truncate">
                            {it.qty}× {it.name}
                            {isVoid && it.voidReason ? ` (${it.voidReason})` : ''}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="tabular-nums opacity-80">
                              {formatRp(it.qty * it.unitPrice)}
                            </span>
                            {order.status === 'open' && !isVoid && (
                              <button
                                type="button"
                                onClick={() => {
                                  setVoidReason('');
                                  setVoidItemTarget({ order, item: it });
                                }}
                                title="Batalkan item ini"
                                aria-label={`Batal item ${it.name}`}
                                className={`min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-full inline-flex items-center justify-center cursor-pointer ${dangerPillCls}`}
                              >
                                <X className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className={`mt-4 flex justify-between border-t pt-3 font-bold ${dividerCls}`}>
                    <span className="text-xs opacity-75">Total Tagihan</span>
                    <span className={`tabular-nums ${accentTextCls}`}>{formatRp(order.total)}</span>
                  </div>
                </div>

                {order.status === 'open' ? (
                  <div className="mt-4 space-y-2">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => onEditOrder(order)}
                        className={`flex-1 min-h-[44px] inline-flex items-center justify-center gap-1 rounded-full py-2 text-xs font-semibold cursor-pointer ${
                          isNight ? 'bg-white/8 hover:bg-white/14' : 'bg-[#1A100A]/8 hover:bg-[#1A100A]/14'
                        }`}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Ubah</span>
                      </button>
                      <button
                        type="button"
                        disabled={hasUnpayableRunningSession}
                        title={
                          hasUnpayableRunningSession
                            ? 'Akhiri sesi Main Bebas di tab Meja Biliar terlebih dahulu'
                            : undefined
                        }
                        onClick={() => onPayOrder(order)}
                        className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1 rounded-full bg-[#D9A66C] py-2 text-xs font-bold text-[#1A100A] disabled:opacity-40 cursor-pointer"
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        <span>
                          {hasUnpayableRunningSession
                            ? 'Meja Aktif'
                            : hasRunningSession
                              ? 'Bayar Awal'
                              : 'Bayar'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={hasRunningSession}
                        title={
                          hasRunningSession
                            ? 'Akhiri sesi meja di tab Meja Biliar terlebih dahulu sebelum membatalkan pesanan'
                            : 'Batalkan pesanan'
                        }
                        onClick={() => {
                          setVoidReason('');
                          setVoidTarget(order);
                        }}
                        aria-label="Batalkan pesanan"
                        className={`min-w-[44px] min-h-[44px] rounded-full inline-flex items-center justify-center disabled:opacity-35 cursor-pointer ${dangerPillCls}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex gap-1.5">
                      {order.items.some((it) => it.status === 'active') && (
                        <button
                          type="button"
                          onClick={() => {
                            void printCheckerTicket(order, undefined, {
                              cashier: activeUser,
                            })
                              .then(() => {
                                onNotify({
                                  tone: 'success',
                                  message: 'Tiket dapur & bar dikirim ke printer.',
                                });
                              })
                              .catch((err: unknown) => {
                                onNotify({
                                  tone: 'warning',
                                  message:
                                    err instanceof Error
                                      ? err.message
                                      : 'Gagal mencetak tiket dapur & bar.',
                                });
                              });
                          }}
                          title="Cetak tiket pesanan dapur & bar tanpa harga"
                          className={`flex-1 inline-flex items-center justify-center gap-1 rounded-full py-1.5 text-[11px] font-semibold cursor-pointer ${
                            isNight
                              ? 'bg-white/6 hover:bg-white/12 text-[#E5D7C6]'
                              : 'bg-[#1A100A]/6 hover:bg-[#1A100A]/12 text-[#3A271B]'
                          }`}
                        >
                          <UtensilsCrossed className="h-3 w-3" />
                          <span>Tiket Dapur</span>
                        </button>
                      )}
                      {(order.items.filter((it) => it.status === 'active').length >= 2 ||
                        (order.items.some((it) => it.status === 'active') &&
                          (order.sessions?.length ?? 0) > 0)) && (
                        <button
                          type="button"
                          onClick={() => openSplitModal(order)}
                          title="Pisah sebagian item ke tagihan baru"
                          className={`flex-1 inline-flex items-center justify-center gap-1 rounded-full py-1.5 text-[11px] font-semibold cursor-pointer ${
                            isNight
                              ? 'bg-white/6 hover:bg-white/12 text-[#E5D7C6]'
                              : 'bg-[#1A100A]/6 hover:bg-[#1A100A]/12 text-[#3A271B]'
                          }`}
                        >
                          <Scissors className="h-3 w-3" />
                          <span>Pisah</span>
                        </button>
                      )}
                      {openOrders.length >= 2 && (
                        <button
                          type="button"
                          onClick={() => openMergeModal(order)}
                          title="Gabungkan tagihan ini ke pesanan terbuka lain"
                          className={`flex-1 inline-flex items-center justify-center gap-1 rounded-full py-1.5 text-[11px] font-semibold cursor-pointer ${
                            isNight
                              ? 'bg-white/6 hover:bg-white/12 text-[#E5D7C6]'
                              : 'bg-[#1A100A]/6 hover:bg-[#1A100A]/12 text-[#3A271B]'
                          }`}
                        >
                          <GitMerge className="h-3 w-3" />
                          <span>Gabung</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void printThermalReceipt(order, undefined, {
                          cashier: activeUser,
                          isOffline,
                          isReprint: true,
                        })
                          .then(() => {
                            onNotify({
                              tone: 'success',
                              message: 'Struk ulang dikirim ke printer.',
                            });
                          })
                          .catch((err: unknown) => {
                            onNotify({
                              tone: 'warning',
                              message:
                                err instanceof Error
                                  ? err.message
                                  : 'Gagal mencetak ulang struk pada perangkat ini.',
                            });
                          });
                      }}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold cursor-pointer ${
                        isNight ? 'bg-white/8 hover:bg-white/14' : 'bg-[#1A100A]/8 hover:bg-[#1A100A]/14'
                      }`}
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Cetak Ulang</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoidTarget(order)}
                      className={`min-h-[44px] inline-flex items-center justify-center gap-1 rounded-full px-4 py-2 text-xs font-semibold cursor-pointer ${dangerPillCls}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Batalkan</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {voidItemTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Batalkan item pesanan"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <div className={`w-full max-w-md rounded-3xl p-6 ${isNight ? 'pos-card-night text-[#F5EFE6]' : 'pos-card-day text-[#1A100A]'}`}>
            <h2 className="font-display text-2xl font-semibold">
              Batalkan Item: {voidItemTarget.item.name}
            </h2>
            <p className="mt-1 text-xs opacity-75">
              Item batal tetap tampil tercoret di pesanan &amp; tercatat di riwayat aktivitas.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {VOID_REASON_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setVoidReason(preset)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                    voidReason === preset
                      ? 'bg-[#D9A66C] text-[#1A100A]'
                      : isNight
                        ? 'bg-white/10 hover:bg-white/15'
                        : 'bg-[#1A100A]/8 hover:bg-[#1A100A]/14'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Atau ketik alasan pembatalan item..."
              className={`mt-3 w-full rounded-xl px-3.5 py-2.5 text-sm outline-none ${
                isNight ? 'bg-black/40 border border-white/15' : 'bg-white border border-[#1A100A]/15'
              }`}
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setVoidItemTarget(null);
                  setVoidReason('');
                }}
                className="rounded-full px-4 py-2 text-xs font-semibold opacity-75 hover:opacity-100 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!voidReason.trim()}
                onClick={() => void confirmVoidItem()}
                className="rounded-full bg-red-500 px-5 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
              >
                Batalkan Item
              </button>
            </div>
          </div>
        </div>
      )}

      {voidTarget && !needApproverModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Batalkan pesanan"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <div className={`w-full max-w-md rounded-3xl p-6 ${isNight ? 'pos-card-night text-[#F5EFE6]' : 'pos-card-day text-[#1A100A]'}`}>
            <h2 className="font-display text-2xl font-semibold">
              Batalkan Pesanan {voidTarget.status === 'paid' ? 'Lunas' : ''}?
            </h2>
            <p className="mt-1 text-xs opacity-75">
              Alasan pembatalan wajib diisi untuk log audit
              {targetNeedsManagerPin ? ' & memerlukan otorisasi PIN Manajer' : ''}.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {VOID_REASON_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setVoidReason(preset)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                    voidReason === preset
                      ? 'bg-[#D9A66C] text-[#1A100A]'
                      : isNight
                        ? 'bg-white/10 hover:bg-white/15'
                        : 'bg-[#1A100A]/8 hover:bg-[#1A100A]/14'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Contoh: Tamu batal pesan / salah input meja"
              className={`mt-3 w-full rounded-xl px-3.5 py-2.5 text-sm outline-none ${
                isNight ? 'bg-black/40 border border-white/15' : 'bg-white border border-[#1A100A]/15'
              }`}
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setVoidTarget(null);
                  setVoidReason('');
                }}
                className="rounded-full px-4 py-2 text-xs font-semibold opacity-75 hover:opacity-100 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!voidReason.trim()}
                onClick={() => void confirmVoid()}
                className="rounded-full bg-red-500 px-5 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
              >
                Konfirmasi Pembatalan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Split Bill Modal */}
      {splitTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pisah tagihan"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div
            className={`w-full max-w-md rounded-3xl p-6 ${isNight ? 'pos-card-night text-[#F5EFE6]' : 'pos-card-day text-[#1A100A]'}`}
          >
            <h2 className="font-display text-2xl font-semibold">Pisah Tagihan</h2>
            <p className="mt-1 text-xs opacity-75">
              Pilih item dari <strong>{getOrderBadgeLabel(splitTarget)}</strong> yang ingin
              dipindahkan ke tagihan baru.
            </p>

            <div className="mt-4 max-h-56 overflow-y-auto space-y-2 pr-1">
              {splitTarget.items
                .filter((it) => it.status === 'active')
                .map((it) => {
                  const checked = splitSelectedIds.includes(it.id);
                  return (
                    <label
                      key={it.id}
                      className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs cursor-pointer transition ${
                        checked
                          ? 'border-[#D9A66C] bg-[#D9A66C]/15'
                          : isNight
                            ? 'border-white/10 bg-white/5'
                            : 'border-[#1A100A]/12 bg-white/70'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setSplitSelectedIds((prev) =>
                              e.target.checked
                                ? [...prev, it.id]
                                : prev.filter((id) => id !== it.id)
                            );
                          }}
                          className="accent-[#D9A66C] h-4 w-4 rounded shrink-0"
                        />
                        <span className="font-semibold truncate">
                          {it.qty}× {it.name}
                        </span>
                      </div>
                      <span className="tabular-nums opacity-85 shrink-0">
                        {formatRp(it.qty * it.unitPrice)}
                      </span>
                    </label>
                  );
                })}
            </div>

            <label className="mt-4 block text-[11px] font-semibold opacity-80">
              Nama / Nomor Meja Tagihan Baru (Opsional)
              <input
                type="text"
                maxLength={32}
                value={splitNewLabel}
                onChange={(e) => setSplitNewLabel(e.target.value)}
                placeholder="Contoh: 04B atau Tamu B"
                className={`mt-1 w-full rounded-xl px-3.5 py-2 text-xs outline-none ${
                  isNight
                    ? 'bg-black/40 border border-white/15'
                    : 'bg-white border border-[#1A100A]/15'
                }`}
              />
            </label>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSplitTarget(null);
                  setSplitSelectedIds([]);
                }}
                className="rounded-full px-4 py-2 text-xs font-semibold opacity-75 hover:opacity-100 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  splitBusy ||
                  splitSelectedIds.length === 0 ||
                  ((splitTarget.sessions?.length ?? 0) === 0 &&
                    splitSelectedIds.length >=
                      splitTarget.items.filter((it) => it.status === 'active').length)
                }
                onClick={() => void confirmSplitOrder()}
                className="rounded-full bg-[#D9A66C] px-5 py-2 text-xs font-bold text-[#1A100A] disabled:opacity-40 cursor-pointer"
              >
                {splitBusy ? 'Memproses...' : `Pisah (${splitSelectedIds.length} Item)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Merge Bill Modal */}
      {mergeSource && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Gabung tagihan"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div
            className={`w-full max-w-md rounded-3xl p-6 ${isNight ? 'pos-card-night text-[#F5EFE6]' : 'pos-card-day text-[#1A100A]'}`}
          >
            <h2 className="font-display text-2xl font-semibold">Gabung Tagihan</h2>
            <p className="mt-1 text-xs opacity-75">
              Pindahkan seluruh item &amp; sesi meja dari{' '}
              <strong>{getOrderBadgeLabel(mergeSource)}</strong> ({formatRp(mergeSource.total)}) ke
              tagihan tujuan:
            </p>

            <div className="mt-4 max-h-56 overflow-y-auto space-y-2 pr-1">
              {openOrders
                .filter((o) => o.id !== mergeSource.id)
                .map((candidate) => {
                  const selected = mergeTargetId === candidate.id;
                  return (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() => setMergeTargetId(candidate.id)}
                      className={`w-full text-left flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 text-xs cursor-pointer transition ${
                        selected
                          ? 'border-[#D9A66C] bg-[#D9A66C]/15'
                          : isNight
                            ? 'border-white/10 bg-white/5 hover:bg-white/10'
                            : 'border-[#1A100A]/12 bg-white/70 hover:bg-white'
                      }`}
                    >
                      <div>
                        <div className="font-bold">{getOrderBadgeLabel(candidate)}</div>
                        <div className="text-[11px] opacity-70 mt-0.5">
                          {candidate.items.filter((i) => i.status === 'active').length} item aktif
                          {(candidate.sessions?.length ?? 0) > 0
                            ? ` · ${candidate.sessions!.length} sesi meja`
                            : ''}
                        </div>
                      </div>
                      <span className={`font-bold tabular-nums ${accentTextCls}`}>
                        {formatRp(candidate.total)}
                      </span>
                    </button>
                  );
                })}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setMergeSource(null);
                  setMergeTargetId('');
                }}
                className="rounded-full px-4 py-2 text-xs font-semibold opacity-75 hover:opacity-100 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={mergeBusy || !mergeTargetId}
                onClick={() => void confirmMergeOrder()}
                className="rounded-full bg-[#D9A66C] px-5 py-2 text-xs font-bold text-[#1A100A] disabled:opacity-40 cursor-pointer"
              >
                {mergeBusy ? 'Menggabungkan...' : 'Gabungkan Tagihan'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ManagerPinModal
        open={needApproverModal && voidTarget !== null}
        title={
          voidTarget?.status === 'paid'
            ? 'Otorisasi Pembatalan Pesanan Lunas'
            : 'Otorisasi Pembatalan Pesanan Aktif'
        }
        description={
          voidTarget?.status === 'paid'
            ? 'Pembatalan pesanan yang sudah dibayar wajib disetujui PIN Manajer atau Pemilik.'
            : 'Pesanan masih memiliki item atau sesi meja biliar aktif. Minta persetujuan PIN Manajer atau Pemilik.'
        }
        requiredPermission="pos:void_paid_order"
        users={users}
        theme={theme}
        onCancel={() => {
          setNeedApproverModal(false);
        }}
        onApprove={(approver) => {
          if (!voidTarget) return;
          const targetId = voidTarget.id;
          const reason = voidReason.trim();
          setNeedApproverModal(false);
          setVoidTarget(null);
          setVoidReason('');
          void onVoidOrder(targetId, reason, approver);
        }}
      />

      <ManagerPinModal
        open={needVoidItemApprover && voidItemTarget !== null}
        title="Persetujuan Pembatalan Item Berdiskon"
        description="Pembatalan item ini membuat diskon pesanan melampaui batas kasir. Masukkan PIN Manajer atau Pemilik untuk melanjutkan."
        requiredPermission="pos:discount_over_limit"
        users={users}
        theme={theme}
        onCancel={() => setNeedVoidItemApprover(false)}
        onApprove={(approver) => {
          if (!voidItemTarget) return;
          const { order, item } = voidItemTarget;
          const reason = voidReason.trim();
          setNeedVoidItemApprover(false);
          setVoidItemTarget(null);
          setVoidReason('');
          void onVoidOrderItem(order.id, item.id, reason, approver).catch((err) => {
            onNotify({
              tone: 'error',
              message: err instanceof Error ? err.message : 'Gagal membatalkan item pesanan.',
            });
          });
        }}
      />
    </div>
  );
}
