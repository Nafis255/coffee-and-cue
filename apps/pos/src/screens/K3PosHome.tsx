import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Minus,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { calculateOrderTotals, can, formatOrderCode, type OrderType } from '@coffee-and-cue/shared';
import type { LocalMenuItem, LocalOrder, LocalOutletSettings, LocalUser } from '../lib/db.js';
import { posAsset } from '../lib/assets.js';
import { formatRp } from '../lib/sync.js';
import { ManagerPinModal } from '../components/ManagerPinModal.js';

export interface CartLine {
  menuItem: LocalMenuItem;
  qty: number;
}

export interface K3DraftState {
  orderType: OrderType;
  dineInTable: string;
  cart: CartLine[];
  discountText: string;
  discountReason: string;
  discountMode: 'rp' | 'pct';
}

interface K3PosHomeProps {
  menus: LocalMenuItem[];
  users: LocalUser[];
  activeUser: LocalUser;
  outletSettings: LocalOutletSettings;
  theme: 'night' | 'day';
  editingOrder: LocalOrder | null;
  draft?: K3DraftState;
  onDraftChange?: (next: K3DraftState) => void;
  onCancelEdit: () => void;
  onSaveOpenOrder: (data: {
    orderType: OrderType;
    dineInTable: string;
    lines: CartLine[];
    discount: number;
    discountReason: string;
    proceedToPay: boolean;
    approver?: LocalUser;
  }) => Promise<void>;
}

const QUICK_DINE_IN_TABLES = ['M-01', 'M-02', 'M-03', 'M-04', 'M-05', 'M-06'];

const TAX_LABELS: Record<string, string> = {
  fnb: 'PBJT Makanan & Minuman',
  hiburan: 'PBJT Jasa Hiburan',
  hiburan_khusus: 'PBJT Hiburan Khusus',
};

function resolveFallbackMenuImage(category: string): string {
  const c = category.toLowerCase();
  if (
    c.includes('makan') ||
    c.includes('cemil') ||
    c.includes('snack') ||
    c.includes('food') ||
    c.includes('platter') ||
    c.includes('toast') ||
    c.includes('dessert') ||
    c.includes('pastry')
  ) {
    return '/images/v2/fallback-food.svg';
  }
  return '/images/v2/fallback-drink.svg';
}

export function K3PosHome({
  menus,
  users,
  activeUser,
  outletSettings,
  theme,
  editingOrder,
  draft,
  onDraftChange,
  onCancelEdit,
  onSaveOpenOrder,
}: K3PosHomeProps) {
  const isDark = theme === 'night';
  const activeMenus = useMemo(() => menus.filter((m) => m.active), [menus]);
  const categories = useMemo(
    () => ['Semua', ...Array.from(new Set(activeMenus.map((m) => m.category)))],
    [activeMenus]
  );

  const [selectedCategory, setSelectedCategory] = useState<string>('Semua');
  const [search, setSearch] = useState('');
  const [orderType, setOrderType] = useState<OrderType>(
    editingOrder?.type ?? draft?.orderType ?? 'dine_in'
  );
  const [dineInTable, setDineInTable] = useState(
    editingOrder?.dineInTable ?? draft?.dineInTable ?? ''
  );
  const [cart, setCart] = useState<CartLine[]>(() => {
    if (!editingOrder) return draft?.cart ?? [];
    const byMenu = new Map<string, CartLine>();
    for (const it of editingOrder.items) {
      if (it.status !== 'active') continue;
      const existing = byMenu.get(it.menuItemId);
      if (existing) {
        existing.qty += it.qty;
      } else {
        const found = menus.find((m) => m.id === it.menuItemId);
        byMenu.set(it.menuItemId, {
          menuItem: found ?? {
            id: it.menuItemId,
            category: 'Menu',
            name: it.name,
            price: it.unitPrice,
            taxCategory: it.taxCategory,
            active: true,
          },
          qty: it.qty,
        });
      }
    }
    return Array.from(byMenu.values());
  });
  const [discountText, setDiscountText] = useState(
    editingOrder ? String(editingOrder.discount) : (draft?.discountText ?? '0')
  );
  const [discountReason, setDiscountReason] = useState(
    editingOrder?.discountReason ?? draft?.discountReason ?? ''
  );
  const [discountMode, setDiscountMode] = useState<'rp' | 'pct'>(
    editingOrder ? 'rp' : (draft?.discountMode ?? 'rp')
  );
  const [showDiscountForm, setShowDiscountForm] = useState<boolean>(() => {
    const initialDisc = editingOrder
      ? editingOrder.discount
      : Number.parseInt((draft?.discountText ?? '0').replace(/\D/g, '') || '0', 10);
    return initialDisc > 0;
  });
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [pendingProceedToPay, setPendingProceedToPay] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmClearCart, setConfirmClearCart] = useState(false);
  const [undoCartSnapshot, setUndoCartSnapshot] = useState<CartLine[] | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!editingOrder && onDraftChange) {
      onDraftChange({
        orderType,
        dineInTable,
        cart,
        discountText,
        discountReason,
        discountMode,
      });
    }
  }, [editingOrder, onDraftChange, orderType, dineInTable, cart, discountText, discountReason, discountMode]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === '/' && !inField) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const filteredMenus = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeMenus.filter((m) => {
      if (selectedCategory !== 'Semua' && m.category !== selectedCategory) return false;
      if (q) return m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
      return true;
    });
  }, [activeMenus, search, selectedCategory]);

  const rawDiscountInput = Math.max(0, Number.parseInt(discountText.replace(/\D/g, '') || '0', 10));
  const attachedSessions = editingOrder?.sessions ?? [];
  const hasBillableSession = attachedSessions.length > 0;
  const hasUnpayableRunningSession = attachedSessions.some(
    (s) => s.endedAt === null && !(s.plannedMinutes && s.plannedMinutes > 0)
  );

  const savedQtyByMenuId = useMemo(() => {
    const map = new Map<string, number>();
    if (!editingOrder) return map;
    for (const it of editingOrder.items) {
      if (it.status === 'active') {
        map.set(it.menuItemId, (map.get(it.menuItemId) ?? 0) + it.qty);
      }
    }
    return map;
  }, [editingOrder]);

  const totals = useMemo(() => {
    // MED-05: Preserve historical unitPrice for already-saved order items; apply current catalog price only to newly added delta qty
    const fnbLines: Array<{
      id: string;
      qty: number;
      unitPrice: number;
      taxCategory: LocalMenuItem['taxCategory'];
      status: 'active';
    }> = [];
    if (editingOrder) {
      const prevActive = editingOrder.items.filter((it) => it.status === 'active');
      for (const it of prevActive) {
        fnbLines.push({
          id: it.id,
          qty: it.qty,
          unitPrice: it.unitPrice,
          taxCategory: it.taxCategory,
          status: 'active',
        });
      }
      for (const c of cart) {
        const savedQty = savedQtyByMenuId.get(c.menuItem.id) ?? 0;
        const delta = c.qty - savedQty;
        if (delta > 0) {
          fnbLines.push({
            id: `${c.menuItem.id}-delta`,
            qty: delta,
            unitPrice: c.menuItem.price,
            taxCategory: c.menuItem.taxCategory,
            status: 'active',
          });
        }
      }
    } else {
      for (const c of cart) {
        fnbLines.push({
          id: c.menuItem.id,
          qty: c.qty,
          unitPrice: c.menuItem.price,
          taxCategory: c.menuItem.taxCategory,
          status: 'active',
        });
      }
    }
    const sessionLines = attachedSessions
      .filter((s) => s.amount > 0)
      .map((s) => ({
        id: s.id,
        qty: 1,
        unitPrice: s.amount,
        taxCategory: s.taxCategory,
        status: 'active' as const,
      }));
    const lines = [...sessionLines, ...fnbLines];
    const rawSub = lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
    const computedDiscount =
      discountMode === 'pct'
        ? Math.round((rawSub * Math.min(100, rawDiscountInput)) / 100)
        : rawDiscountInput;
    const safeDiscount = Math.min(computedDiscount, rawSub);
    return calculateOrderTotals(lines, safeDiscount, {
      serviceChargeBps: outletSettings.serviceBps,
      taxRatesBps: {
        fnb: outletSettings.taxBpsFnb,
        hiburan: outletSettings.taxBpsHiburan,
        hiburan_khusus: outletSettings.taxBpsHiburanKhusus,
      },
    });
  }, [cart, editingOrder, savedQtyByMenuId, rawDiscountInput, discountMode, attachedSessions, outletSettings]);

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
    const minSavedQty = savedQtyByMenuId.get(menuItemId) ?? 0;
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.menuItem.id !== menuItemId) return c;
          const nextQty = c.qty + delta;
          if (editingOrder && nextQty < minSavedQty) {
            setDiscountError(
              'Item yang sudah tersimpan tidak bisa dikurangi di sini. Gunakan tombol Batal Item di menu Terbuka.'
            );
            return c;
          }
          return { ...c, qty: nextQty };
        })
        .filter((c) => c.qty > 0)
    );
  };

  const submitOrder = async (proceedToPay: boolean, approver?: LocalUser) => {
    setSaving(true);
    setDiscountError(null);
    try {
      await onSaveOpenOrder({
        orderType: hasBillableSession ? 'table_play' : orderType,
        dineInTable: orderType === 'dine_in' ? dineInTable : editingOrder?.dineInTable ?? '',
        lines: cart,
        discount: totals.discount,
        discountReason: discountReason.trim(),
        proceedToPay,
        approver,
      });
      setCart([]);
      setDineInTable('');
      setDiscountText('0');
      setDiscountReason('');
      setShowDiscountForm(false);
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (proceedToPay: boolean) => {
    if (cart.length === 0 && !hasBillableSession) return;
    if (proceedToPay && hasUnpayableRunningSession) {
      setDiscountError('Akhiri sesi meja biliar Main Bebas terlebih dahulu sebelum menyelesaikan pembayaran.');
      return;
    }
    if (totals.discount > 0 && !discountReason.trim()) {
      setDiscountError('Alasan diskon wajib diisi.');
      return;
    }
    const overLimit =
      totals.subtotal > 0 &&
      totals.discount > Math.floor((totals.subtotal * outletSettings.cashierMaxDiscountBps) / 10_000);
    if (overLimit && !can(activeUser.role, 'pos:discount_over_limit')) {
      setDiscountError(null);
      setPendingProceedToPay(proceedToPay);
      return;
    }
    await submitOrder(proceedToPay);
  };

  const panelCls = isDark ? 'pos-card-night text-ink-primary' : 'pos-card-day text-ink-parchment';
  const menuCardCls = isDark
    ? 'bg-surface-card border border-border-subtle hover:border-caramel-400/50 text-ink-primary'
    : 'pos-card-day hover:border-caramel-600/45 text-ink-parchment';
  const subBarCls = isDark
    ? 'glass-dark-subtle border-border-subtle'
    : 'pos-day-sub border-roast-600/12';
  const inputCls = isDark
    ? 'bg-surface-elevated border-border-subtle text-ink-primary placeholder:text-ink-muted/70 focus:border-caramel-400'
    : 'bg-white/85 border-roast-600/15 text-ink-parchment placeholder:text-ink-parchment-muted/70 focus:border-caramel-600';
  const subtleTextCls = isDark ? 'text-ink-muted' : 'text-[#5C4536]';
  const accentTextCls = isDark ? 'text-caramel-400' : 'text-[#7C4A1D]';
  const dividerCls = isDark ? 'border-border-subtle' : 'border-roast-600/15';
  const dangerTextCls = isDark ? 'text-rose-400' : 'text-rose-700';
  const positiveTextCls = isDark ? 'text-felt-400' : 'text-emerald-800';
  const servicePctLabel = Number((outletSettings.serviceBps / 100).toFixed(2));
  const maxDiscountPctLabel = Number((outletSettings.cashierMaxDiscountBps / 100).toFixed(2));

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
      <section className="md:col-span-7 xl:col-span-8 min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-2.5">
          {editingOrder ? (
            <div
              className={`inline-flex items-center gap-2 px-3.5 min-h-[44px] rounded-full border text-xs font-semibold ${subBarCls}`}
            >
              <span>
                {editingOrder.type === 'table_play'
                  ? `Main Meja Biliar${editingOrder.dineInTable ? ` · ${editingOrder.dineInTable}` : ''}`
                  : editingOrder.type === 'dine_in'
                    ? `Makan di Tempat${editingOrder.dineInTable ? ` · Meja ${editingOrder.dineInTable}` : ''}`
                    : 'Bawa Pulang'}
              </span>
              <span className={`text-[11px] font-normal ${subtleTextCls}`}>(Pesanan tersimpan)</span>
            </div>
          ) : (
            <>
              <div className={`inline-flex items-center gap-1 p-1 rounded-full border ${subBarCls}`}>
                {(['dine_in', 'takeaway'] as const).map((t) => {
                  const active = orderType === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setOrderType(t)}
                      className={`min-h-[44px] px-4 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                        active ? 'bg-[#D9A66C] text-[#1A100A]' : `${subtleTextCls} hover:opacity-100`
                      }`}
                    >
                      {t === 'dine_in' ? 'Makan di Tempat' : 'Bawa Pulang'}
                    </button>
                  );
                })}
              </div>

              {orderType === 'dine_in' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={dineInTable}
                    onChange={(e) => setDineInTable(e.target.value)}
                    placeholder="No. Meja (opsional)"
                    aria-label="Nomor meja makan"
                    className={`min-h-[44px] w-40 px-3.5 rounded-2xl border text-xs font-semibold outline-none ${inputCls}`}
                  />
                  <div className="hidden xl:flex items-center gap-1">
                    {QUICK_DINE_IN_TABLES.map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setDineInTable(dineInTable === code ? '' : code)}
                        className={`min-h-[44px] px-2.5 rounded-xl border text-[11px] font-bold transition-colors cursor-pointer ${
                          dineInTable === code
                            ? 'bg-[#D9A66C] text-[#1A100A] border-[#D9A66C]'
                            : `${subBarCls} ${subtleTextCls}`
                        }`}
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="relative">
          <Search
            className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${subtleTextCls}`}
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari menu kopi, makanan, atau cemilan... (tekan /)"
            aria-label="Cari menu"
            className={`w-full min-h-[44px] pl-10 pr-12 rounded-full border text-sm font-medium outline-none ${inputCls}`}
          />
          {search.trim().length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                searchInputRef.current?.focus();
              }}
              aria-label="Hapus pencarian"
              className="w-11 h-11 absolute right-0 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-xl hover:bg-black/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div role="group" aria-label="Filter kategori menu" className="flex items-center gap-2 overflow-x-auto pb-1">
          {categories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[44px] px-4 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 border ${
                  active
                    ? 'bg-[#D9A66C] text-[#1A100A] border-[#D9A66C]'
                    : `${subBarCls} ${subtleTextCls} hover:border-caramel-400/50`
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {filteredMenus.length === 0 ? (
          <div className={`rounded-2xl p-8 text-center space-y-3 ${menuCardCls}`}>
            <p className="text-sm font-semibold">
              Menu &ldquo;{search}&rdquo; tidak ditemukan pada kategori {selectedCategory}.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSelectedCategory('Semua');
                searchInputRef.current?.focus();
              }}
              className="min-h-[44px] px-6 rounded-full bg-[#D9A66C] text-[#1A100A] text-xs font-semibold hover:bg-[#E8C79F] transition-colors cursor-pointer"
            >
              Reset Pencarian
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredMenus.map((item, idx) => {
              const inCart = cart.find((c) => c.menuItem.id === item.id);
              const inCartQty = inCart?.qty ?? 0;
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => addItem(item)}
                  className={`group relative text-left rounded-xl overflow-hidden flex flex-col justify-between transition-colors cursor-pointer ${menuCardCls} ${
                    inCartQty > 0 ? 'ring-2 ring-caramel-400' : ''
                  }`}
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-surface-elevated">
                    <img
                      src={posAsset(item.image || resolveFallbackMenuImage(item.category))}
                      alt={item.name}
                      width={320}
                      height={240}
                      loading={idx >= 4 ? 'lazy' : undefined}
                      decoding="async"
                      onError={(e) => {
                        const fallback = posAsset(resolveFallbackMenuImage(item.category));
                        if (e.currentTarget.src !== fallback) {
                          e.currentTarget.src = fallback;
                        }
                      }}
                      className="w-full h-full object-cover object-[center_26%] group-hover:scale-[1.03] transition-transform duration-300"
                    />
                    {item.stockStatus === 'out' && (
                      <span
                        title="Stok bahan tercatat habis di sistem (masih bisa dipesan bila fisik tersedia)"
                        className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-rose-700/95 text-white text-[10px] font-bold shadow-md"
                      >
                        Stok Habis
                      </span>
                    )}
                    {item.stockStatus === 'low' && (
                      <span
                        title="Stok bahan menipis di bawah batas minimum"
                        className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-amber-600/95 text-white text-[10px] font-bold shadow-md"
                      >
                        Stok Menipis
                      </span>
                    )}
                    {inCartQty > 0 && (
                      <span className="absolute top-2 right-2 min-w-8 h-8 px-2 rounded-full bg-[#D9A66C] text-[#1A100A] text-xs font-bold flex items-center justify-center tabular-nums shadow-md">
                        {inCartQty}×
                      </span>
                    )}
                  </div>

                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                    <div>
                      <span className={`text-[11px] font-medium ${accentTextCls}`}>{item.category}</span>
                      <div className="font-display font-semibold text-lg sm:text-xl leading-snug line-clamp-2 mt-0.5">
                        {item.name}
                      </div>
                    </div>
                    <div className={`flex items-center justify-between pt-2 border-t ${dividerCls}`}>
                      <span className={`text-sm font-semibold tabular-nums ${accentTextCls}`}>
                        {formatRp(item.price)}
                      </span>
                      <span
                        aria-hidden="true"
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                          isDark
                            ? 'bg-caramel-400/15 text-caramel-400 group-hover:bg-caramel-400 group-hover:text-ink-on-accent'
                            : 'bg-ink-parchment text-caramel-400 group-hover:bg-caramel-600 group-hover:text-parchment-50'
                        }`}
                      >
                        <Plus className="w-4 h-4" />
                      </span>
                    </div>
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </section>

      <aside
        aria-label="Keranjang pesanan aktif"
        className={`md:col-span-5 xl:col-span-4 min-w-0 rounded-3xl p-4 sm:p-5 flex flex-col md:sticky md:top-20 scroll-mt-20 ${panelCls}`}
      >
        <div className={`flex items-start justify-between gap-2 pb-3.5 border-b ${dividerCls}`}>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display font-semibold text-2xl tracking-tight leading-none">
                {editingOrder ? `Ubah #${formatOrderCode(editingOrder.id)}` : 'Pesanan Baru'}
              </h2>
              {editingOrder && (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    isDark
                      ? 'bg-felt-600/35 text-felt-400 border border-felt-400/35'
                      : 'bg-emerald-700/15 text-emerald-800 border border-emerald-700/25'
                  }`}
                >
                  Tersimpan
                </span>
              )}
            </div>
            <div className={`text-xs mt-1 ${subtleTextCls}`}>
              {orderType === 'table_play'
                ? `Main Meja Biliar · ${dineInTable || 'Meja Aktif'}`
                : orderType === 'dine_in'
                  ? `Makan di Tempat · ${dineInTable || 'Tanpa nomor meja'}`
                  : 'Bawa Pulang · Bungkus'}
            </div>
          </div>

          {editingOrder ? (
            <button
              type="button"
              onClick={onCancelEdit}
              className={`min-h-[44px] px-3 rounded-xl text-xs font-bold hover:underline cursor-pointer ${
                isDark ? 'text-amber-300' : 'text-amber-800'
              }`}
            >
              Batal
            </button>
          ) : (
            cart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (!confirmClearCart) {
                    setConfirmClearCart(true);
                    window.setTimeout(() => setConfirmClearCart(false), 4000);
                    return;
                  }
                  setConfirmClearCart(false);
                  const snapshot = [...cart];
                  setCart([]);
                  setUndoCartSnapshot(snapshot);
                  if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
                  undoTimerRef.current = window.setTimeout(() => setUndoCartSnapshot(null), 5000);
                }}
                className={`min-h-[44px] px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                  confirmClearCart
                    ? 'bg-rose-600 text-white'
                    : `${dangerTextCls} ${isDark ? 'hover:bg-rose-500/15' : 'hover:bg-rose-100'}`
                }`}
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>{confirmClearCart ? 'Yakin Kosongkan?' : 'Kosongkan'}</span>
              </button>
            )
          )}
        </div>

        <div className="py-3 space-y-2.5 max-h-[40vh] overflow-y-auto overflow-x-hidden pr-1">
          {undoCartSnapshot && (
            <div className="rounded-2xl bg-[#3a2619] text-[#fbf1e6] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span>Keranjang dikosongkan ({undoCartSnapshot.length} item).</span>
              <button
                type="button"
                onClick={() => {
                  setCart(undoCartSnapshot);
                  setUndoCartSnapshot(null);
                  if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-[#D9A66C] text-[#1A100A] px-3 py-1 font-bold cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Urungkan</span>
              </button>
            </div>
          )}
          {cart.length === 0 ? (
            <div className={`py-10 text-center text-sm ${subtleTextCls}`}>
              <Sparkles className={`w-6 h-6 mx-auto mb-2 ${accentTextCls}`} aria-hidden="true" />
              Keranjang masih kosong. Ketuk menu untuk menambahkan pesanan.
            </div>
          ) : (
            cart.map((line) => (
              <div
                key={line.menuItem.id}
                className={`rounded-2xl p-3 flex items-center justify-between gap-2.5 border ${subBarCls}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold line-clamp-2 leading-snug">{line.menuItem.name}</div>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs mt-0.5">
                    <span className={`font-semibold tabular-nums ${accentTextCls}`}>
                      {formatRp(line.menuItem.price)} × {line.qty}
                      {line.qty > 1 && (
                        <span className={`ml-1.5 ${isDark ? 'text-ink-primary' : 'text-ink-parchment'}`}>
                          = {formatRp(line.menuItem.price * line.qty)}
                        </span>
                      )}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateQty(line.menuItem.id, -1)}
                    aria-label={`Kurangi ${line.menuItem.name}`}
                    className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      isDark
                        ? 'bg-white/10 hover:bg-white/20 text-ink-primary'
                        : 'bg-ink-parchment/10 hover:bg-ink-parchment/20 text-ink-parchment'
                    }`}
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-6 text-center text-xs font-bold tabular-nums">{line.qty}</span>
                  <button
                    type="button"
                    onClick={() => updateQty(line.menuItem.id, 1)}
                    aria-label={`Tambah ${line.menuItem.name}`}
                    className="w-11 h-11 rounded-full bg-[#D9A66C] text-[#1A100A] hover:bg-[#E8C79F] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {(cart.length > 0 || hasBillableSession) && (
          <div className={`py-2.5 border-t ${dividerCls} space-y-2`}>
            {!showDiscountForm ? (
              <button
                type="button"
                onClick={() => setShowDiscountForm(true)}
                className={`w-full min-h-[44px] px-3.5 rounded-2xl border border-dashed text-xs font-bold inline-flex items-center justify-between transition-colors cursor-pointer ${
                  isDark
                    ? 'border-white/20 text-caramel-300 hover:bg-white/5'
                    : 'border-[#2A1D15]/25 text-[#7C4A1D] hover:bg-[#2A1D15]/5'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tambah Diskon (Opsional)</span>
                </span>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className={subtleTextCls}>
                    Diskon Pesanan (Batas kasir {maxDiscountPctLabel}%)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDiscountText('0');
                      setDiscountReason('');
                      setDiscountError(null);
                      setShowDiscountForm(false);
                    }}
                    className={`min-h-[32px] px-2 rounded-lg text-[11px] font-bold cursor-pointer ${dangerTextCls}`}
                  >
                    Hapus Diskon
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="flex items-center gap-1">
                    <div className="relative flex-1">
                      <Tag className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${subtleTextCls}`} />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={
                          discountMode === 'rp' && rawDiscountInput > 0
                            ? rawDiscountInput.toLocaleString('id-ID')
                            : discountText === '0'
                              ? ''
                              : discountText
                        }
                        onChange={(e) => setDiscountText(e.target.value.replace(/\D/g, '') || '0')}
                        placeholder={discountMode === 'pct' ? 'Persen (%)' : 'Nominal (Rp)'}
                        aria-label="Nominal diskon"
                        className={`w-full min-h-[44px] pl-7 pr-2 rounded-xl border text-xs font-semibold tabular-nums outline-none ${inputCls}`}
                      />
                    </div>
                    <div className={`inline-flex rounded-xl border overflow-hidden shrink-0 ${dividerCls}`}>
                      <button
                        type="button"
                        onClick={() => {
                          setDiscountMode('rp');
                          setDiscountText('0');
                        }}
                        className={`px-3 min-h-[44px] text-[11px] font-bold cursor-pointer ${
                          discountMode === 'rp' ? 'bg-[#D9A66C] text-[#1A100A]' : subtleTextCls
                        }`}
                      >
                        Rp
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDiscountMode('pct');
                          setDiscountText('0');
                        }}
                        className={`px-3 min-h-[44px] text-[11px] font-bold cursor-pointer ${
                          discountMode === 'pct' ? 'bg-[#D9A66C] text-[#1A100A]' : subtleTextCls
                        }`}
                      >
                        %
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={discountReason}
                    onChange={(e) => setDiscountReason(e.target.value)}
                    placeholder="Alasan diskon (wajib jika > 0)"
                    aria-label="Alasan diskon"
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-xs font-medium outline-none ${inputCls}`}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        <div className={`pt-3 border-t ${dividerCls} space-y-1.5 text-xs tabular-nums`}>
          <div className="flex justify-between">
            <span className={subtleTextCls}>Subtotal</span>
            <span className="font-semibold">{formatRp(totals.subtotal)}</span>
          </div>
          {totals.discount > 0 && (
            <div className={`flex justify-between font-semibold ${positiveTextCls}`}>
              <span>Diskon</span>
              <span>-{formatRp(totals.discount)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className={subtleTextCls}>Biaya Layanan ({servicePctLabel}%)</span>
            <span>{formatRp(totals.service)}</span>
          </div>
          {totals.taxBreakdown.map((tb) => (
            <div key={tb.category} className="flex justify-between">
              <span className={subtleTextCls}>
                {TAX_LABELS[tb.category] ?? tb.category} ({Number((tb.taxRateBps / 100).toFixed(2))}%)
              </span>
              <span>{formatRp(tb.tax)}</span>
            </div>
          ))}
          <div className={`flex justify-between items-center pt-3 mt-2 border-t ${dividerCls}`}>
            <span className="font-display font-semibold text-xl">Total Tagihan</span>
            <span className={`font-bold text-2xl tabular-nums ${accentTextCls}`}>{formatRp(totals.total)}</span>
          </div>
        </div>

        {discountError && (
          <div
            role="alert"
            className={`mt-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
              isDark
                ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                : 'bg-rose-100 border-rose-300 text-rose-800'
            }`}
          >
            {discountError}
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={(cart.length === 0 && !hasBillableSession) || saving}
            onClick={() => void handleAction(false)}
            className={`min-h-[48px] px-4 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 border transition-colors disabled:opacity-40 cursor-pointer ${
              hasUnpayableRunningSession
                ? 'bg-[#D9A66C] hover:bg-[#E8C79F] text-[#1A100A] border-transparent shadow-md'
                : subBarCls
            }`}
          >
            <Save className="w-4 h-4" />
            <span>Simpan Terbuka</span>
          </button>

          <button
            type="button"
            disabled={(cart.length === 0 && !hasBillableSession) || saving || hasUnpayableRunningSession}
            title={
              hasUnpayableRunningSession
                ? 'Akhiri sesi meja Main Bebas di halaman Meja Biliar terlebih dahulu'
                : undefined
            }
            onClick={() => void handleAction(true)}
            className="min-h-[48px] px-4 rounded-full bg-[#D9A66C] hover:bg-[#E8C79F] text-[#1A100A] text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-md transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <span>{hasUnpayableRunningSession ? 'Akhiri Meja Dulu' : 'Bayar Sekarang'}</span>
            {!hasUnpayableRunningSession && <ArrowRight className="w-4 h-4" />}
          </button>
        </div>

        <ManagerPinModal
          open={pendingProceedToPay !== null}
          title={`Persetujuan Diskon > ${maxDiscountPctLabel}%`}
          description={`Diskon ${formatRp(totals.discount)} melampaui batas ${maxDiscountPctLabel}% kasir. Masukkan PIN Manajer atau Pemilik.`}
          requiredPermission="pos:discount_over_limit"
          users={users}
          theme={theme}
          onCancel={() => setPendingProceedToPay(null)}
          onApprove={(approver) => {
            const nextPay = pendingProceedToPay ?? false;
            setPendingProceedToPay(null);
            void submitOrder(nextPay, approver);
          }}
        />
      </aside>
    </div>
  );
}
