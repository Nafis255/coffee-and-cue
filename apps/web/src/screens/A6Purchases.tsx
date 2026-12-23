import { useMemo, useState } from 'react';
import { CheckCircle2, Truck } from 'lucide-react';
import { calculateWeightedAvgCost } from '@coffee-and-cue/shared';
import { api, formatNumber, formatRp, type ApiIngredient } from '../lib/api.js';

interface A6PurchasesProps {
  ingredients: ApiIngredient[];
  onRefresh: () => Promise<void>;
}

export function A6Purchases({ ingredients, onRefresh }: A6PurchasesProps) {
  const [ingredientId, setIngredientId] = useState(ingredients[0]?.id ?? '');
  const [purchaseUnit, setPurchaseUnit] = useState('kg / liter (x1.000)');
  const [conversionText, setConversionText] = useState('1000');
  const [qtyText, setQtyText] = useState('1');
  const [totalCostText, setTotalCostText] = useState('260000');
  const [note, setNote] = useState('Restock supplier utama');
  const [saving, setSaving] = useState(false);
  const [resultMsg, setResultMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selected = ingredients.find((i) => i.id === ingredientId) ?? ingredients[0];
  const rawPackQty = Math.max(0, Number.parseFloat(qtyText) || 0);
  const conversionFactor = Math.max(0.001, Number.parseFloat(conversionText) || 1);
  const qty = Math.round(rawPackQty * conversionFactor * 1000) / 1000;
  const totalCost = Math.max(0, Number.parseInt(totalCostText.replace(/\D/g, '') || '0', 10));

  const applyUnitPreset = (label: string, factor: number) => {
    setPurchaseUnit(label);
    setConversionText(String(factor));
  };

  const projectedAvg = useMemo(() => {
    if (!selected || qty <= 0) return selected?.avgCostPer1000 ?? 0;
    const purchaseCostPer1000 = Math.round((totalCost * 1000) / qty);
    return calculateWeightedAvgCost(
      selected.balance,
      selected.avgCostPer1000,
      qty,
      purchaseCostPer1000
    );
  }, [selected, qty, totalCost]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || qty <= 0) return;
    setSaving(true);
    setResultMsg(null);
    try {
      const unitNote =
        conversionFactor !== 1
          ? `${rawPackQty} ${purchaseUnit} = ${formatNumber(qty)} ${selected.baseUnit}`
          : '';
      const combinedNote = [note.trim(), unitNote].filter(Boolean).join(' · ');
      const res = await api.createPurchase({
        ingredientId: selected.id,
        qty,
        totalCost,
        note: combinedNote || undefined,
      });
      await onRefresh();
      setResultMsg({
        type: 'ok',
        text: `Pembelian tercatat! +${formatNumber(qty)} ${selected.baseUnit} -> Saldo baru: ${formatNumber(res.newBalance)} ${selected.baseUnit} · HPP rata-rata baru: ${formatRp(res.newAvgCostPer1000)} / 1.000 ${selected.baseUnit}.`,
      });
    } catch (err) {
      setResultMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pembelian bahan',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="admin-hero p-5 sm:px-6">
        <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
          A6 · Pembelian Bahan &amp; Kalkulasi HPP Tertimbang
        </div>
        <h1 className="mt-1 text-[clamp(22px,2.2vw,28px)] font-medium text-[#fbf1e6]">
          Catat pembelian &amp; perbarui{' '}
          <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
            HPP rata-rata
          </em>
        </h1>
        <p className="mt-1 text-xs text-[#faecdc]/65 max-w-xl">
          Sistem otomatis menghitung harga rata-rata tertimbang baru (stok negatif dari transaksi offline
          diperlakukan sebagai 0 sesuai PRD §8.3) dan langsung memperbarui margin semua resep terkait.
        </p>
      </section>

      {resultMsg && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-semibold flex items-center gap-2 ${
            resultMsg.type === 'ok'
              ? 'bg-[#163B28] text-[#F5ECE2]'
              : 'bg-rose-600/15 border border-rose-600/30 text-rose-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{resultMsg.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form onSubmit={handleSubmit} className="lg:col-span-7 admin-card p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Truck className="w-5 h-5 text-[#a0673f]" />
            <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">Form Pembelian</h2>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
              Pilih Bahan Baku
            </label>
            <select
              value={selected?.id ?? ''}
              onChange={(e) => setIngredientId(e.target.value)}
              className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-xs font-semibold outline-none"
            >
              {ingredients.map((ing) => (
                <option key={ing.id} value={ing.id}>
                  {ing.name} (Saldo: {formatNumber(ing.balance)} {ing.baseUnit})
                </option>
              ))}
            </select>
          </div>

          {/* Purchase unit & conversion factor (PRD STK-03) */}
          <div className="rounded-2xl bg-[#fbf5ec] border border-[#2a1d15]/10 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase text-[#8a786b]">
                Konversi Satuan Beli -&gt; {selected?.baseUnit ?? 'unit'}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Satuan Dasar (x1)', factor: 1 },
                  { label: 'kg / liter (x1.000)', factor: 1000 },
                  { label: 'Karton 12L (x12.000)', factor: 12000 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyUnitPreset(preset.label, preset.factor)}
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold cursor-pointer ${
                      Number(conversionText) === preset.factor
                        ? 'bg-[#3a2619] text-[#f0cfa6]'
                        : 'bg-white border border-[#2a1d15]/12 text-[#5c4536]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#5c4536] mb-1">
                  Jumlah Kemasan Beli
                </label>
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={qtyText}
                  onChange={(e) => setQtyText(e.target.value)}
                  className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#5c4536] mb-1">
                  Nama Satuan Beli
                </label>
                <input
                  type="text"
                  value={purchaseUnit}
                  onChange={(e) => setPurchaseUnit(e.target.value)}
                  className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#5c4536] mb-1">
                  Faktor (per 1 satuan = {selected?.baseUnit ?? 'unit'})
                </label>
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={conversionText}
                  onChange={(e) => setConversionText(e.target.value)}
                  className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-bold tabular-nums outline-none"
                />
              </div>
            </div>

            <div className="text-[11px] font-semibold text-[#163B28] tabular-nums">
              Total masuk stok: +{formatNumber(qty)} {selected?.baseUnit ?? ''}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
              Total Harga Beli (Rp)
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={totalCostText}
              onChange={(e) => setTotalCostText(e.target.value.replace(/\D/g, ''))}
              className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-sm font-bold tabular-nums outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
              Catatan / No. Faktur
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-xs outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving || !selected || qty <= 0}
            className="w-full min-h-[46px] rounded-full text-xs font-bold text-[#3b1a08] shadow-md disabled:opacity-50 cursor-pointer"
            style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
          >
            {saving ? 'Menyimpan Pembelian...' : 'Simpan Pembelian & Perbarui HPP'}
          </button>
        </form>

        {/* Live Weighted Average Preview */}
        <aside className="lg:col-span-5 admin-card p-6 space-y-4">
          <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
            Pratinjau Dampak HPP
          </h2>
          {selected && (
            <div className="space-y-3 text-xs">
              <div className="rounded-2xl bg-white/75 border border-[#2a1d15]/8 p-4 space-y-2">
                <div className="flex justify-between">
                  <span className="text-[#8a786b]">Saldo Saat Ini</span>
                  <span className="font-bold tabular-nums">
                    {formatNumber(selected.balance)} {selected.baseUnit}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8a786b]">Saldo Setelah Beli</span>
                  <span className="font-bold tabular-nums text-[#163B28]">
                    {formatNumber(selected.balance + qty)} {selected.baseUnit}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl bg-[#3a2619] text-[#fbf1e6] p-4 space-y-2">
                <div className="flex justify-between text-[#faecdc]/75">
                  <span>HPP Lama / 1.000 {selected.baseUnit}</span>
                  <span className="tabular-nums">{formatRp(selected.avgCostPer1000)}</span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t border-white/10">
                  <span className="font-semibold">Proyeksi HPP Baru</span>
                  <span className="text-lg font-bold tabular-nums text-[#f0cfa6]">
                    {formatRp(projectedAvg)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
