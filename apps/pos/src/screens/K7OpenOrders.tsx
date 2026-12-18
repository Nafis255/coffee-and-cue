import { useState } from 'react';
import { CreditCard, Edit3, Trash2 } from 'lucide-react';
import type { LocalOrder } from '../lib/db.js';
import { formatRp } from '../lib/sync.js';

interface K7OpenOrdersProps {
  orders: LocalOrder[];
  theme: 'night' | 'day';
  onEditOrder: (order: LocalOrder) => void;
  onPayOrder: (order: LocalOrder) => void;
  onVoidOrder: (orderId: string, reason: string) => Promise<void>;
}

export function K7OpenOrders({
  orders,
  theme,
  onEditOrder,
  onPayOrder,
  onVoidOrder,
}: K7OpenOrdersProps) {
  const isNight = theme === 'night';
  const [voidTarget, setVoidTarget] = useState<LocalOrder | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const openOrders = orders.filter((o) => o.status === 'open');

  const confirmVoid = async () => {
    if (!voidTarget || !voidReason.trim()) return;
    await onVoidOrder(voidTarget.id, voidReason.trim());
    setVoidTarget(null);
    setVoidReason('');
  };

  return (
    <div className="mx-auto max-w-6xl p-4">
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="font-display text-3xl font-semibold">K7 · Pesanan Terbuka</h1>
          <p className="text-xs opacity-70 mt-1">
            Daftar pesanan belum lunas pada shift aktif. Bisa ditambah item, dibayar, atau di-void dengan alasan.
          </p>
        </div>
        <span className="rounded-full bg-[#D9A66C]/20 px-4 py-1.5 text-xs font-bold text-[#D9A66C] tabular-nums">
          {openOrders.length} Terbuka
        </span>
      </div>

      {openOrders.length === 0 ? (
        <div className={`rounded-3xl p-12 text-center text-sm opacity-65 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          Belum ada pesanan terbuka. Buat pesanan baru di Beranda Kasir (K3).
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {openOrders.map((order) => (
            <div
              key={order.id}
              className={`rounded-3xl p-5 flex flex-col justify-between ${isNight ? 'pos-card-night' : 'pos-card-day'}`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-[#D9A66C]/15 px-3 py-1 text-xs font-semibold text-[#D9A66C]">
                    {order.type === 'dine_in' ? `Meja ${order.dineInTable ?? '-'}` : 'Takeaway'}
                  </span>
                  <span className="text-xs opacity-65 tabular-nums">
                    {new Date(order.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>

                <div className="mt-3 space-y-1 text-xs">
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
                  onClick={() => onPayOrder(order)}
                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-full bg-[#D9A66C] py-2 text-xs font-bold text-[#1A100A] cursor-pointer"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  <span>Bayar</span>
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
            </div>
          ))}
        </div>
      )}

      {voidTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className={`w-full max-w-md rounded-3xl p-6 ${isNight ? 'pos-card-night text-[#F5EFE6]' : 'pos-card-day text-[#1A100A]'}`}>
            <h2 className="font-display text-2xl font-semibold">Batalkan (Void) Pesanan?</h2>
            <p className="mt-1 text-xs opacity-75">
              Alasan pembatalan wajib diisi untuk dicatat dalam log audit (TDD §3).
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
                onClick={confirmVoid}
                className="rounded-full bg-red-500 px-5 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
              >
                Konfirmasi Void
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
