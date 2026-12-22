import { useState } from 'react';
import { can } from '@coffee-and-cue/shared';
import { CreditCard, Edit3, Printer, Trash2 } from 'lucide-react';
import type { LocalOrder, LocalUser } from '../lib/db.js';
import { printThermalReceipt } from '../lib/receipt.js';
import { formatRp } from '../lib/sync.js';
import { ManagerPinModal } from '../components/ManagerPinModal.js';

interface K7OpenOrdersProps {
  orders: LocalOrder[];
  activeUser: LocalUser;
  users: LocalUser[];
  isOffline: boolean;
  theme: 'night' | 'day';
  onEditOrder: (order: LocalOrder) => void;
  onPayOrder: (order: LocalOrder) => void;
  onVoidOrder: (orderId: string, reason: string, approver?: LocalUser) => Promise<void>;
}

export function K7OpenOrders({
  orders,
  activeUser,
  users,
  isOffline,
  theme,
  onEditOrder,
  onPayOrder,
  onVoidOrder,
}: K7OpenOrdersProps) {
  const isNight = theme === 'night';
  const [tab, setTab] = useState<'open' | 'paid'>('open');
  const [voidTarget, setVoidTarget] = useState<LocalOrder | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [needApproverModal, setNeedApproverModal] = useState(false);

  const openOrders = orders.filter((o) => o.status === 'open');
  const paidOrders = orders.filter((o) => o.status === 'paid');
  const visibleOrders = tab === 'open' ? openOrders : paidOrders;

  const confirmVoid = async () => {
    if (!voidTarget || !voidReason.trim()) return;
    if (voidTarget.status === 'paid' && !can(activeUser.role, 'pos:void_paid_order')) {
      setNeedApproverModal(true);
      return;
    }
    await onVoidOrder(voidTarget.id, voidReason.trim());
    setVoidTarget(null);
    setVoidReason('');
  };

  return (
    <div className="mx-auto max-w-6xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="font-display text-3xl font-semibold">K7 · Pesanan Terbuka &amp; Riwayat Shift</h1>
          <p className="text-xs opacity-70 mt-1">
            Termasuk pesanan lintas shift (POS-10), cetak ulang tercatat (POS-09), dan void lunas berizin (POS-12).
          </p>
        </div>
        <div className="inline-flex rounded-full bg-white/10 p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setTab('open')}
            className={`px-3.5 py-1.5 rounded-full cursor-pointer ${
              tab === 'open' ? 'bg-[#D9A66C] text-[#1A100A]' : 'opacity-75'
            }`}
          >
            Terbuka ({openOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('paid')}
            className={`px-3.5 py-1.5 rounded-full cursor-pointer ${
              tab === 'paid' ? 'bg-[#D9A66C] text-[#1A100A]' : 'opacity-75'
            }`}
          >
            Lunas Shift Ini ({paidOrders.length})
          </button>
        </div>
      </div>

      {visibleOrders.length === 0 ? (
        <div className={`rounded-3xl p-12 text-center text-sm opacity-65 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          {tab === 'open'
            ? 'Belum ada pesanan terbuka. Buat pesanan baru di Beranda Kasir (K3) atau Denah Meja (K4).'
            : 'Belum ada pesanan lunas pada shift ini.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleOrders.map((order) => {
            const hasRunningSession = (order.sessions ?? []).some((s) => s.endedAt === null);
            return (
              <div
                key={order.id}
                className={`rounded-3xl p-5 flex flex-col justify-between ${isNight ? 'pos-card-night' : 'pos-card-day'}`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-[#D9A66C]/15 px-3 py-1 text-xs font-semibold text-[#D9A66C]">
                      {order.type === 'dine_in'
                        ? `Meja ${order.dineInTable ?? '-'}`
                        : order.type === 'table_play'
                          ? `Biliar ${(order.sessions ?? []).map((s) => s.tableCode).join(', ') || ''}`
                          : 'Takeaway'}
                    </span>
                    <span className="text-xs opacity-65 tabular-nums">
                      {new Date(order.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>

                  <div className="mt-3 space-y-1 text-xs">
                    {(order.sessions ?? []).map((s) => (
                      <div key={s.id} className="flex justify-between font-semibold text-[#D9A66C]">
                        <span>Sesi Meja {s.tableCode}</span>
                        <span className="tabular-nums">
                          {s.endedAt === null ? 'Sedang main' : formatRp(s.amount)}
                        </span>
                      </div>
                    ))}
                    {order.items
                      .filter((i) => i.status === 'active')
                      .map((it) => (
                        <div key={it.id} className="flex justify-between">
                          <span>
                            {it.qty}× {it.name}
                          </span>
                          <span className="tabular-nums opacity-80">{formatRp(it.qty * it.unitPrice)}</span>
                        </div>
                      ))}
                  </div>

                  <div className="mt-4 flex justify-between border-t border-white/10 pt-3 font-bold">
                    <span className="text-xs opacity-75">Total Tagihan</span>
                    <span className="tabular-nums text-[#D9A66C]">{formatRp(order.total)}</span>
                  </div>
                </div>

                {order.status === 'open' ? (
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() => onEditOrder(order)}
                      className={`flex-1 inline-flex items-center justify-center gap-1 rounded-full py-2 text-xs font-semibold cursor-pointer ${
                        isNight ? 'bg-white/8 hover:bg-white/14' : 'bg-[#1A100A]/8 hover:bg-[#1A100A]/14'
                      }`}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Ubah</span>
                    </button>
                    <button
                      type="button"
                      disabled={hasRunningSession}
                      title={hasRunningSession ? 'Akhiri sesi meja di K4 terlebih dahulu' : undefined}
                      onClick={() => onPayOrder(order)}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-full bg-[#D9A66C] py-2 text-xs font-bold text-[#1A100A] disabled:opacity-40 cursor-pointer"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      <span>{hasRunningSession ? 'Meja Aktif' : 'Bayar'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoidTarget(order)}
                      aria-label="Void pesanan"
                      className="rounded-full bg-red-500/15 p-2 text-red-400 hover:bg-red-500/25 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void printThermalReceipt(order, '80mm', {
                          cashier: activeUser,
                          isOffline,
                          isReprint: true,
                        })
                      }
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
                      className="inline-flex items-center justify-center gap-1 rounded-full bg-red-500/15 px-3.5 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/25 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Void Lunas</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {voidTarget && !needApproverModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className={`w-full max-w-md rounded-3xl p-6 ${isNight ? 'pos-card-night text-[#F5EFE6]' : 'pos-card-day text-[#1A100A]'}`}>
            <h2 className="font-display text-2xl font-semibold">
              Batalkan (Void) Pesanan {voidTarget.status === 'paid' ? 'Lunas' : ''}?
            </h2>
            <p className="mt-1 text-xs opacity-75">
              Alasan pembatalan wajib diisi untuk dicatat dalam log audit{voidTarget.status === 'paid' ? ' & memerlukan PIN Manajer' : ''}.
            </p>
            <input
              type="text"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Contoh: Tamu batal pesan / salah input meja"
              className={`mt-4 w-full rounded-xl px-3.5 py-2.5 text-sm outline-none ${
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
                Konfirmasi Void
              </button>
            </div>
          </div>
        </div>
      )}

      <ManagerPinModal
        open={needApproverModal && voidTarget !== null}
        title="Otorisasi Void Pesanan Lunas"
        description="Void pesanan yang sudah dibayar wajib disetujui PIN Manajer atau Pemilik (POS-12)."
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
    </div>
  );
}
