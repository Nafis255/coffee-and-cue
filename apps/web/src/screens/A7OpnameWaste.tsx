import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Flame } from 'lucide-react';
import { api, formatNumber, type ApiIngredient } from '../lib/api.js';

interface A7OpnameWasteProps {
  ingredients: ApiIngredient[];
  onRefresh: () => Promise<void>;
}

export function A7OpnameWaste({ ingredients, onRefresh }: A7OpnameWasteProps) {
  const [tab, setTab] = useState<'opname' | 'waste'>('opname');

  // Batch opname counts keyed by ingredientId
  const [physicalMap, setPhysicalMap] = useState<Record<string, string>>({});
  const [opnameNote, setOpnameNote] = useState('');

  // Waste state
  const [ingredientId, setIngredientId] = useState(ingredients[0]?.id ?? '');
  const [wasteQtyText, setWasteQtyText] = useState('');
  const [wasteNote, setWasteNote] = useState('');

  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setPhysicalMap((prev) => {
      const next: Record<string, string> = {};
      for (const ing of ingredients) {
        next[ing.id] = prev[ing.id] ?? String(Math.max(0, Math.round(ing.balance * 100) / 100));
      }
      return next;
    });
    if (!ingredientId && ingredients[0]) {
      setIngredientId(ingredients[0].id);
    }
  }, [ingredients, ingredientId]);

  const selectedWasteIng = ingredients.find((i) => i.id === ingredientId) ?? ingredients[0];

  const changedCounts = useMemo(() => {
    return ingredients
      .map((ing) => {
        const raw = physicalMap[ing.id];
        const physicalQty = Math.max(0, Number.parseFloat(raw ?? String(ing.balance)) || 0);
        const delta = Math.round((physicalQty - ing.balance) * 1000) / 1000;
        return { ing, physicalQty, delta };
      })
      .filter((row) => Math.abs(row.delta) > 0.0001);
  }, [ingredients, physicalMap]);

  const handleBatchOpnameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changedCounts.length === 0) {
      setToast({
        type: 'err',
        text: 'Belum ada bahan yang memiliki selisih antara stok fisik dan sistem.',
      });
      return;
    }
    setSaving(true);
    setToast(null);
    try {
      const res = await api.createBatchOpname({
        counts: changedCounts.map((c) => ({
          ingredientId: c.ing.id,
          physicalQty: c.physicalQty,
        })),
        note: opnameNote.trim() || 'Stok opname massal fisik',
      });
      setOpnameNote('');
      setPhysicalMap({});
      setToast({
        type: 'ok',
        text: `Stok opname massal selesai! ${res.adjustments.length} bahan disesuaikan di buku besar stok.`,
      });
      await onRefresh();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan stok opname massal',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleWasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWasteIng) return;
    const numericQty = Math.max(0, Number.parseFloat(wasteQtyText) || 0);
    if (numericQty <= 0) {
      setToast({ type: 'err', text: 'Jumlah waste harus lebih dari 0.' });
      return;
    }
    if (!wasteNote.trim()) {
      setToast({ type: 'err', text: 'Alasan waste wajib diisi.' });
      return;
    }
    setSaving(true);
    setToast(null);
    try {
      const res = await api.createWaste({
        ingredientId: selectedWasteIng.id,
        qty: numericQty,
        note: wasteNote.trim(),
      });
      setWasteQtyText('');
      setWasteNote('');
      setToast({
        type: 'ok',
        text: `Waste ${selectedWasteIng.name} (-${formatNumber(numericQty)} ${selectedWasteIng.baseUnit}) tercatat. Saldo baru: ${formatNumber(res.newBalance)} ${selectedWasteIng.baseUnit}.`,
      });
      await onRefresh();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mencatat waste bahan',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="admin-hero p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            A7 · Stok Opname Massal &amp; Pencatatan Waste
          </div>
          <h1 className="mt-1 text-[clamp(22px,2.2vw,28px)] font-medium text-[#fbf1e6]">
            Audit fisik{' '}
            <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
              persediaan
            </em>{' '}
            &amp; bahan rusak
          </h1>
        </div>

        <div className="inline-flex rounded-full bg-white/10 p-1 self-start sm:self-center">
          <button
            type="button"
            onClick={() => {
              setTab('opname');
              setToast(null);
            }}
            className={`rounded-full px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'opname' ? 'bg-[#D9A66C] text-[#1A100A]' : 'text-[#faecdc]/75'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>Stok Opname Massal</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('waste');
              setToast(null);
            }}
            className={`rounded-full px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'waste' ? 'bg-[#D9A66C] text-[#1A100A]' : 'text-[#faecdc]/75'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Catat Waste</span>
          </button>
        </div>
      </section>

      {toast && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-semibold flex items-center gap-2 ${
            toast.type === 'ok'
              ? 'bg-[#163B28] text-[#F5ECE2]'
              : 'bg-rose-600/15 border border-rose-600/30 text-rose-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast.text}</span>
        </div>
      )}

      {tab === 'opname' ? (
        <form onSubmit={handleBatchOpnameSubmit} className="admin-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
                Tabel Hitung Fisik Persediaan (STK-07)
              </h2>
              <p className="text-xs text-[#8a786b]">
                Ubah kolom <strong>Hitung Fisik</strong> pada bahan yang memiliki selisih, lalu simpan sekaligus dalam 1 batch.
              </p>
            </div>
            <span className="rounded-full bg-[#3a2619] text-[#f0cfa6] px-3 py-1 text-xs font-semibold tabular-nums">
              {changedCounts.length} bahan berubah
            </span>
          </div>

          <div className="overflow-x-auto max-h-[380px] border border-[#2a1d15]/10 rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#fbf5ec] text-[#8a786b] border-b border-[#2a1d15]/10 sticky top-0">
                <tr>
                  <th className="px-4 py-2.5">Bahan Baku</th>
                  <th className="px-4 py-2.5 text-right">Stok Sistem</th>
                  <th className="px-4 py-2.5 text-right">Hitung Fisik</th>
                  <th className="px-4 py-2.5 text-right">Selisih</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2a1d15]/8">
                {ingredients.map((ing) => {
                  const valStr = physicalMap[ing.id] ?? String(Math.max(0, Math.round(ing.balance)));
                  const physical = Math.max(0, Number.parseFloat(valStr) || 0);
                  const delta = Math.round((physical - ing.balance) * 1000) / 1000;
                  return (
                    <tr key={ing.id} className={Math.abs(delta) > 0.0001 ? 'bg-amber-50/70' : ''}>
                      <td className="px-4 py-2.5 font-semibold text-[#2a1d15]">{ing.name}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#594336]">
                        {formatNumber(ing.balance)} {ing.baseUnit}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={valStr}
                            onChange={(e) =>
                              setPhysicalMap((prev) => ({ ...prev, [ing.id]: e.target.value }))
                            }
                            className="w-28 rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-1.5 text-right text-xs font-bold tabular-nums outline-none"
                          />
                          <span className="text-[11px] text-[#8a786b] w-7 text-left">
                            {ing.baseUnit}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                        <span
                          className={
                            delta < 0
                              ? 'text-rose-700'
                              : delta > 0
                                ? 'text-[#163B28]'
                                : 'text-[#8a786b]'
                          }
                        >
                          {delta > 0 ? '+' : ''}
                          {formatNumber(delta)} {ing.baseUnit}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="flex-1">
              <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
                Catatan Opname (Opsional)
              </label>
              <input
                type="text"
                value={opnameNote}
                onChange={(e) => setOpnameNote(e.target.value)}
                placeholder="Contoh: Opname rutin penutupan shift malam"
                className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-xs outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={saving || changedCounts.length === 0}
              className="min-h-[42px] px-6 rounded-full text-xs font-bold text-[#3b1a08] shadow-md disabled:opacity-45 cursor-pointer"
              style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
            >
              {saving
                ? 'Menyimpan...'
                : `Simpan Penyesuaian (${changedCounts.length} Bahan)`}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleWasteSubmit} className="admin-card max-w-2xl p-6 space-y-4">
          <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
            Catat Bahan Rusak / Tumpah (Waste)
          </h2>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
              Bahan Baku
            </label>
            <select
              value={selectedWasteIng?.id ?? ''}
              onChange={(e) => setIngredientId(e.target.value)}
              className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-xs font-semibold outline-none"
            >
              {ingredients.map((ing) => (
                <option key={ing.id} value={ing.id}>
                  {ing.name} (Sistem: {formatNumber(ing.balance)} {ing.baseUnit})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
              Jumlah Waste ({selectedWasteIng?.baseUnit ?? ''})
            </label>
            <input
              type="number"
              min={0.01}
              step="any"
              required
              value={wasteQtyText}
              onChange={(e) => setWasteQtyText(e.target.value)}
              placeholder="Contoh: 250"
              className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-sm font-bold tabular-nums outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
              Alasan Waste (Wajib)
            </label>
            <input
              type="text"
              required
              value={wasteNote}
              onChange={(e) => setWasteNote(e.target.value)}
              placeholder="Contoh: Susu kedaluwarsa / tumpah saat steaming"
              className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-xs outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving || !selectedWasteIng}
            className="w-full min-h-[46px] rounded-full text-xs font-bold text-[#3b1a08] shadow-md disabled:opacity-50 cursor-pointer"
            style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
          >
            {saving ? 'Menyimpan...' : 'Catat Waste'}
          </button>
        </form>
      )}
    </div>
  );
}
