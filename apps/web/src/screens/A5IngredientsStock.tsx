import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, Pencil, Plus, Search, Trash2, Truck } from 'lucide-react';
import {
  api,
  formatNumber,
  formatRp,
  fromDisplayUnitCost,
  toDisplayUnitCost,
  unitCostDisplayLabel,
  type ApiIngredient,
  type ApiStockMovement,
} from '../lib/api.js';
import { FeedbackBanner } from '../components/FeedbackBanner.js';
import { useRealtimeRefresh } from '../lib/useRealtimeEvents.js';

interface A5IngredientsStockProps {
  ingredients: ApiIngredient[];
  onRefresh: () => Promise<void>;
  onQuickPurchase?: (ingredientId: string) => void;
  onOpenOrder?: (orderCode: string) => void;
}

const TYPE_LABELS: Record<ApiStockMovement['type'], string> = {
  purchase: 'Pembelian',
  sale: 'Penjualan',
  void_return: 'Pengembalian Batal',
  waste: 'Bahan Rusak',
  adjustment: 'Opname',
};

const ING_PAGE_SIZE = 15;
const MOVEMENTS_PAGE_SIZE = 30;

export function A5IngredientsStock({
  ingredients,
  onRefresh,
  onQuickPurchase,
  onOpenOrder,
}: A5IngredientsStockProps) {
  const [selectedId, setSelectedId] = useState<string>(ingredients[0]?.id ?? '');
  const [movements, setMovements] = useState<ApiStockMovement[]>([]);
  const [movementsError, setMovementsError] = useState<string | null>(null);
  const [movementsNextCursor, setMovementsNextCursor] = useState<string | null>(null);
  const [loadingMoreMovements, setLoadingMoreMovements] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [ingPage, setIngPage] = useState(1);

  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [baseUnit, setBaseUnit] = useState('g');
  const [avgCostText, setAvgCostText] = useState('');
  const [minStockText, setMinStockText] = useState('500');
  const [submitting, setSubmitting] = useState(false);

  // Edit / Delete ingredient state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editUnit, setEditUnit] = useState('g');
  const [editMinStock, setEditMinStock] = useState('500');
  const [editAvgCost, setEditAvgCost] = useState('0');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if ((!selectedId || !ingredients.some((i) => i.id === selectedId)) && ingredients[0]) {
      setSelectedId(ingredients[0].id);
    } else if (ingredients.length === 0 && selectedId) {
      setSelectedId('');
      setMovements([]);
    }
  }, [ingredients, selectedId]);

  const loadMovements = useCallback(
    async (appendCursor?: string) => {
      if (!selectedId || !ingredients.some((i) => i.id === selectedId)) return;
      if (appendCursor) setLoadingMoreMovements(true);
      setMovementsError(null);
      try {
        const res = await api.getStockMovements(selectedId, MOVEMENTS_PAGE_SIZE, appendCursor);
        if (appendCursor) {
          setMovements((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            return [...prev, ...res.movements.filter((m) => !seen.has(m.id))];
          });
        } else {
          setMovements(res.movements);
        }
        setMovementsNextCursor(res.nextCursor ?? null);
      } catch (err) {
        setMovementsError(
          err instanceof Error ? err.message : 'Gagal memuat riwayat kartu stok.'
        );
        if (!appendCursor) {
          setMovements([]);
          setMovementsNextCursor(null);
        }
      } finally {
        if (appendCursor) setLoadingMoreMovements(false);
      }
    },
    [selectedId, ingredients]
  );

  useEffect(() => {
    void loadMovements();
  }, [loadMovements, ingredients]);

  useRealtimeRefresh(
    ['order.updated', 'master.changed'],
    () => loadMovements(),
    Boolean(selectedId)
  );

  const filteredIngredients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ingredients.filter((ing) => {
      if (onlyLowStock && !ing.isLowStock) return false;
      if (q && !ing.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [ingredients, search, onlyLowStock]);

  const totalIngPages = Math.max(1, Math.ceil(filteredIngredients.length / ING_PAGE_SIZE));
  const safeIngPage = Math.min(ingPage, totalIngPages);
  const pagedIngredients = useMemo(() => {
    const start = (safeIngPage - 1) * ING_PAGE_SIZE;
    return filteredIngredients.slice(start, start + ING_PAGE_SIZE);
  }, [filteredIngredients, safeIngPage]);

  useEffect(() => {
    setIngPage(1);
  }, [search, onlyLowStock]);

  const selectedIng = ingredients.find((i) => i.id === selectedId) ?? ingredients[0];
  const lowCount = ingredients.filter((i) => i.isLowStock).length;

  // Compute running balance backwards from current ingredient balance (movements are newest-first)
  const movementsWithBalance = useMemo(() => {
    let running = selectedIng?.balance ?? 0;
    return movements.map((mv) => {
      const balanceAfter = running;
      running -= mv.qty;
      return { ...mv, balanceAfter };
    });
  }, [movements, selectedIng?.balance]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const displayCost = Number.parseInt(avgCostText || '0', 10) || 0;
      await api.createIngredient({
        name: name.trim(),
        baseUnit,
        avgCostPer1000: fromDisplayUnitCost(displayCost, baseUnit),
        minStock: Number.parseFloat(minStockText || '0') || 0,
      });
      setName('');
      setAvgCostText('');
      setShowAdd(false);
      setFeedback({ type: 'ok', text: 'Bahan baku baru berhasil ditambahkan.' });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menambah bahan baku',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (ing: ApiIngredient) => {
    setEditingId(ing.id);
    setEditName(ing.name);
    setEditUnit(ing.baseUnit);
    setEditMinStock(String(ing.minStock));
    setEditAvgCost(String(toDisplayUnitCost(ing.avgCostPer1000, ing.baseUnit)));
    setFeedback(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId || !editName.trim() || submitting) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const displayCost = Number.parseInt(editAvgCost || '0', 10) || 0;
      await api.updateIngredient(editingId, {
        name: editName.trim(),
        baseUnit: editUnit,
        minStock: Number.parseFloat(editMinStock || '0') || 0,
        avgCostPer1000: fromDisplayUnitCost(displayCost, editUnit),
      });
      setEditingId(null);
      setFeedback({ type: 'ok', text: 'Data & modal bahan baku berhasil diperbarui.' });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui bahan baku',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (ing: ApiIngredient) => {
    if (deletingId) return;
    if (confirmDeleteId !== ing.id) {
      setConfirmDeleteId(ing.id);
      window.setTimeout(() => {
        setConfirmDeleteId((curr) => (curr === ing.id ? null : curr));
      }, 4000);
      return;
    }
    setConfirmDeleteId(null);
    setDeletingId(ing.id);
    setFeedback(null);
    try {
      await api.deleteIngredient(ing.id);
      if (selectedId === ing.id) {
        const fallback = ingredients.find((i) => i.id !== ing.id);
        setSelectedId(fallback?.id ?? '');
        setMovements([]);
      }
      setFeedback({ type: 'ok', text: `Bahan ${ing.name} telah dinonaktifkan dari daftar aktif.` });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus bahan baku',
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <section className="admin-hero p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            Bahan Baku &amp; Kartu Stok
          </div>
          <h1 className="text-[clamp(22px,2.2vw,28px)] font-medium text-[#fbf1e6]">
            Saldo bahan &amp;{' '}
            <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
              kartu stok
            </em>{' '}
            pergerakan
          </h1>
          <p className="text-xs text-[#faecdc]/65">
            {ingredients.length} bahan aktif terdaftar · {lowCount} bahan berada di bawah stok minimum.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAdd((s) => !s)}
          className="min-h-[42px] px-5 rounded-full text-xs font-semibold text-[#3b1a08] inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-center"
          style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
        >
          <Plus className="w-4 h-4" />
          <span>{showAdd ? 'Tutup Form' : 'Tambah Bahan'}</span>
        </button>
      </section>

      {feedback && (
        <FeedbackBanner
          tone={feedback.type === 'ok' ? 'success' : 'error'}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {showAdd && (
        <form onSubmit={handleAdd} className="admin-card p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">Nama Bahan</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Sirup Gula Aren"
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">Satuan</label>
            <select
              value={baseUnit}
              onChange={(e) => setBaseUnit(e.target.value)}
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            >
              <option value="g">Gram (g)</option>
              <option value="ml">Mililiter (ml)</option>
              <option value="pcs">Pcs</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">Min. Stok</label>
            <input
              type="number"
              value={minStockText}
              onChange={(e) => setMinStockText(e.target.value)}
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs tabular-nums outline-none"
            />
          </div>
          <div className="sm:col-span-2 flex gap-2">
            <div className="flex-1">
              <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
                Modal Awal (Rp / {unitCostDisplayLabel(baseUnit)})
              </label>
              <input
                type="number"
                min={0}
                value={avgCostText}
                placeholder={baseUnit === 'pcs' ? 'Contoh: 1200' : 'Contoh: 100000'}
                onChange={(e) => setAvgCostText(e.target.value)}
                className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs tabular-nums outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-[#3a2619] text-[#fbf1e6] px-4 py-2 text-xs font-semibold cursor-pointer self-end h-[34px] disabled:opacity-50"
            >
              {submitting ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      )}

      {editingId && (
        <form
          onSubmit={handleSaveEdit}
          className="admin-card p-5 border border-[#a0673f]/30 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
        >
          <div className="sm:col-span-6 flex items-center justify-between">
            <span className="text-xs font-bold text-[#2a1d15]">Ubah Data Bahan Baku</span>
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="text-xs font-semibold text-[#8a786b] hover:text-[#2a1d15] cursor-pointer"
            >
              Batal
            </button>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">Nama Bahan</label>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">Satuan Dasar</label>
            <select
              value={editUnit}
              onChange={(e) => setEditUnit(e.target.value)}
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
            >
              <option value="g">Gram (g)</option>
              <option value="ml">Mililiter (ml)</option>
              <option value="pcs">Pcs</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">Min. Stok</label>
            <input
              type="number"
              value={editMinStock}
              onChange={(e) => setEditMinStock(e.target.value)}
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs tabular-nums outline-none"
            />
          </div>
          <div className="sm:col-span-2 flex gap-2">
            <div className="flex-1">
              <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
                Modal (Rp / {unitCostDisplayLabel(editUnit)})
              </label>
              <input
                type="number"
                min={0}
                value={editAvgCost}
                onChange={(e) => setEditAvgCost(e.target.value)}
                className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs tabular-nums outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-[#3a2619] text-[#f0cfa6] px-4 py-2 text-xs font-semibold cursor-pointer self-end h-[34px] disabled:opacity-50"
            >
              {submitting ? 'Menyimpan...' : 'Perbarui'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Low Stock Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8a786b]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari bahan baku..."
            className="w-full rounded-full bg-white/80 border border-[#2a1d15]/10 pl-10 pr-4 py-2 text-xs outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => setOnlyLowStock((v) => !v)}
          className={`rounded-full px-4 py-1.5 text-xs font-semibold transition cursor-pointer ${
            onlyLowStock
              ? 'bg-rose-600 text-white'
              : 'bg-white/75 text-[#594336] hover:bg-white'
          }`}
        >
          {onlyLowStock ? `Menipis (${lowCount}) · Aktif` : `Filter Stok Menipis (${lowCount})`}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Ingredients Table */}
        <div className="lg:col-span-7 admin-card overflow-hidden">
          <div className="overflow-x-auto max-h-[480px]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#2a1d15]/10 text-[#8a786b] sticky top-0 bg-white/95">
                <tr>
                  <th className="px-4 py-3">Bahan Baku</th>
                  <th className="px-4 py-3 text-right">Sisa Stok / Min</th>
                  <th className="px-4 py-3 text-right">Modal Satuan</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2a1d15]/8">
                {pagedIngredients.map((ing) => {
                  const active = ing.id === selectedIng?.id;
                  return (
                    <tr
                      key={ing.id}
                      onClick={() => setSelectedId(ing.id)}
                      className={`cursor-pointer transition ${
                        active ? 'bg-[#3a2619] text-[#fbf1e6]' : 'hover:bg-white/60'
                      }`}
                    >
                      <td className="px-4 py-3 font-semibold">{ing.name}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <div className="font-bold">
                          {formatNumber(ing.balance)} {ing.baseUnit}
                        </div>
                        <div className={`text-[10px] ${active ? 'text-[#faecdc]/65' : 'text-[#8a786b]'}`}>
                          Min {formatNumber(ing.minStock)} {ing.baseUnit}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums opacity-85">
                        {formatRp(toDisplayUnitCost(ing.avgCostPer1000, ing.baseUnit))}
                        <span className="text-[10px] opacity-75">
                          /{unitCostDisplayLabel(ing.baseUnit)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {ing.isLowStock ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 text-rose-500 px-2.5 py-0.5 text-[10px] font-bold">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Menipis</span>
                          </span>
                        ) : (
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              active ? 'bg-[#5EB585]/25 text-[#5EB585]' : 'bg-[#163B28]/14 text-[#163B28]'
                            }`}
                          >
                            Aman
                          </span>
                        )}
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap space-x-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {ing.isLowStock && onQuickPurchase && (
                          <button
                            type="button"
                            onClick={() => onQuickPurchase(ing.id)}
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold text-[#3b1a08] cursor-pointer mr-0.5"
                            style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
                          >
                            <Truck className="w-3 h-3" />
                            <span>+ Beli Stok</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startEdit(ing)}
                          aria-label={`Ubah ${ing.name}`}
                          className={`inline-flex items-center justify-center rounded-full p-1.5 cursor-pointer ${
                            active
                              ? 'bg-white/15 text-[#fbf1e6] hover:bg-white/25'
                              : 'bg-[#2a1d15]/8 text-[#2a1d15] hover:bg-[#2a1d15]/15'
                          }`}
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(ing)}
                          aria-label={`Hapus ${ing.name}`}
                          className={`inline-flex items-center justify-center gap-1 rounded-full cursor-pointer ${
                            confirmDeleteId === ing.id
                              ? 'bg-rose-600 text-white px-2.5 py-1 text-[10px] font-bold'
                              : 'bg-rose-500/15 text-rose-600 p-1.5 hover:bg-rose-500/25'
                          }`}
                        >
                          <Trash2 className="w-3 h-3" />
                          {confirmDeleteId === ing.id && <span>Yakin?</span>}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {totalIngPages > 1 && (
            <div className="px-4 py-2.5 border-t border-[#2a1d15]/10 flex items-center justify-between gap-2 text-xs bg-white/60">
              <span className="text-[11px] text-[#6a5546] tabular-nums">
                Halaman {safeIngPage} dari {totalIngPages} ({filteredIngredients.length} bahan)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeIngPage <= 1}
                  onClick={() => setIngPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded-full bg-[#2a1d15]/8 text-[#2a1d15] font-semibold disabled:opacity-40 hover:bg-[#2a1d15]/15 cursor-pointer"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={safeIngPage >= totalIngPages}
                  onClick={() => setIngPage((p) => Math.min(totalIngPages, p + 1))}
                  className="px-3 py-1 rounded-full bg-[#2a1d15]/8 text-[#2a1d15] font-semibold disabled:opacity-40 hover:bg-[#2a1d15]/15 cursor-pointer"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: Stock Ledger */}
        <aside className="lg:col-span-5 admin-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen className="w-4 h-4 text-[#a0673f] shrink-0" />
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15] truncate">
                Kartu Stok · {selectedIng?.name ?? '-'}
              </h2>
            </div>
            {selectedIng && onQuickPurchase && (
              <button
                type="button"
                onClick={() => onQuickPurchase(selectedIng.id)}
                className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#3a2619] text-[#f0cfa6] px-3 py-1.5 text-[11px] font-semibold hover:bg-[#4a3122] transition-colors cursor-pointer"
              >
                <Truck className="w-3 h-3" />
                <span>+ Beli Stok</span>
              </button>
            )}
          </div>

          {movementsError && (
            <div className="mb-2">
              <FeedbackBanner
                tone="error"
                message={movementsError}
                onDismiss={() => setMovementsError(null)}
              />
            </div>
          )}

          <div className="space-y-2 max-h-[410px] overflow-y-auto pr-1">
            {movementsWithBalance.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#5e4d41]">
                {movementsError
                  ? 'Riwayat tidak dapat dimuat saat ini.'
                  : 'Belum ada riwayat pergerakan stok untuk bahan ini.'}
              </div>
            ) : (
              movementsWithBalance.map((mv) => (
                <div
                  key={mv.id}
                  className="rounded-2xl bg-white/70 border border-[#2a1d15]/8 px-3.5 py-2.5 flex items-start justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[#2a1d15]">{TYPE_LABELS[mv.type]}</span>
                      {mv.orderId &&
                        (onOpenOrder ? (
                          <button
                            type="button"
                            onClick={() => onOpenOrder(mv.orderId!.slice(-6).toUpperCase())}
                            title="Buka detail pesanan di Riwayat Pesanan"
                            className="font-mono text-[10px] rounded bg-[#3a2619]/10 hover:bg-[#3a2619] hover:text-[#f0cfa6] px-1.5 py-0.5 text-[#5c4536] underline decoration-dotted cursor-pointer transition-colors"
                          >
                            #{mv.orderId.slice(-6).toUpperCase()}
                          </button>
                        ) : (
                          <span className="font-mono text-[10px] rounded bg-[#2a1d15]/8 px-1.5 py-0.5 text-[#5c4536]">
                            #{mv.orderId.slice(-6).toUpperCase()}
                          </span>
                        ))}
                      {mv.userName && (
                        <span className="text-[10px] text-[#8a786b]">· {mv.userName}</span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#8a786b] mt-0.5">
                      {(mv.note
                        ? mv.note
                            .replace(
                              /^Sale order\s+([0-9a-f-]{36})$/i,
                              (_, id: string) => `Penjualan #${id.slice(-6).toUpperCase()}`
                            )
                            .replace(
                              /^Void order\s+([0-9a-f-]{36})$/i,
                              (_, id: string) => `Pembatalan Pesanan #${id.slice(-6).toUpperCase()}`
                            )
                            .replace(
                              /^Void item\s+([0-9a-f-]{36})$/i,
                              (_, id: string) => `Batal Item #${id.slice(-6).toUpperCase()}`
                            )
                            .replace(
                              /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
                              (id) => `#${id.slice(-6).toUpperCase()}`
                            )
                        : '-')}{' '}
                      ·{' '}
                      {new Date(mv.createdAt).toLocaleString('id-ID', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div
                      className={`font-bold ${mv.qty >= 0 ? 'text-[#163B28]' : 'text-rose-700'}`}
                    >
                      {mv.qty > 0 ? '+' : ''}
                      {formatNumber(mv.qty)} {mv.baseUnit}
                    </div>
                    <div className="text-[10px] text-[#8a786b]">
                      Sisa Stok: {formatNumber(mv.balanceAfter)} {mv.baseUnit}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          {movementsNextCursor && (
            <div className="pt-1 text-center">
              <button
                type="button"
                disabled={loadingMoreMovements}
                onClick={() => void loadMovements(movementsNextCursor)}
                className="px-3.5 py-1.5 rounded-full bg-[#2e1f17] text-[#fbf1e6] text-xs font-semibold hover:bg-[#4a3122] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {loadingMoreMovements ? 'Memuat...' : 'Muat Riwayat Sebelumnya'}
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
