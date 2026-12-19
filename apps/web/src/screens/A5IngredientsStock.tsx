import { useEffect, useState } from 'react';
import { AlertTriangle, BookOpen, Plus } from 'lucide-react';
import {
  api,
  formatNumber,
  formatRp,
  type ApiIngredient,
  type ApiStockMovement,
} from '../lib/api.js';

interface A5IngredientsStockProps {
  ingredients: ApiIngredient[];
  onRefresh: () => Promise<void>;
}

const TYPE_LABELS: Record<ApiStockMovement['type'], string> = {
  purchase: 'Pembelian',
  sale: 'Penjualan',
  void_return: 'Retur Void',
  waste: 'Waste',
  adjustment: 'Opname',
};

export function A5IngredientsStock({ ingredients, onRefresh }: A5IngredientsStockProps) {
  const [selectedId, setSelectedId] = useState<string>(ingredients[0]?.id ?? '');
  const [movements, setMovements] = useState<ApiStockMovement[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [baseUnit, setBaseUnit] = useState('g');
  const [avgCostText, setAvgCostText] = useState('100000');
  const [minStockText, setMinStockText] = useState('500');

  useEffect(() => {
    if (!selectedId && ingredients[0]) {
      setSelectedId(ingredients[0].id);
    }
  }, [ingredients, selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    api
      .getStockMovements(selectedId, 30)
      .then((res) => setMovements(res.movements))
      .catch(() => setMovements([]));
  }, [selectedId, ingredients]);

  const selectedIng = ingredients.find((i) => i.id === selectedId) ?? ingredients[0];
  const lowCount = ingredients.filter((i) => i.isLowStock).length;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await api.createIngredient({
      name: name.trim(),
      baseUnit,
      avgCostPer1000: Number.parseInt(avgCostText || '0', 10),
      minStock: Number.parseFloat(minStockText || '0'),
    });
    setName('');
    setShowAdd(false);
    await onRefresh();
  };

  return (
    <div className="space-y-4">
      <section className="admin-hero p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            A5 · Bahan Baku &amp; Kartu Stok Real-Time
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

      {showAdd && (
        <form onSubmit={handleAdd} className="admin-card p-5 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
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
          <div className="flex gap-2">
            <input
              type="number"
              value={avgCostText}
              onChange={(e) => setAvgCostText(e.target.value)}
              placeholder="Rp/1000"
              className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs tabular-nums outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#3a2619] text-[#fbf1e6] px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Simpan
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Ingredients Table */}
        <div className="lg:col-span-7 admin-card overflow-hidden">
          <div className="overflow-x-auto max-h-[480px]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#2a1d15]/10 text-[#8a786b] sticky top-0 bg-white/90">
                <tr>
                  <th className="px-4 py-3">Bahan Baku</th>
                  <th className="px-4 py-3 text-right">Saldo</th>
                  <th className="px-4 py-3 text-right">HPP / 1.000</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2a1d15]/8">
                {ingredients.map((ing) => {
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
                      <td className="px-4 py-3 text-right font-bold tabular-nums">
                        {formatNumber(ing.balance)} {ing.baseUnit}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums opacity-85">
                        {formatRp(ing.avgCostPer1000)}
                      </td>
                      <td className="px-4 py-3">
                        {ing.isLowStock ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 text-rose-600 px-2.5 py-0.5 text-[10px] font-bold">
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Stock Ledger (Kartu Stok) */}
        <aside className="lg:col-span-5 admin-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#a0673f]" />
            <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
              Kartu Stok · {selectedIng?.name ?? '-'}
            </h2>
          </div>

          <div className="space-y-2 max-h-[410px] overflow-y-auto pr-1">
            {movements.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#8a786b]">
                Belum ada riwayat pergerakan stok untuk bahan ini.
              </div>
            ) : (
              movements.map((mv) => (
                <div
                  key={mv.id}
                  className="rounded-2xl bg-white/70 border border-[#2a1d15]/8 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[#2a1d15]">
                      {TYPE_LABELS[mv.type]}
                    </div>
                    <div className="text-[11px] text-[#8a786b]">
                      {mv.note ?? '-'} ·{' '}
                      {new Date(mv.createdAt).toLocaleString('id-ID', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </div>
                  </div>
                  <span
                    className={`font-bold tabular-nums ${
                      mv.qty >= 0 ? 'text-[#163B28]' : 'text-rose-700'
                    }`}
                  >
                    {mv.qty > 0 ? '+' : ''}
                    {formatNumber(mv.qty)} {mv.baseUnit}
                  </span>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
