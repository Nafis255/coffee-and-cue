import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Truck } from 'lucide-react';
import { calculateWeightedAvgCost } from '@coffee-and-cue/shared';
import { api, formatNumber, formatRp, type ApiIngredient } from '../lib/api.js';

interface A6PurchasesProps {
  ingredients: ApiIngredient[];
  initialIngredientId?: string;
  onRefresh: () => Promise<void>;
}

interface UnitPreset {
  id: string;
  label: string;
  unitName: string;
  factor: number;
}

function getPresetsForBaseUnit(baseUnit: string): UnitPreset[] {
  if (baseUnit === 'g') {
    return [
      { id: 'kg', label: 'kg (1.000 g)', unitName: 'kg', factor: 1000 },
      { id: 'pack500', label: 'Pack 500 g', unitName: 'pack 500g', factor: 500 },
      { id: 'g', label: 'gram (1 g)', unitName: 'g', factor: 1 },
    ];
  }
  if (baseUnit === 'ml') {
    return [
      { id: 'liter', label: 'Liter (1.000 ml)', unitName: 'liter', factor: 1000 },
      { id: 'botol750', label: 'Botol 750 ml', unitName: 'botol 750ml', factor: 750 },
      { id: 'karton12', label: 'Karton 12 L', unitName: 'karton 12L', factor: 12000 },
      { id: 'ml', label: 'ml (1 ml)', unitName: 'ml', factor: 1 },
    ];
  }
  return [
    { id: 'pcs', label: `${baseUnit} (x1)`, unitName: baseUnit, factor: 1 },
    { id: 'lusin', label: `Lusin (12 ${baseUnit})`, unitName: 'lusin', factor: 12 },
    { id: 'dus24', label: `Dus (24 ${baseUnit})`, unitName: 'dus 24', factor: 24 },
  ];
}

function cleanDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

function formatInputNumber(digits: string): string {
  if (!digits) return '';
  const n = Number.parseInt(digits, 10);
  return Number.isFinite(n) ? n.toLocaleString('id-ID') : '';
}

export function A6Purchases({
  ingredients,
  initialIngredientId,
  onRefresh,
}: A6PurchasesProps) {
  const [ingredientId, setIngredientId] = useState(
    initialIngredientId ?? ingredients[0]?.id ?? ''
  );

  useEffect(() => {
    if (initialIngredientId && ingredients.some((i) => i.id === initialIngredientId)) {
      setIngredientId(initialIngredientId);
    }
  }, [initialIngredientId, ingredients]);
  const selected = ingredients.find((i) => i.id === ingredientId) ?? ingredients[0];
  const baseUnit = selected?.baseUnit ?? 'g';

  const unitPresets = useMemo(() => getPresetsForBaseUnit(baseUnit), [baseUnit]);

  const [selectedPresetId, setSelectedPresetId] = useState<string>(unitPresets[0]?.id ?? 'custom');
  const [purchaseUnit, setPurchaseUnit] = useState(unitPresets[0]?.unitName ?? baseUnit);
  const [conversionText, setConversionText] = useState(String(unitPresets[0]?.factor ?? 1));
  const [qtyText, setQtyText] = useState('1');
  const [totalCostText, setTotalCostText] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [resultMsg, setResultMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Auto-align unit preset whenever ingredient's baseUnit changes so `pcs` never inherits x1000
  useEffect(() => {
    const first = unitPresets[0];
    if (first) {
      setSelectedPresetId(first.id);
      setPurchaseUnit(first.unitName);
      setConversionText(String(first.factor));
    }
  }, [selected?.id, baseUnit, unitPresets]);

  const isCustomUnit = selectedPresetId === 'custom';
  const rawPackQty = Math.max(0, Number.parseFloat(qtyText) || 0);
  const conversionFactor = Math.max(0.001, Number.parseFloat(conversionText) || 1);
  const qty = Math.round(rawPackQty * conversionFactor * 1000) / 1000;
  const totalCost = Math.max(0, Number.parseInt(totalCostText || '0', 10));

  const applyUnitPreset = (preset: UnitPreset) => {
    setSelectedPresetId(preset.id);
    setPurchaseUnit(preset.unitName);
    setConversionText(String(preset.factor));
  };

  const unitCostPreview = useMemo(() => {
    if (qty <= 0 || totalCost <= 0) return null;
    if (baseUnit === 'g') {
      return { label: 'Harga beli setara per 1 kg (1.000 g)', value: Math.round((totalCost * 1000) / qty) };
    }
    if (baseUnit === 'ml') {
      return { label: 'Harga beli setara per 1 liter (1.000 ml)', value: Math.round((totalCost * 1000) / qty) };
    }
    return { label: `Harga beli setara per 1 ${baseUnit}`, value: Math.round(totalCost / qty) };
  }, [qty, totalCost, baseUnit]);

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

  const hppUnitLabel =
    baseUnit === 'g'
      ? 'per 1 kg (1.000 g)'
      : baseUnit === 'ml'
        ? 'per 1 liter (1.000 ml)'
        : `per 1.000 ${baseUnit}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || qty <= 0) {
      setResultMsg({ type: 'err', text: 'Masukkan jumlah pembelian yang valid.' });
      return;
    }
    if (totalCost <= 0) {
      setResultMsg({ type: 'err', text: 'Masukkan total harga beli terlebih dahulu.' });
      return;
    }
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
      setTotalCostText('');
      setNote('');
      setResultMsg({
        type: 'ok',
        text: `Pembelian tercatat! +${formatNumber(qty)} ${selected.baseUnit} -> Sisa stok baru: ${formatNumber(res.newBalance)} ${selected.baseUnit} · HPP rata-rata baru: ${formatRp(res.newAvgCostPer1000)} ${hppUnitLabel}.`,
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
          Pembelian Bahan &amp; Hitung Modal Bahan
        </div>
        <h1 className="mt-1 text-[clamp(22px,2.2vw,28px)] font-medium text-[#fbf1e6]">
          Catat pembelian &amp; perbarui{' '}
          <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
            HPP rata-rata
          </em>
        </h1>
        <p className="mt-1 text-xs text-[#faecdc]/65 max-w-xl">
          Sistem otomatis mengonversi kemasan beli ke satuan resep dan memperbarui modal rata-rata
          serta margin semua menu terkait.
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
                  {ing.name} (Sisa Stok: {formatNumber(ing.balance)} {ing.baseUnit})
                </option>
              ))}
            </select>
          </div>

          {/* Smart unit conversion aligned to ingredient's baseUnit */}
          <div className="rounded-2xl bg-[#fbf5ec] border border-[#2a1d15]/10 p-3.5 space-y-3">
            <div className="space-y-2">
              <span className="block text-[11px] font-bold uppercase text-[#8a786b]">
                Satuan Kemasan Beli (otomatis dikonversi ke {baseUnit})
              </span>
              <div className="flex flex-wrap gap-1.5">
                {unitPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyUnitPreset(preset)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition cursor-pointer ${
                      selectedPresetId === preset.id
                        ? 'bg-[#3a2619] text-[#f0cfa6]'
                        : 'bg-white border border-[#2a1d15]/12 text-[#5c4536] hover:bg-[#2a1d15]/5'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSelectedPresetId('custom')}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    isCustomUnit
                      ? 'bg-[#3a2619] text-[#f0cfa6]'
                      : 'bg-white border border-[#2a1d15]/12 text-[#5c4536] hover:bg-[#2a1d15]/5'
                  }`}
                >
                  Kemasan Lain...
                </button>
              </div>
            </div>

            <div className={`grid grid-cols-1 gap-2.5 ${isCustomUnit ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
              <div>
                <label className="block text-[11px] font-semibold text-[#5c4536] mb-1">
                  Jumlah Beli ({purchaseUnit})
                </label>
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={qtyText}
                  onChange={(e) => setQtyText(e.target.value)}
                  className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-sm font-bold tabular-nums outline-none"
                />
              </div>

              {isCustomUnit ? (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#5c4536] mb-1">
                      Nama Kemasan
                    </label>
                    <input
                      type="text"
                      value={purchaseUnit}
                      onChange={(e) => setPurchaseUnit(e.target.value)}
                      placeholder="Contoh: Botol / Galon"
                      className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#5c4536] mb-1">
                      Isi per 1 kemasan ({baseUnit})
                    </label>
                    <input
                      type="number"
                      min={0.01}
                      step="any"
                      value={conversionText}
                      onChange={(e) => setConversionText(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-sm font-bold tabular-nums outline-none"
                    />
                  </div>
                </>
              ) : (
                <div className="flex flex-col justify-end">
                  <div className="rounded-xl bg-[#163B28]/8 border border-[#163B28]/15 px-3.5 py-2 text-xs font-semibold text-[#163B28] tabular-nums">
                    Masuk ke stok: +{formatNumber(qty)} {baseUnit}
                  </div>
                </div>
              )}
            </div>

            {isCustomUnit && (
              <div className="text-[11px] font-semibold text-[#163B28] tabular-nums">
                Masuk ke stok: +{formatNumber(qty)} {baseUnit}
              </div>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
              Total Harga Beli
            </label>
            <div className="flex items-center rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 focus-within:border-[#3a2619]">
              <span className="text-sm font-semibold text-[#8a786b] mr-2 select-none">Rp</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="0"
                value={formatInputNumber(totalCostText)}
                onChange={(e) => setTotalCostText(cleanDigits(e.target.value))}
                className="w-full bg-transparent text-sm font-bold tabular-nums outline-none"
              />
            </div>
            {unitCostPreview && (
              <div className="mt-1.5 text-[11px] text-[#6d5a4e] tabular-nums">
                {unitCostPreview.label}: <strong>{formatRp(unitCostPreview.value)}</strong>
              </div>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
              Catatan / No. Faktur (Opsional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Contoh: Supplier utama, Nota #104"
              className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-xs outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving || !selected || qty <= 0 || totalCost <= 0}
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
                  <span className="text-[#8a786b]">Sisa Stok Saat Ini</span>
                  <span className="font-bold tabular-nums">
                    {formatNumber(selected.balance)} {selected.baseUnit}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#8a786b]">Sisa Stok Setelah Beli</span>
                  <span className="font-bold tabular-nums text-[#163B28]">
                    {formatNumber(selected.balance + qty)} {selected.baseUnit}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl bg-[#3a2619] text-[#fbf1e6] p-4 space-y-2">
                <div className="flex justify-between text-[#faecdc]/75">
                  <span>HPP Lama ({hppUnitLabel})</span>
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
