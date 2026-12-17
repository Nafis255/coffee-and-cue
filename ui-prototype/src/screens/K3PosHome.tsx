import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Sparkles,
  Tag,
  Lock,
  Save,
  ArrowRight,
  AlertTriangle,
  X,
  CheckCircle2,
  RotateCcw,
} from 'lucide-react';
import {
  DEMO_MENU_ITEMS,
  OUTLET_SETTINGS,
  type MenuCategory,
  type MenuItem,
  type PlayTable,
} from '../data/demoData';
import { calculateOrderTotals, formatRp, type OrderLineInput } from '../lib/engine';
import { MotionModal } from '../components/MotionPrimitives';

export interface ActivePosOrder {
  orderNumber: string;
  orderType: 'dine_in' | 'takeaway' | 'table_play';
  dineInTable: string;
  linkedTableId?: string;
  isSaved: boolean;
  lines: OrderLineInput[];
  discount: number;
  discountPercent?: number;
  discountReason: string;
  discountApprovedBy?: string;
}

interface K3PosHomeProps {
  isDark: boolean;
  order: ActivePosOrder;
  tables: PlayTable[];
  onUpdateOrder: (next: ActivePosOrder) => void;
  onProceedToPayment: () => void;
}

const CATEGORIES: ('Semua' | MenuCategory)[] = [
  'Semua',
  'Kopi Signature',
  'Non-Kopi',
  'Makanan',
  'Cemilan',
];

const VOID_REASONS = [
  'Pelanggan ganti menu',
  'Salah input kasir',
  'Bahan habis di bar/dapur',
  'Permintaan batal dari tamu',
];

const PIN_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '←'];

function computeReactiveDiscount(
  lines: OrderLineInput[],
  discountPercent?: number,
  fallbackDiscount = 0
): number {
  const activeSubtotal = lines
    .filter((l) => l.status === 'active')
    .reduce((sum, l) => sum + l.qty * l.unitPrice, 0);
  if (discountPercent && discountPercent > 0) {
    return Math.round((activeSubtotal * discountPercent) / 100);
  }
  return Math.min(fallbackDiscount, activeSubtotal);
}

export const K3PosHome: React.FC<K3PosHomeProps> = ({
  isDark,
  order,
  tables,
  onUpdateOrder,
  onProceedToPayment,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<'Semua' | MenuCategory>('Semua');
  const [search, setSearch] = useState('');
  const [voidModalLine, setVoidModalLine] = useState<OrderLineInput | null>(null);
  const [voidAllQty, setVoidAllQty] = useState(false);
  const [voidReason, setVoidReason] = useState(VOID_REASONS[0]);
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [discountPercentInput, setDiscountPercentInput] = useState('10');
  const [discountReasonInput, setDiscountReasonInput] = useState('Promo member lounge');
  const [managerPinInput, setManagerPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [toast, setToast] = useState<{ msg: string; undoOrder?: ActivePosOrder } | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const runningTables = useMemo(
    () => tables.filter((t) => t.status !== 'available'),
    [tables]
  );

  const filteredMenu = useMemo(() => {
    return DEMO_MENU_ITEMS.filter((m) => {
      if (!m.active) return false;
      if (selectedCategory !== 'Semua' && m.category !== selectedCategory) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
      }
      return true;
    });
  }, [selectedCategory, search]);

  const effectiveDiscount = useMemo(
    () => computeReactiveDiscount(order.lines, order.discountPercent, order.discount),
    [order.lines, order.discountPercent, order.discount]
  );

  const totals = useMemo(
    () => calculateOrderTotals(order.lines, effectiveDiscount, OUTLET_SETTINGS),
    [order.lines, effectiveDiscount]
  );

  const activeLineCount = useMemo(
    () => order.lines.filter((l) => l.status === 'active').length,
    [order.lines]
  );

  const showToast = (msg: string, undoOrder?: ActivePosOrder) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ msg, undoOrder });
    toastTimerRef.current = window.setTimeout(
      () => {
        setToast(null);
        toastTimerRef.current = null;
      },
      undoOrder ? 5000 : 2800
    );
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // POS PC keyboard shortcuts: "/" focuses search, Ctrl+Enter proceeds to payment
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (voidModalLine || showDiscountModal) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === '/' && !inField) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && activeLineCount > 0) {
        e.preventDefault();
        onProceedToPayment();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [voidModalLine, showDiscountModal, activeLineCount, onProceedToPayment]);

  const updateOrderWithLines = (nextLines: OrderLineInput[], extra?: Partial<ActivePosOrder>) => {
    const nextPct = extra && 'discountPercent' in extra ? extra.discountPercent : order.discountPercent;
    const nextDiscount = computeReactiveDiscount(nextLines, nextPct, extra?.discount ?? order.discount);
    onUpdateOrder({
      ...order,
      ...extra,
      lines: nextLines,
      discount: nextDiscount,
    });
  };

  const handleAddItem = (item: MenuItem) => {
    const existingIdx = order.lines.findIndex(
      (l) => l.id === `line-${item.id}` && l.status === 'active'
    );
    if (existingIdx >= 0) {
      const updated = order.lines.map((l, i) =>
        i === existingIdx ? { ...l, qty: l.qty + 1 } : l
      );
      updateOrderWithLines(updated);
    } else {
      updateOrderWithLines([
        ...order.lines,
        {
          id: `line-${item.id}`,
          name: item.name,
          qty: 1,
          unitPrice: item.price,
          taxCategory: item.taxCategory,
          status: 'active',
        },
      ]);
    }
  };

  const handleDecreaseQty = (line: OrderLineInput) => {
    if (line.isTableSession) return;
    if (order.isSaved) {
      setVoidModalLine(line);
      setVoidAllQty(line.qty <= 1);
      setVoidReason(VOID_REASONS[0]);
      return;
    }
    if (line.qty <= 1) {
      updateOrderWithLines(order.lines.filter((l) => l.id !== line.id));
    } else {
      updateOrderWithLines(
        order.lines.map((l) => (l.id === line.id ? { ...l, qty: l.qty - 1 } : l))
      );
    }
  };

  const handleIncreaseQty = (line: OrderLineInput) => {
    if (line.isTableSession) return;
    updateOrderWithLines(
      order.lines.map((l) => (l.id === line.id ? { ...l, qty: l.qty + 1 } : l))
    );
  };

  const confirmVoidItem = () => {
    if (!voidModalLine || !voidReason.trim()) return;

    const voidWholeLine = voidAllQty || voidModalLine.qty <= 1;
    let nextLines: OrderLineInput[];

    if (voidWholeLine) {
      nextLines = order.lines.map((l) =>
        l.id === voidModalLine.id ? { ...l, status: 'void', voidReason } : l
      );
    } else {
      // Partial-qty void: decrement active line by 1 and append a 1-unit voided audit record
      nextLines = order.lines.flatMap((l) =>
        l.id === voidModalLine.id
          ? [
              { ...l, qty: l.qty - 1 },
              {
                ...l,
                id: `${l.id}-void-${Date.now()}`,
                qty: 1,
                status: 'void' as const,
                voidReason,
              },
            ]
          : [l]
      );
    }

    updateOrderWithLines(nextLines);
    const label = voidWholeLine
      ? `${voidModalLine.qty}× "${voidModalLine.name}" dibatalkan & tercatat di log.`
      : `1 porsi "${voidModalLine.name}" dibatalkan & tercatat di log.`;
    setVoidModalLine(null);
    showToast(label);
  };

  const handleSaveOpenOrder = () => {
    if (activeLineCount === 0) return;
    const wasSaved = order.isSaved;
    onUpdateOrder({ ...order, isSaved: true, discount: effectiveDiscount });
    showToast(
      wasSaved
        ? `Perubahan pesanan #${order.orderNumber} berhasil diperbarui.`
        : `Pesanan #${order.orderNumber} disimpan sebagai pesanan terbuka.`
    );
  };

  const handleClearDraft = () => {
    const snapshot: ActivePosOrder = { ...order, lines: [...order.lines] };
    onUpdateOrder({
      ...order,
      lines: [],
      discount: 0,
      discountPercent: undefined,
      discountReason: '',
      discountApprovedBy: undefined,
    });
    showToast('Draf keranjang dikosongkan.', snapshot);
  };

  const handleUndoClear = () => {
    if (!toast?.undoOrder) return;
    onUpdateOrder(toast.undoOrder);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast({ msg: 'Keranjang berhasil dipulihkan.' });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  };

  const parsedDiscountPct = Math.max(0, Math.min(100, Number(discountPercentInput) || 0));
  const discountNeedsManager = parsedDiscountPct > 10;
  const canSubmitDiscount =
    parsedDiscountPct > 0 &&
    discountReasonInput.trim().length > 0 &&
    (!discountNeedsManager || managerPinInput.length >= 4);

  const handleApplyDiscount = () => {
    if (discountNeedsManager && managerPinInput !== '2233' && managerPinInput !== '1122') {
      setPinError('PIN Manajer salah. Gunakan PIN demo Rina: 2233 atau Andi: 1122.');
      return;
    }
    if (!discountReasonInput.trim()) {
      setPinError('Alasan diskon wajib diisi.');
      return;
    }
    const discountNominal = Math.round((totals.subtotal * parsedDiscountPct) / 100);
    onUpdateOrder({
      ...order,
      discount: discountNominal,
      discountPercent: parsedDiscountPct,
      discountReason: `${parsedDiscountPct}% - ${discountReasonInput.trim()}`,
      discountApprovedBy: discountNeedsManager
        ? managerPinInput === '1122'
          ? 'Andi Pratama (Pemilik)'
          : 'Rina Kusuma (Manajer)'
        : undefined,
    });
    setShowDiscountModal(false);
    setPinError('');
    setManagerPinInput('');
    showToast(
      discountNeedsManager
        ? `Diskon ${parsedDiscountPct}% disetujui via PIN Manajer & tercatat di log.`
        : `Diskon ${parsedDiscountPct}% berhasil diterapkan.`
    );
  };

  const handlePinKeyPress = (key: string) => {
    setPinError('');
    if (key === 'C') {
      setManagerPinInput('');
    } else if (key === '←') {
      setManagerPinInput((prev) => prev.slice(0, -1));
    } else if (managerPinInput.length < 6) {
      setManagerPinInput((prev) => prev + key);
    }
  };

  const getQtyInCart = (menuId: string) => {
    const found = order.lines.find((l) => l.id === `line-${menuId}` && l.status === 'active');
    return found?.qty ?? 0;
  };

  // Theme-aware semantic classes (WCAG AA verified for both Night & Day modes)
  const stageCls = isDark
    ? 'bg-smoked-stage text-ink-primary'
    : 'bg-frosted-day-stage text-ink-parchment';
  const menuCardCls = isDark
    ? 'surface-card hover:border-caramel-400/50'
    : 'bg-parchment-50 border border-roast-600/15 shadow-sm hover:border-caramel-600/50';
  const panelCls = isDark ? 'glass-dark' : 'glass-light';
  const subBarCls = isDark
    ? 'bg-surface-elevated/90 border border-border-subtle'
    : 'bg-parchment-50/90 border border-roast-600/15';
  const dividerCls = isDark ? 'border-border-subtle' : 'border-roast-600/15';
  const subtleTextCls = isDark ? 'text-ink-primary/75' : 'text-roast-700';
  const accentTextCls = isDark ? 'text-caramel-400' : 'text-caramel-600';
  const successTextCls = isDark ? 'text-felt-400' : 'text-felt-700';
  const dangerTextCls = isDark ? 'text-rose-300' : 'text-rose-700';
  const modalCardCls = isDark
    ? 'surface-card text-ink-primary'
    : 'bg-parchment-50 border border-roast-600/20 text-ink-parchment shadow-2xl';
  const inputCls = isDark
    ? 'bg-surface-base border-border-subtle text-ink-primary placeholder:text-ink-primary/50 focus:border-caramel-400'
    : 'bg-white border-roast-600/25 text-ink-parchment placeholder:text-roast-600/60 focus:border-caramel-600';

  return (
    <div className={`min-h-[calc(100vh-4rem)] ${stageCls} transition-colors duration-200`}>
      <div className="max-w-[1440px] mx-auto grid grid-cols-1 md:grid-cols-12 gap-4 lg:gap-5 p-3 sm:p-5 items-start">
        {/* LEFT: Menu Catalog (<main> landmark + sr-only <h1>) */}
        <main className="md:col-span-7 xl:col-span-8 min-w-0 flex flex-col gap-3.5">
          <h1 className="sr-only">Kasir POS Coffee &amp; Cue - Katalog Menu dan Pesanan</h1>

          {/* Order Mode + Table Selector Row */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Jenis pesanan"
              className={`inline-flex p-1 rounded-2xl shrink-0 ${subBarCls}`}
            >
              {(
                [
                  { id: 'dine_in', label: 'Dine-In' },
                  { id: 'takeaway', label: 'Takeaway' },
                  { id: 'table_play', label: 'Meja Biliar' },
                ] as const
              ).map((m) => {
                const active = order.orderType === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateOrder({ ...order, orderType: m.id })}
                    className={`min-h-[44px] px-3.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-caramel-400 text-ink-on-accent'
                        : isDark
                          ? 'text-ink-primary/80 hover:text-ink-primary'
                          : 'text-roast-700 hover:text-ink-parchment'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            {order.orderType === 'dine_in' && (
              <input
                type="text"
                value={order.dineInTable}
                onChange={(e) => onUpdateOrder({ ...order, dineInTable: e.target.value })}
                placeholder="No. Meja (mis. M-04)"
                className={`min-h-[44px] w-44 px-3.5 rounded-2xl border text-xs font-semibold outline-none ${inputCls}`}
                aria-label="Nomor meja makan"
              />
            )}

            {order.orderType === 'table_play' &&
              (runningTables.length > 0 ? (
                <select
                  aria-label="Pilih meja biliar aktif"
                  value={order.linkedTableId ?? runningTables[0]?.id ?? ''}
                  onChange={(e) => onUpdateOrder({ ...order, linkedTableId: e.target.value })}
                  className={`min-h-[44px] px-3.5 rounded-2xl border text-xs font-semibold outline-none ${inputCls}`}
                >
                  {runningTables.map((tb) => (
                    <option
                      key={tb.id}
                      value={tb.id}
                      className={isDark ? 'bg-roast-900 text-ink-primary' : 'bg-white text-ink-parchment'}
                    >
                      Meja {tb.code} ({tb.type === 'vip' ? 'VIP' : 'Reguler'})
                    </option>
                  ))}
                </select>
              ) : (
                <div className={`min-h-[44px] px-3.5 rounded-2xl flex items-center text-xs font-medium ${subBarCls} ${subtleTextCls}`}>
                  Belum ada meja biliar berjalan. Buka sesi di tab Meja Biliar.
                </div>
              ))}
          </div>

          {/* Dedicated Full-Width Search Input (never squeezed on 10" tablets) */}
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
              className={`w-full min-h-[44px] pl-10 pr-12 rounded-2xl border text-sm font-medium outline-none ${inputCls}`}
            />
            {search.trim().length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Hapus kata kunci pencarian"
                className="w-11 h-11 absolute right-0 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-xl hover:bg-black/10 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Category Filter Pills (>= 44px touch height) */}
          <div
            role="group"
            aria-label="Filter kategori menu"
            className="flex items-center gap-2 overflow-x-auto pb-1"
          >
            {CATEGORIES.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedCategory(cat)}
                  className={`min-h-[44px] px-4 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                    active
                      ? isDark
                        ? 'bg-ink-primary text-ink-on-accent'
                        : 'bg-ink-parchment text-parchment-50'
                      : `${subBarCls} ${subtleTextCls} hover:border-caramel-400/50`
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          {/* Menu Grid (Zero backdrop-filter overhead, no consumer star ratings, >= 12px text) */}
          {filteredMenu.length === 0 ? (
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
                className="min-h-[44px] px-5 rounded-xl bg-caramel-400 text-ink-on-accent text-xs font-bold hover:bg-caramel-300 transition-colors cursor-pointer"
              >
                Reset Pencarian
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredMenu.map((item, idx) => {
                const inCartQty = getQtyInCart(item.id);
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => handleAddItem(item)}
                    className={`group relative text-left rounded-2xl overflow-hidden flex flex-col justify-between transition-colors cursor-pointer ${menuCardCls} ${
                      inCartQty > 0 ? 'ring-2 ring-caramel-400' : ''
                    }`}
                  >
                    <div className="relative h-28 w-full overflow-hidden bg-surface-elevated">
                      <img
                        src={item.image}
                        alt={item.name}
                        width={320}
                        height={180}
                        loading={idx >= 4 ? 'lazy' : undefined}
                        decoding="async"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      {inCartQty > 0 && (
                        <span className="absolute top-2 right-2 min-w-8 h-8 px-2 rounded-full bg-caramel-400 text-ink-on-accent text-xs font-extrabold flex items-center justify-center tabular-nums shadow-md">
                          {inCartQty}×
                        </span>
                      )}
                    </div>

                    <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                      <div>
                        <span className={`text-xs font-semibold ${accentTextCls}`}>
                          {item.category}
                        </span>
                        <div className="font-sans font-bold text-sm leading-snug line-clamp-2 mt-0.5">
                          {item.name}
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className={`font-mono text-sm font-bold tabular-nums ${accentTextCls}`}>
                          {formatRp(item.price)}
                        </span>
                        <span
                          aria-hidden="true"
                          className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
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
        </main>

        {/* RIGHT: Sticky Cart Panel (always side-by-side on 10" landscape tablets md+) */}
        <aside
          aria-label="Keranjang pesanan aktif"
          className={`md:col-span-5 xl:col-span-4 min-w-0 rounded-3xl p-4 sm:p-5 flex flex-col md:sticky md:top-20 scroll-mt-20 ${panelCls}`}
        >
          {/* Cart Header */}
          <div className={`flex items-start justify-between gap-2 pb-3.5 border-b ${dividerCls}`}>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display font-bold text-base">
                  Pesanan #{order.orderNumber}
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    order.isSaved
                      ? isDark
                        ? 'bg-felt-600/35 text-felt-400 border border-felt-400/35'
                        : 'bg-felt-600/15 text-felt-700 border border-felt-700/25'
                      : isDark
                        ? 'bg-caramel-400/15 text-caramel-300 border border-caramel-400/30'
                        : 'bg-caramel-400/25 text-ink-parchment border border-caramel-600/30'
                  }`}
                >
                  {order.isSaved ? 'Tersimpan' : 'Draf Lokal'}
                </span>
              </div>
              <div className={`text-xs mt-1 ${subtleTextCls}`}>
                {order.orderType === 'dine_in'
                  ? `Dine-In · ${order.dineInTable || 'Belum isi meja'}`
                  : order.orderType === 'takeaway'
                    ? 'Takeaway · Bungkus'
                    : 'Tagihan Meja Biliar'}
              </div>
            </div>

            {!order.isSaved && order.lines.length > 0 && (
              <button
                type="button"
                onClick={handleClearDraft}
                className={`min-h-[44px] px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${dangerTextCls} ${
                  isDark ? 'hover:bg-rose-500/15' : 'hover:bg-rose-100'
                }`}
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>Kosongkan</span>
              </button>
            )}
          </div>

          {/* Cart Items */}
          <div className="py-3 space-y-2.5 max-h-[40vh] overflow-y-auto overflow-x-hidden pr-1">
            {order.lines.length === 0 ? (
              <div className={`py-10 text-center text-sm ${subtleTextCls}`}>
                <Sparkles className={`w-6 h-6 mx-auto mb-2 ${accentTextCls}`} aria-hidden="true" />
                Keranjang masih kosong. Ketuk menu untuk menambahkan pesanan.
              </div>
            ) : (
              order.lines.map((line) => {
                const isVoid = line.status === 'void';
                return (
                  <div
                    key={line.id}
                    className={`rounded-2xl p-3 flex items-center justify-between gap-2.5 border ${
                      isVoid
                        ? isDark
                          ? 'bg-rose-950/35 border-rose-500/35 opacity-85'
                          : 'bg-rose-50 border-rose-300 opacity-90'
                        : subBarCls
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className={`text-sm font-bold line-clamp-2 leading-snug ${isVoid ? 'line-through' : ''}`}>
                        {line.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mt-0.5">
                        <span className={`font-mono font-semibold tabular-nums ${accentTextCls}`}>
                          {formatRp(line.unitPrice)} × {line.qty}
                          {line.qty > 1 && (
                            <span className={`ml-1.5 ${isDark ? 'text-ink-primary' : 'text-ink-parchment'}`}>
                              = {formatRp(line.unitPrice * line.qty)}
                            </span>
                          )}
                        </span>
                        {isVoid && (
                          <span className={`font-bold ${dangerTextCls}`}>
                            BATAL: {line.voidReason}
                          </span>
                        )}
                      </div>
                    </div>

                    {!isVoid && !line.isTableSession && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDecreaseQty(line)}
                          aria-label={
                            order.isSaved
                              ? `Batalkan 1 porsi ${line.name}`
                              : `Kurangi jumlah ${line.name}`
                          }
                          className={`w-11 h-11 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                            order.isSaved
                              ? isDark
                                ? 'border-rose-400/45 text-rose-300 hover:bg-rose-500/20'
                                : 'border-rose-400 text-rose-700 hover:bg-rose-100'
                              : `${dividerCls} hover:border-caramel-400`
                          }`}
                        >
                          <Minus className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <span className="w-6 text-center font-mono text-sm font-bold tabular-nums">
                          {line.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleIncreaseQty(line)}
                          aria-label={`Tambah jumlah ${line.name}`}
                          className="w-11 h-11 rounded-xl bg-caramel-400 text-ink-on-accent hover:bg-caramel-300 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Plus className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Live Toast Banner with Optional Undo */}
          <div role="status" aria-live="polite">
            <AnimatePresence>
              {toast && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className={`mb-3 px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
                    isDark
                      ? 'bg-felt-600/30 border-felt-400/40 text-felt-400'
                      : 'bg-felt-600/15 border-felt-700/30 text-felt-700'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{toast.msg}</span>
                  </div>
                  {toast.undoOrder && (
                    <button
                      type="button"
                      onClick={handleUndoClear}
                      className="min-h-[44px] px-3.5 rounded-xl bg-caramel-400 text-ink-on-accent font-bold flex items-center gap-1 hover:bg-caramel-300 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Urungkan</span>
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Totals & Discount Breakdown */}
          <div className={`pt-3.5 border-t ${dividerCls} space-y-2.5`}>
            <button
              type="button"
              onClick={() => {
                setPinError('');
                setDiscountPercentInput(String(order.discountPercent ?? 10));
                setShowDiscountModal(true);
              }}
              className={`w-full min-h-[44px] px-3.5 rounded-xl border border-dashed text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
                isDark
                  ? 'border-caramel-400/40 text-caramel-300 hover:bg-caramel-400/10'
                  : 'border-caramel-600/45 text-caramel-600 hover:bg-caramel-400/15'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <Tag className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {effectiveDiscount > 0
                    ? `Diskon: ${order.discountReason}`
                    : 'Tambah Diskon (<=10% kasir, >10% PIN)'}
                </span>
              </span>
              <span className="font-mono font-bold tabular-nums shrink-0 ml-2">
                {effectiveDiscount > 0 ? `-${formatRp(effectiveDiscount)}` : 'Atur'}
              </span>
            </button>

            <div className="space-y-1.5 text-xs pt-1">
              <div className="flex justify-between">
                <span className={subtleTextCls}>Subtotal</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatRp(totals.subtotal)}
                </span>
              </div>
              {totals.discount > 0 && (
                <div className={`flex justify-between font-semibold ${successTextCls}`}>
                  <span>Diskon {order.discountPercent ? `(${order.discountPercent}%)` : ''}</span>
                  <span className="font-mono tabular-nums">-{formatRp(totals.discount)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className={subtleTextCls}>Service Charge (5%)</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatRp(totals.service)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className={subtleTextCls}>PBJT 10%</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatRp(totals.tax)}
                </span>
              </div>

              <div className={`flex justify-between items-baseline pt-2.5 border-t ${dividerCls}`}>
                <span className="font-display font-bold text-base">Total Bayar</span>
                <span className={`font-mono text-xl font-extrabold tabular-nums ${accentTextCls}`}>
                  {formatRp(totals.total)}
                </span>
              </div>
            </div>

            {/* Primary Action Buttons (>= 48px) */}
            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleSaveOpenOrder}
                disabled={activeLineCount === 0}
                className={`min-h-[48px] px-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isDark
                    ? 'border-border-subtle bg-surface-elevated text-ink-primary hover:border-caramel-400/50'
                    : 'border-roast-600/25 bg-parchment-50 text-ink-parchment hover:border-caramel-600'
                }`}
              >
                <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{order.isSaved ? 'Perbarui' : 'Simpan'}</span>
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={onProceedToPayment}
                disabled={activeLineCount === 0}
                className="min-h-[48px] px-4 rounded-2xl bg-caramel-400 text-ink-on-accent text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-caramel-300 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span>Bayar Sekarang</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </motion.button>
            </div>
          </div>
        </aside>
      </div>

      {/* VOID MODAL (Partial-Qty or Full-Line, Theme-Aware, Accessible Dialog) */}
      <MotionModal
        open={Boolean(voidModalLine)}
        onClose={() => setVoidModalLine(null)}
        labelledBy="void-modal-title"
      >
        {voidModalLine && (
          <div className={`rounded-3xl p-6 space-y-4 ${modalCardCls}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-11 h-11 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="void-modal-title" className="font-display font-bold text-lg">
                    Batalkan Item Tersimpan
                  </h3>
                  <p className={`text-xs ${subtleTextCls}`}>
                    {voidModalLine.name} ({voidModalLine.qty} porsi aktif)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVoidModalLine(null)}
                aria-label="Tutup dialog pembatalan item"
                className="w-11 h-11 rounded-xl hover:bg-black/10 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {voidModalLine.qty > 1 && (
              <div
                role="group"
                aria-label="Jumlah yang dibatalkan"
                className="grid grid-cols-2 gap-2"
              >
                <button
                  type="button"
                  aria-pressed={!voidAllQty}
                  onClick={() => setVoidAllQty(false)}
                  className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    !voidAllQty
                      ? 'bg-caramel-400 text-ink-on-accent border-caramel-400'
                      : `${dividerCls} ${subtleTextCls}`
                  }`}
                >
                  Batalkan 1 Porsi
                </button>
                <button
                  type="button"
                  aria-pressed={voidAllQty}
                  onClick={() => setVoidAllQty(true)}
                  className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    voidAllQty
                      ? 'bg-rose-600 text-white border-rose-600'
                      : `${dividerCls} ${subtleTextCls}`
                  }`}
                >
                  Batalkan Semua ({voidModalLine.qty})
                </button>
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="void-reason-input" className="block text-xs font-bold">
                Alasan Pembatalan (Wajib Tercatat di Log Aktivitas)
              </label>
              <div className="flex flex-wrap gap-2">
                {VOID_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={voidReason === r}
                    onClick={() => setVoidReason(r)}
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      voidReason === r
                        ? 'bg-caramel-400 text-ink-on-accent border-caramel-400'
                        : `${dividerCls} ${subtleTextCls} hover:border-caramel-400/50`
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                id="void-reason-input"
                type="text"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                className={`w-full min-h-[44px] px-3.5 rounded-xl border text-sm outline-none ${inputCls}`}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setVoidModalLine(null)}
                className={`min-h-[48px] rounded-xl border text-xs font-bold cursor-pointer ${dividerCls}`}
              >
                Kembali
              </button>
              <button
                type="button"
                onClick={confirmVoidItem}
                disabled={!voidReason.trim()}
                className="min-h-[48px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
              >
                {voidAllQty || voidModalLine.qty <= 1
                  ? `Batalkan (${voidModalLine.qty} Porsi)`
                  : 'Batalkan 1 Porsi'}
              </button>
            </div>
          </div>
        )}
      </MotionModal>

      {/* DISCOUNT MODAL (Reactive %, Custom Input, Touch PIN Pad, Theme-Aware) */}
      <MotionModal
        open={showDiscountModal}
        onClose={() => setShowDiscountModal(false)}
        labelledBy="discount-modal-title"
      >
        <div className={`rounded-3xl p-6 space-y-4 ${modalCardCls}`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 id="discount-modal-title" className="font-display font-bold text-lg">
                Atur Diskon Pesanan
              </h3>
              <p className={`text-xs ${subtleTextCls}`}>
                Kasir dapat memberi diskon sampai 10%. Di atas 10% wajib PIN Manajer.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowDiscountModal(false)}
              aria-label="Tutup dialog diskon"
              className="w-11 h-11 rounded-xl hover:bg-black/10 flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-2">
            <label htmlFor="discount-percent-input" className="block text-xs font-bold">
              Persentase Diskon (%)
            </label>
            <div className="grid grid-cols-4 gap-2">
              {['5', '10', '15', '25'].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  aria-pressed={discountPercentInput === pct}
                  onClick={() => {
                    setDiscountPercentInput(pct);
                    setPinError('');
                  }}
                  className={`min-h-[44px] rounded-xl text-sm font-mono font-bold border transition-colors cursor-pointer ${
                    discountPercentInput === pct
                      ? 'bg-caramel-400 text-ink-on-accent border-caramel-400'
                      : `${dividerCls} ${subtleTextCls} hover:border-caramel-400/50`
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                id="discount-percent-input"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={discountPercentInput}
                onChange={(e) => {
                  setDiscountPercentInput(e.target.value);
                  setPinError('');
                }}
                className={`w-28 min-h-[44px] px-3.5 rounded-xl border text-sm font-mono font-bold outline-none ${inputCls}`}
              />
              <span className={`text-xs font-mono font-semibold tabular-nums ${accentTextCls}`}>
                Estimasi: -{formatRp(Math.round((totals.subtotal * parsedDiscountPct) / 100))}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="discount-reason-input" className="block text-xs font-bold">
              Alasan Diskon (Wajib)
            </label>
            <input
              id="discount-reason-input"
              type="text"
              value={discountReasonInput}
              onChange={(e) => setDiscountReasonInput(e.target.value)}
              className={`w-full min-h-[44px] px-3.5 rounded-xl border text-sm outline-none ${inputCls}`}
            />
          </div>

          {discountNeedsManager && (
            <div
              className={`p-3.5 rounded-2xl border space-y-2.5 ${
                isDark
                  ? 'bg-amber-500/15 border-amber-400/40'
                  : 'bg-amber-100/80 border-amber-600/35'
              }`}
            >
              <div
                className={`flex items-center gap-2 text-xs font-bold ${
                  isDark ? 'text-amber-300' : 'text-amber-900'
                }`}
              >
                <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Otorisasi Manajer Diperlukan (&gt; 10%)</span>
              </div>
              <label htmlFor="manager-pin-input" className="sr-only">
                PIN Manajer 4 digit
              </label>
              <input
                id="manager-pin-input"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={managerPinInput}
                onChange={(e) => {
                  setManagerPinInput(e.target.value);
                  setPinError('');
                }}
                aria-invalid={Boolean(pinError)}
                aria-describedby={pinError ? 'manager-pin-error' : undefined}
                placeholder="Masukkan PIN Manajer (Demo: 2233)"
                className={`w-full min-h-[44px] px-3.5 rounded-xl border text-sm font-mono tracking-widest outline-none ${inputCls}`}
              />
              {/* Standard 3x4 POS/EDC Numeric Keypad */}
              <div className="grid grid-cols-3 gap-1.5">
                {PIN_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handlePinKeyPress(key)}
                    aria-label={
                      key === 'C'
                        ? 'Bersihkan PIN'
                        : key === '←'
                          ? 'Hapus satu digit PIN'
                          : `Angka ${key}`
                    }
                    className={`min-h-[44px] rounded-xl border font-mono text-sm font-bold transition-colors cursor-pointer ${
                      isDark
                        ? 'bg-surface-base border-border-subtle text-ink-primary hover:border-caramel-400'
                        : 'bg-white border-roast-600/20 text-ink-parchment hover:border-caramel-600'
                    }`}
                  >
                    {key}
                  </button>
                ))}
              </div>
            </div>
          )}

          {pinError && (
            <p
              id="manager-pin-error"
              role="alert"
              aria-live="assertive"
              className={`text-xs font-bold ${dangerTextCls}`}
            >
              {pinError}
            </p>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            {effectiveDiscount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onUpdateOrder({
                    ...order,
                    discount: 0,
                    discountPercent: undefined,
                    discountReason: '',
                    discountApprovedBy: undefined,
                  });
                  setShowDiscountModal(false);
                  showToast('Diskon dihapus dari pesanan.');
                }}
                className={`min-h-[48px] px-4 rounded-xl border text-xs font-bold cursor-pointer ${dangerTextCls} ${
                  isDark ? 'border-rose-400/40 hover:bg-rose-500/15' : 'border-rose-300 hover:bg-rose-50'
                }`}
              >
                Hapus Diskon
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowDiscountModal(false)}
              className={`flex-1 min-h-[48px] rounded-xl border text-xs font-bold cursor-pointer ${dividerCls}`}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleApplyDiscount}
              disabled={!canSubmitDiscount}
              className="flex-1 min-h-[48px] rounded-xl bg-caramel-400 text-ink-on-accent text-xs font-extrabold hover:bg-caramel-300 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Terapkan Diskon
            </button>
          </div>
        </div>
      </MotionModal>
    </div>
  );
};
