import { useEffect, useMemo, useState } from 'react';
import { Plus, ReceiptText, Trash2, Truck } from 'lucide-react';
import { calculateWeightedAvgCost } from '@coffee-and-cue/shared';
import {
  api,
  formatNumber,
  formatRp,
  toDisplayUnitCost,
  unitCostDisplayLabel,
  type ApiIngredient,
} from '../lib/api.js';
import { FeedbackBanner } from '../components/FeedbackBanner.js';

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

interface DraftInvoiceItem {
  draftId: string;
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  rawPackQty: number;
  purchaseUnit: string;
  qty: number;
  totalCost: number;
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
  const [invoiceNote, setInvoiceNote] = useState('');
  const [draftItems, setDraftItems] = useState<DraftInvoiceItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [resultMsg, setResultMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const first = unitPresets[0];
    if (first) {
      setSelectedPresetId(first.id);
      setPurchaseUnit(first.unitName);
      setConversionText(String(first.factor));
      setQtyText('1');
    }
  }, [selected?.id, baseUnit, unitPresets]);

  const isCustomUnit = selectedPresetId === 'custom';
  const rawPackQty = Math.max(0, Number.parseFloat(qtyText) || 0);
  const conversionFactor = Math.max(0.001, Number.parseFloat(conversionText) || 1);
  const qty = Math.round(rawPackQty * conversionFactor * 1000) / 1000;
  const totalCost = Math.max(0, Number.parseInt(totalCostText || '0', 10));

  const purchaseCostPer1000 = qty > 0 ? Math.round((totalCost * 1000) / qty) : 0;
  const previewNewAvg = useMemo(() => {
    if (!selected || qty <= 0) return selected?.avgCostPer1000 ?? 0;
    return calculateWeightedAvgCost(
      selected.balance,
      selected.avgCostPer1000,
      qty,
      purchaseCostPer1000
    );
  }, [selected, qty, purchaseCostPer1000]);

  const unitLabel = unitCostDisplayLabel(baseUnit);
  const unitPricePreview = toDisplayUnitCost(purchaseCostPer1000, baseUnit);
  const currentAvgDisplay = toDisplayUnitCost(selected?.avgCostPer1000 ?? 0, baseUnit);
  const projectedAvgDisplay = toDisplayUnitCost(previewNewAvg, baseUnit);
  const draftGrandTotal = useMemo(
    () => draftItems.reduce((sum, item) => sum + item.totalCost, 0),
    [draftItems]
  );

  const buildCurrentItem = (): DraftInvoiceItem | null => {
    if (!selected || qty <= 0 || totalCost <= 0) return null;
    return {
      draftId: `${selected.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ingredientId: selected.id,
      ingredientName: selected.name,
      baseUnit: selected.baseUnit,
      rawPackQty,
      purchaseUnit: purchaseUnit.trim() || selected.baseUnit,
      qty,
      totalCost,
    };
  };

  const handleAddToInvoice = () => {
    const built = buildCurrentItem();
    if (!built) {
      setResultMsg({
        type: 'err',
        text: 'Masukkan jumlah kemasan dan total harga beli yang valid terlebih dahulu.',
      });
      return;
    }
    setDraftItems((prev) => [...prev, built]);
    setTotalCostText('');
    setQtyText('1');
    setResultMsg(null);
  };

  const handleRemoveDraftItem = (draftId: string) => {
    setDraftItems((prev) => prev.filter((it) => it.draftId !== draftId));
  };

  const handleSubmitInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    // Allow seamless 1-item direct submit if the user filled the form without clicking "Tambah ke Nota"
    const currentFilled = buildCurrentItem();
    const itemsToSubmit =
      draftItems.length > 0
        ? currentFilled
          ? [...draftItems, currentFilled]
          : draftItems
        : currentFilled
          ? [currentFilled]
          : [];

    if (itemsToSubmit.length === 0) {
      setResultMsg({
        type: 'err',
        text: 'Tambahkan minimal 1 bahan baku beserta harga belinya sebelum menyimpan.',
      });
      return;
    }

    setSaving(true);
    setResultMsg(null);
    try {
      const baseInvoiceNote = invoiceNote.trim();
      const res = await api.createBatchPurchase({
        note: baseInvoiceNote || undefined,
        items: itemsToSubmit.map((item) => {
          const packNote = `${item.rawPackQty} ${item.purchaseUnit}`;
          const combinedNote = baseInvoiceNote
            ? `${baseInvoiceNote} (${packNote})`
            : `Beli ${packNote}`;
          return {
            ingredientId: item.ingredientId,
            qty: item.qty,
            totalCost: item.totalCost,
            note: combinedNote,
          };
        }),
      });
      await onRefresh();
      setDraftItems([]);
      setTotalCostText('');
      setQtyText('1');
      setInvoiceNote('');
      setResultMsg({
        type: 'ok',
        text: `Nota pembelian tersimpan! ${res.items.length} bahan diperbarui dengan total belanja ${formatRp(res.totalInvoiceCost)}.`,
      });
    } catch (err) {
      setResultMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan nota pembelian bahan.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (ingredients.length === 0) {
    return (
      <div className="admin-card p-10 text-center space-y-2">
        <Truck className="w-8 h-8 text-[#a0673f] mx-auto opacity-60" />
        <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
          Belum Ada Bahan Baku Terdaftar
        </h2>
        <p className="text-xs text-[#635347]">
          Tambahkan bahan baku terlebih dahulu di layar Bahan &amp; Stok sebelum mencatat pembelian.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="admin-hero p-5 sm:px-6">
        <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
          Pembelian Bahan &amp; Hitung Modal Bahan
        </div>
        <h1 className="mt-1 text-[clamp(22px,2.2vw,28px)] font-medium text-[#fbf1e6]">
          Catat nota pembelian &amp; perbarui{' '}
          <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
            modal rata-rata
          </em>
        </h1>
        <p className="mt-1 text-xs text-[#faecdc]/65 max-w-xl">
          Catat satu atau banyak bahan dalam satu nota belanja supplier. Sistem otomatis mengonversi
          kemasan beli ke satuan resep dan memperbarui modal rata-rata bahan.
        </p>
      </section>

      {resultMsg && (
        <FeedbackBanner
          tone={resultMsg.type === 'ok' ? 'success' : 'error'}
          message={resultMsg.text}
          onDismiss={() => setResultMsg(null)}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form onSubmit={handleSubmitInvoice} className="lg:col-span-7 admin-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Truck className="w-5 h-5 text-[#a0673f]" />
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
                Input Barang Masuk
              </h2>
            </div>
            {draftItems.length > 0 && (
              <span className="rounded-full bg-[#3a2619] text-[#f0cfa6] px-3 py-1 text-xs font-semibold tabular-nums">
                {draftItems.length} item di nota
              </span>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-[#635347] mb-1">
              Supplier / Nomor Faktur (Berlaku untuk Seluruh Nota)
            </label>
            <input
              type="text"
              value={invoiceNote}
              onChange={(e) => setInvoiceNote(e.target.value)}
              placeholder="Contoh: Nota #INV-204 · Toko Bahan Kopi Makmur"
              className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-sm outline-none focus:border-[#a0673f]"
            />
          </div>

          <div className="pt-2 border-t border-[#2a1d15]/10 space-y-4">
            <div>
              <label className="block text-[11px] font-semibold uppercase text-[#635347] mb-1">
                Pilih Bahan Baku
              </label>
              <select
                value={selected?.id ?? ''}
                onChange={(e) => setIngredientId(e.target.value)}
                className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-3 text-sm font-semibold outline-none"
              >
                {ingredients.map((ing) => (
                  <option key={ing.id} value={ing.id}>
                    {ing.name} (Sisa Stok: {formatNumber(ing.balance)} {ing.baseUnit})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2.5">
              <label className="block text-[11px] font-semibold uppercase text-[#635347]">
                Satuan Kemasan Beli
              </label>
              <div className="flex flex-wrap gap-1.5">
                {unitPresets.map((preset) => {
                  const active = selectedPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setSelectedPresetId(preset.id);
                        setPurchaseUnit(preset.unitName);
                        setConversionText(String(preset.factor));
                      }}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-[#3a2619] text-[#fbf1e6] shadow-sm'
                          : 'bg-white border border-[#2a1d15]/15 text-[#594336] hover:bg-[#fbf5ec]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPresetId('custom');
                    setPurchaseUnit('pack');
                    setConversionText(baseUnit === 'pcs' ? '10' : '1000');
                  }}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    isCustomUnit
                      ? 'bg-[#3a2619] text-[#fbf1e6] shadow-sm'
                      : 'bg-white border border-[#2a1d15]/15 text-[#594336] hover:bg-[#fbf5ec]'
                  }`}
                >
                  Kemasan Lain...
                </button>
              </div>

              {isCustomUnit && (
                <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[#fbf5ec] border border-[#2a1d15]/10 p-3">
                  <div>
                    <label className="block text-[10px] font-semibold uppercase text-[#635347] mb-1">
                      Nama Kemasan
                    </label>
                    <input
                      type="text"
                      value={purchaseUnit}
                      onChange={(e) => setPurchaseUnit(e.target.value)}
                      placeholder="Contoh: jerigen, dus, pack"
                      className="w-full rounded-xl bg-white border border-[#2a1d15]/15 px-3 py-2 text-xs font-semibold outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold uppercase text-[#635347] mb-1">
                      Isi per 1 {purchaseUnit || 'kemasan'} ({baseUnit})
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
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-[#635347] mb-1">
                  Jumlah Beli ({purchaseUnit || baseUnit})
                </label>
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={qtyText}
                  onChange={(e) => setQtyText(e.target.value)}
                  className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-sm font-bold tabular-nums outline-none"
                />
                <p className="mt-1 text-[11px] text-[#635347] tabular-nums">
                  Masuk stok:{' '}
                  <strong className="text-[#2a1d15]">
                    +{formatNumber(qty)} {baseUnit}
                  </strong>
                </p>
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase text-[#635347] mb-1">
                  Total Harga Item Ini (Rp)
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#635347]">
                    Rp
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatInputNumber(totalCostText)}
                    onChange={(e) => setTotalCostText(cleanDigits(e.target.value))}
                    placeholder="Contoh: 185.000"
                    className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 pl-10 pr-4 py-2.5 text-sm font-bold tabular-nums outline-none"
                  />
                </div>
                <p className="mt-1 text-[11px] text-[#635347] tabular-nums">
                  {totalCost > 0 && qty > 0 ? (
                    <>
                      Setara{' '}
                      <strong className="text-[#2a1d15]">
                        {formatRp(unitPricePreview)} / {unitLabel}
                      </strong>
                    </>
                  ) : (
                    'Isi total rupiah untuk bahan yang sedang dipilih'
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={handleAddToInvoice}
              disabled={qty <= 0 || totalCost <= 0}
              className="min-h-[44px] px-5 rounded-full border border-[#3a2619]/25 bg-white hover:bg-[#fbf5ec] text-[#3a2619] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah ke Daftar Nota</span>
            </button>

            <button
              type="submit"
              disabled={saving || (draftItems.length === 0 && (qty <= 0 || totalCost <= 0))}
              className="flex-1 min-h-[44px] px-5 rounded-full text-sm font-bold text-[#3b1a08] shadow-[0_8px_20px_-8px_rgba(201,134,74,0.85)] disabled:opacity-45 cursor-pointer"
              style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
            >
              {saving
                ? 'Menyimpan Nota...'
                : draftItems.length > 0
                  ? `Simpan Nota (${draftItems.length + (qty > 0 && totalCost > 0 ? 1 : 0)} Bahan)`
                  : 'Simpan Pembelian'}
            </button>
          </div>
        </form>

        <div className="lg:col-span-5 space-y-4">
          <div className="admin-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ReceiptText className="w-4 h-4 text-[#a0673f]" />
                <h2 className="font-display text-xl font-semibold text-[#2a1d15]">
                  Daftar Item Nota ({draftItems.length})
                </h2>
              </div>
              {draftItems.length > 0 && (
                <span className="text-sm font-bold text-[#2a1d15] tabular-nums">
                  {formatRp(draftGrandTotal)}
                </span>
              )}
            </div>

            {draftItems.length === 0 ? (
              <p className="text-xs text-[#635347] leading-relaxed">
                Untuk belanja banyak bahan dari satu faktur supplier, isi bahan di kiri lalu tekan{' '}
                <strong>Tambah ke Daftar Nota</strong>. Untuk 1 bahan saja, Anda bisa langsung
                menekan <strong>Simpan Pembelian</strong>.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {draftItems.map((item) => (
                  <div
                    key={item.draftId}
                    className="rounded-2xl bg-white/85 border border-[#2a1d15]/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#2a1d15] truncate">
                        {item.ingredientName}
                      </div>
                      <div className="text-[11px] text-[#635347] tabular-nums">
                        {item.rawPackQty} {item.purchaseUnit} (+{formatNumber(item.qty)}{' '}
                        {item.baseUnit})
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-bold text-[#2a1d15] tabular-nums">
                        {formatRp(item.totalCost)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveDraftItem(item.draftId)}
                        aria-label={`Hapus ${item.ingredientName} dari nota`}
                        className="p-1.5 rounded-full text-rose-700 hover:bg-rose-600/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="admin-card p-5 space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#2a1d15]">
              Pratinjau Dampak Modal ({selected?.name})
            </h2>

            {selected && (
              <div className="space-y-2.5 text-xs">
                <div className="rounded-2xl bg-white/75 border border-[#2a1d15]/10 p-3.5 flex justify-between">
                  <span className="text-[#635347]">Sisa Stok Saat Ini</span>
                  <span className="font-bold tabular-nums">
                    {formatNumber(selected.balance)} {selected.baseUnit}
                  </span>
                </div>
                <div className="rounded-2xl bg-white/75 border border-[#2a1d15]/10 p-3.5 flex justify-between">
                  <span className="text-[#635347]">Stok Setelah Pembelian</span>
                  <span className="font-bold text-[#163B28] tabular-nums">
                    {formatNumber(selected.balance + qty)} {selected.baseUnit}
                  </span>
                </div>
                <div className="rounded-2xl bg-white/75 border border-[#2a1d15]/10 p-3.5 flex justify-between">
                  <span className="text-[#635347]">Modal Lama (per {unitLabel})</span>
                  <span className="font-semibold tabular-nums">{formatRp(currentAvgDisplay)}</span>
                </div>
                <div className="rounded-2xl bg-[#3a2619] text-[#fbf1e6] p-4 flex justify-between items-center">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-[#e3bd8f] font-semibold">
                      Proyeksi Modal Baru
                    </div>
                    <div className="text-[11px] text-[#faecdc]/70">
                      Rata-rata tertimbang per {unitLabel}
                    </div>
                  </div>
                  <div className="text-xl font-bold text-[#f0cfa6] tabular-nums">
                    {formatRp(projectedAvgDisplay)}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
