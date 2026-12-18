import { useMemo, useState } from 'react';
import { Minus, Plus, Save, Search, ShoppingBag, Tag, Trash2, CreditCard } from 'lucide-react';
import { calculateOrderTotals, type OrderType } from '@coffee-and-cue/shared';
import type { LocalMenuItem, LocalOrder } from '../lib/db.js';
import { formatRp } from '../lib/sync.js';

export interface CartLine {
  menuItem: LocalMenuItem;
  qty: number;
}

interface K3PosHomeProps {
  menus: LocalMenuItem[];
  theme: 'night' | 'day';
  editingOrder: LocalOrder | null;
  onCancelEdit: () => void;
  onSaveOpenOrder: (data: {
    orderType: OrderType;
    dineInTable: string;
    lines: CartLine[];
    discount: number;
    discountReason: string;
    proceedToPay: boolean;
  }) => Promise<void>;
}

const TAX_CONFIG = {
  serviceChargeBps: 500,
  taxRatesBps: { fnb: 1000, hiburan: 1000, hiburan_khusus: 1000 },
};

export function K3PosHome({
  menus,
  theme,
  editingOrder,
  onCancelEdit,
  onSaveOpenOrder,
}: K3PosHomeProps) {
  const isNight = theme === 'night';
  const activeMenus = useMemo(() => menus.filter((m) => m.active), [menus]);
  const categories = useMemo(
    () => Array.from(new Set(activeMenus.map((m) => m.category))),
    [activeMenus]
  );

  const [selectedCategory, setSelectedCategory] = useState<string>(categories[0] ?? 'Kopi Signature');
  const [search, setSearch] = useState('');
  const [orderType, setOrderType] = useState<OrderType>(editingOrder?.type ?? 'dine_in');
  const [dineInTable, setDineInTable] = useState(editingOrder?.dineInTable ?? 'K-01');
  const [cart, setCart] = useState<CartLine[]>(() => {
    if (!editingOrder) return [];
    return editingOrder.items
      .filter((it) => it.status === 'active')
      .map((it) => {
        const found = menus.find((m) => m.id === it.menuItemId);
        return {
          menuItem: found ?? {
            id: it.menuItemId,
            category: 'Menu',
            name: it.name,
            price: it.unitPrice,
            taxCategory: it.taxCategory,
            active: true,
          },
          qty: it.qty,
        };
      });
  });
  const [discountText, setDiscountText] = useState(editingOrder ? String(editingOrder.discount) : '0');
  const [discountReason, setDiscountReason] = useState(editingOrder?.discountReason ?? '');
  const [saving, setSaving] = useState(false);

  const filteredMenus = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeMenus.filter((m) => {
      if (q) return m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
      return m.category === selectedCategory;
    });
  }, [activeMenus, search, selectedCategory]);

  const rawDiscount = Math.max(0, Number.parseInt(discountText.replace(/\D/g, '') || '0', 10));

  const totals = useMemo(() => {
    const lines = cart.map((c) => ({
      id: c.menuItem.id,
      qty: c.qty,
      unitPrice: c.menuItem.price,
      taxCategory: c.menuItem.taxCategory,
      status: 'active' as const,
    }));
    const rawSub = lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
    const safeDiscount = Math.min(rawDiscount, rawSub);
    return calculateOrderTotals(lines, safeDiscount, TAX_CONFIG);
  }, [cart, rawDiscount]);

  const addItem = (menuItem: LocalMenuItem) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.menuItem.id === menuItem.id);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { menuItem, qty: 1 }];
    });
  };

  const updateQty = (menuItemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.menuItem.id === menuItemId ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0)
    );
  };

  const handleAction = async (proceedToPay: boolean) => {
    if (cart.length === 0) return;
    setSaving(true);
    try {
      await onSaveOpenOrder({
        orderType,
        dineInTable: orderType === 'dine_in' ? dineInTable : '',
        lines: cart,
        discount: totals.discount,
        discountReason,
        proceedToPay,
      });
      setCart([]);
      setDiscountText('0');
      setDiscountReason('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] p-4 grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Menu Catalog */}
      <div className="lg:col-span-8 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {categories.map((cat) => {
              const active = !search && selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setSelectedCategory(cat);
                  }}
                  className={`rounded-full px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-[#D9A66C] text-[#1A100A]'
                      : isNight
                        ? 'bg-white/6 text-[#E5D7C6] hover:bg-white/12'
                        : 'bg-[#1A100A]/6 text-[#3B2A1E] hover:bg-[#1A100A]/12'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari menu kopi / makanan..."
              className={`w-full rounded-full pl-10 pr-4 py-2 text-xs outline-none transition ${
                isNight
                  ? 'bg-white/6 border border-white/10 text-[#F5EFE6] placeholder:text-[#A99886] focus:border-[#D9A66C]'
                  : 'bg-white/80 border border-[#1A100A]/12 text-[#1A100A] placeholder:text-[#786353] focus:border-[#1A100A]'
              }`}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          {filteredMenus.map((item) => {
            const inCart = cart.find((c) => c.menuItem.id === item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => addItem(item)}
                className={`group relative rounded-2xl p-4 text-left transition active:scale-[0.98] cursor-pointer ${
                  isNight
                    ? 'pos-card-night hover:border-[#D9A66C]/50'
                    : 'pos-card-day hover:border-[#1A100A]/30'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#D9A66C]">
                    {item.category}
                  </span>
                  {inCart && (
                    <span className="rounded-full bg-[#D9A66C] px-2 py-0.5 text-[11px] font-bold text-[#1A100A] tabular-nums">
                      {inCart.qty}x
                    </span>
                  )}
                </div>
                <div className="mt-2 font-display text-xl font-semibold leading-snug">
                  {item.name}
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-sm font-bold tabular-nums">{formatRp(item.price)}</span>
                  <span
                    className={`rounded-full p-1.5 transition ${
                      isNight
                        ? 'bg-white/8 group-hover:bg-[#D9A66C] group-hover:text-[#1A100A]'
                        : 'bg-[#1A100A]/8 group-hover:bg-[#1A100A] group-hover:text-white'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Cart & Totals */}
      <aside
        className={`lg:col-span-4 rounded-3xl p-5 flex flex-col justify-between h-fit lg:sticky lg:top-20 ${
          isNight ? 'pos-card-night' : 'pos-card-day'
        }`}
      >
        <div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-[#D9A66C]" />
              <h2 className="font-display text-2xl font-semibold">
                {editingOrder ? 'Ubah Pesanan' : 'Keranjang'}
              </h2>
            </div>
            {editingOrder ? (
              <button
                type="button"
                onClick={onCancelEdit}
                className="text-xs text-amber-400 hover:underline cursor-pointer"
              >
                Batal Ubah
              </button>
            ) : (
              cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="inline-flex items-center gap-1 text-xs opacity-65 hover:opacity-100 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Kosongkan</span>
                </button>
              )
            )}
          </div>

          {/* Order type & table */}
          <div className="mt-4 flex items-center gap-2">
            {(['dine_in', 'takeaway'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setOrderType(t)}
                className={`flex-1 rounded-full py-1.5 text-xs font-semibold transition cursor-pointer ${
                  orderType === t
                    ? 'bg-[#D9A66C] text-[#1A100A]'
                    : isNight
                      ? 'bg-white/6 text-[#E5D7C6]'
                      : 'bg-[#1A100A]/6 text-[#3B2A1E]'
                }`}
              >
                {t === 'dine_in' ? 'Dine-In' : 'Takeaway'}
              </button>
            ))}
            {orderType === 'dine_in' && (
              <input
                type="text"
                value={dineInTable}
                onChange={(e) => setDineInTable(e.target.value)}
                placeholder="Meja"
                className={`w-20 rounded-full px-3 py-1.5 text-center text-xs font-semibold outline-none ${
                  isNight
                    ? 'bg-white/8 border border-white/10 text-[#F5EFE6]'
                    : 'bg-white border border-[#1A100A]/15 text-[#1A100A]'
                }`}
              />
            )}
          </div>

          {/* Cart Items */}
          <div className="mt-4 max-h-64 overflow-y-auto space-y-2.5 pr-1">
            {cart.length === 0 ? (
              <div className="py-10 text-center text-xs opacity-60">
                Pilih menu di sebelah kiri untuk menambahkan ke pesanan.
              </div>
            ) : (
              cart.map((line) => (
                <div
                  key={line.menuItem.id}
                  className={`flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 ${
                    isNight ? 'bg-white/5' : 'bg-[#1A100A]/5'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{line.menuItem.name}</div>
                    <div className="text-xs opacity-70 tabular-nums">
                      {formatRp(line.menuItem.price)} × {line.qty}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateQty(line.menuItem.id, -1)}
                      className="rounded-full bg-white/10 p-1 hover:bg-white/20 cursor-pointer"
                      aria-label="Kurangi"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-5 text-center text-xs font-bold tabular-nums">{line.qty}</span>
                    <button
                      type="button"
                      onClick={() => updateQty(line.menuItem.id, 1)}
                      className="rounded-full bg-[#D9A66C] p-1 text-[#1A100A] cursor-pointer"
                      aria-label="Tambah"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Discount */}
          {cart.length > 0 && (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className="relative">
                <Tag className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-50" />
                <input
                  type="text"
                  inputMode="numeric"
                  value={discountText}
                  onChange={(e) => setDiscountText(e.target.value.replace(/\D/g, ''))}
                  placeholder="Diskon (Rp)"
                  className={`w-full rounded-xl pl-8 pr-3 py-2 text-xs tabular-nums outline-none ${
                    isNight
                      ? 'bg-black/30 border border-white/10 text-[#F5EFE6]'
                      : 'bg-white/80 border border-[#1A100A]/12 text-[#1A100A]'
                  }`}
                />
              </div>
              <input
                type="text"
                value={discountReason}
                onChange={(e) => setDiscountReason(e.target.value)}
                placeholder="Alasan diskon"
                className={`w-full rounded-xl px-3 py-2 text-xs outline-none ${
                  isNight
                    ? 'bg-black/30 border border-white/10 text-[#F5EFE6]'
                    : 'bg-white/80 border border-[#1A100A]/12 text-[#1A100A]'
                }`}
              />
            </div>
          )}

          {/* Totals */}
          <div className="mt-4 space-y-1.5 border-t border-white/10 pt-3 text-xs">
            <div className="flex justify-between opacity-75">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatRp(totals.subtotal)}</span>
            </div>
            {totals.discount > 0 && (
              <div className="flex justify-between text-amber-400">
                <span>Diskon</span>
                <span className="tabular-nums">-{formatRp(totals.discount)}</span>
              </div>
            )}
            <div className="flex justify-between opacity-75">
              <span>Service (5%)</span>
              <span className="tabular-nums">{formatRp(totals.service)}</span>
            </div>
            <div className="flex justify-between opacity-75">
              <span>PBJT (10%)</span>
              <span className="tabular-nums">{formatRp(totals.tax)}</span>
            </div>
            <div className="flex justify-between pt-2 text-base font-bold">
              <span>Total Tagihan</span>
              <span className="tabular-nums text-[#D9A66C]">{formatRp(totals.total)}</span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={cart.length === 0 || saving}
            onClick={() => handleAction(false)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full py-3 px-4 text-xs font-semibold transition disabled:opacity-40 cursor-pointer ${
              isNight
                ? 'bg-white/10 hover:bg-white/15 text-[#F5EFE6]'
                : 'bg-[#1A100A]/10 hover:bg-[#1A100A]/15 text-[#1A100A]'
            }`}
          >
            <Save className="h-3.5 w-3.5" />
            <span>Simpan Terbuka</span>
          </button>

          <button
            type="button"
            disabled={cart.length === 0 || saving}
            onClick={() => handleAction(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#D9A66C] py-3 px-4 text-xs font-bold text-[#1A100A] shadow-md transition hover:brightness-105 disabled:opacity-40 cursor-pointer"
          >
            <CreditCard className="h-3.5 w-3.5" />
            <span>Bayar Sekarang</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
