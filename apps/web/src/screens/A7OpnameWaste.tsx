import { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, Flame } from 'lucide-react';
import { api, formatNumber, formatRp, type ApiIngredient } from '../lib/api.js';
import { FeedbackBanner } from '../components/FeedbackBanner.js';

interface A7OpnameWasteProps {
  ingredients: ApiIngredient[];
  onRefresh: () => Promise<void>;
}

export function A7OpnameWaste({ ingredients, onRefresh }: A7OpnameWasteProps) {
  const [tab, setTab] = useState<'opname' | 'waste'>('opname');

  // Store ONLY rows explicitly edited by the user so live cashier SSE stock sales never
  // create false positive variances on untouched ingredients.
  const [editedPhysicalMap, setEditedPhysicalMap] = useState<Record<string, string>>({});
  const [opnameNote, setOpnameNote] = useState('');
  const [confirmOpnameOpen, setConfirmOpnameOpen] = useState(false);

  // Waste state
  const [ingredientId, setIngredientId] = useState(ingredients[0]?.id ?? '');
  const [wasteQtyText, setWasteQtyText] = useState('');
  const [wasteNote, setWasteNote] = useState('');

  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!ingredientId && ingredients[0]) {
      setIngredientId(ingredients[0].id);
    }
  }, [ingredients, ingredientId]);

  const selectedWasteIng = ingredients.find((i) => i.id === ingredientId) ?? ingredients[0];

  const changedCounts = useMemo(() => {
    return ingredients.flatMap((ing) => {
      const raw = editedPhysicalMap[ing.id];
      if (raw === undefined || raw.trim() === '') return [];
      const parsed = Number.parseFloat(raw);
      if (!Number.isFinite(parsed) || parsed < 0) return [];
      const delta = Math.round((parsed - ing.balance) * 1000) / 1000;
      if (Math.abs(delta) <= 0.0001) return [];
      const estimatedValue = Math.round((delta * ing.avgCostPer1000) / 1000);
      return [{ ing, physicalQty: parsed, delta, estimatedValue }];
    });
  }, [ingredients, editedPhysicalMap]);

  const totalEstimatedVarianceValue = useMemo(
    () => changedCounts.reduce((sum, row) => sum + row.estimatedValue, 0),
    [changedCounts]
  );

  const handleOpenConfirmOpname = (e: React.FormEvent) => {
    e.preventDefault();
    if (changedCounts.length === 0) {
      setToast({
        type: 'err',
        text: 'Isi angka pada kolom Hitung Fisik untuk bahan yang memiliki selisih terlebih dahulu.',
      });
      return;
    }
    setToast(null);
    setConfirmOpnameOpen(true);
  };

  const executeBatchOpname = async () => {
    if (changedCounts.length === 0 || saving) return;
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
      setConfirmOpnameOpen(false);
      setOpnameNote('');
      setEditedPhysicalMap({});
      setToast({
        type: 'ok',
        text: `Stok opname selesai! ${res.adjustments.length} bahan berhasil disesuaikan.`,
      });
      await onRefresh();
    } catch (err) {
      setConfirmOpnameOpen(false);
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
            Stok Opname &amp; Catatan Bahan Rusak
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
        <FeedbackBanner
          tone={toast.type === 'ok' ? 'success' : 'error'}
          message={toast.text}
          onDismiss={() => setToast(null)}
        />
      )}

      {tab === 'opname' ? (
        <form onSubmit={handleOpenConfirmOpname} className="admin-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
                Tabel Hitung Fisik Persediaan
              </h2>
              <p className="text-xs text-[#635347]">
                Ketik jumlah fisik hanya pada bahan yang berbeda dari stok sistem. Baris kosong
                tidak akan diubah sehingga aman meski kasir sedang bertransaksi.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {Object.keys(editedPhysicalMap).length > 0 && (
                <button
                  type="button"
                  onClick={() => setEditedPhysicalMap({})}
                  className="rounded-full border border-[#2a1d15]/15 bg-white px-3 py-1 text-xs font-semibold text-[#594336] hover:bg-[#fbf5ec] cursor-pointer"
                >
                  Reset Input
                </button>
              )}
              <span className="rounded-full bg-[#3a2619] text-[#f0cfa6] px-3 py-1 text-xs font-semibold tabular-nums">
                {changedCounts.length} bahan berubah
              </span>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[380px] border border-[#2a1d15]/10 rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#fbf5ec] text-[#635347] border-b border-[#2a1d15]/10 sticky top-0">
                <tr>
                  <th className="px-4 py-2.5">Bahan Baku</th>
                  <th className="px-4 py-2.5 text-right">Stok Sistem</th>
                  <th className="px-4 py-2.5 text-right">Hitung Fisik</th>
                  <th className="px-4 py-2.5 text-right">Selisih &amp; Nilai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2a1d15]/8">
                {ingredients.map((ing) => {
                  const raw = editedPhysicalMap[ing.id] ?? '';
                  const hasInput = raw.trim() !== '';
                  const parsed = hasInput ? Number.parseFloat(raw) : Number.NaN;
                  const valid = hasInput && Number.isFinite(parsed) && parsed >= 0;
                  const delta = valid ? Math.round((parsed - ing.balance) * 1000) / 1000 : 0;
                  const estRp = valid ? Math.round((delta * ing.avgCostPer1000) / 1000) : 0;
                  return (
                    <tr
                      key={ing.id}
                      className={valid && Math.abs(delta) > 0.0001 ? 'bg-amber-50/70' : ''}
                    >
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
                            value={raw}
                            placeholder={String(Math.max(0, Math.round(ing.balance * 100) / 100))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.preventDefault();
                            }}
                            onChange={(e) =>
                              setEditedPhysicalMap((prev) => ({ ...prev, [ing.id]: e.target.value }))
                            }
                            aria-label={`Hitung fisik ${ing.name}`}
                            className="w-28 rounded-xl bg-white border border-[#2a1d15]/15 px-2.5 py-1.5 text-right text-xs font-bold tabular-nums focus:border-[#a0673f] focus:ring-2 focus:ring-[#a0673f]/25 outline-none"
                          />
                          <span className="text-[11px] text-[#635347] w-7 text-left">
                            {ing.baseUnit}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                        {valid && Math.abs(delta) > 0.0001 ? (
                          <div>
                            <span className={delta < 0 ? 'text-rose-700' : 'text-amber-800'}>
                              {delta > 0 ? `+${formatNumber(delta)}` : formatNumber(delta)}{' '}
                              {ing.baseUnit} ({delta < 0 ? 'Kurang' : 'Lebih'})
                            </span>
                            <div className="text-[10px] font-medium text-[#635347]">
                              Est. {estRp > 0 ? '+' : ''}
                              {formatRp(estRp)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#8a786b] font-normal">Tidak berubah</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="flex-1">
              <label className="block text-[11px] font-semibold uppercase text-[#635347] mb-1">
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
                : `Tinjau & Simpan (${changedCounts.length} Bahan)`}
            </button>
          </div>

          {confirmOpnameOpen && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
            >
              <div className="w-full max-w-lg rounded-3xl bg-[#fbf7f1] border border-[#2a1d15]/15 p-6 shadow-2xl space-y-4">
                <div>
                  <h3 className="font-display text-2xl font-semibold text-[#2a1d15]">
                    Konfirmasi Penyesuaian Stok
                  </h3>
                  <p className="text-xs text-[#635347] mt-1">
                    Periksa ringkasan selisih sebelum disimpan ke kartu stok.
                  </p>
                </div>
                <div className="max-h-60 overflow-y-auto divide-y divide-[#2a1d15]/10 rounded-2xl border border-[#2a1d15]/10 bg-white">
                  {changedCounts.map((row) => (
                    <div
                      key={row.ing.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-[#2a1d15]">{row.ing.name}</div>
                        <div className="text-[11px] text-[#635347] tabular-nums">
                          Sistem {formatNumber(row.ing.balance)} -&gt; Fisik{' '}
                          {formatNumber(row.physicalQty)} {row.ing.baseUnit}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div
                          className={`font-bold ${row.delta < 0 ? 'text-rose-700' : 'text-amber-800'}`}
                        >
                          {row.delta > 0 ? '+' : ''}
                          {formatNumber(row.delta)} {row.ing.baseUnit}
                        </div>
                        <div className="text-[11px] text-[#635347]">
                          {row.estimatedValue > 0 ? '+' : ''}
                          {formatRp(row.estimatedValue)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between rounded-2xl bg-[#3a2619]/6 px-4 py-2.5 text-xs">
                  <span className="font-semibold text-[#594336]">Estimasi Nilai Selisih Total</span>
                  <span
                    className={`font-bold tabular-nums ${
                      totalEstimatedVarianceValue < 0 ? 'text-rose-700' : 'text-[#163B28]'
                    }`}
                  >
                    {totalEstimatedVarianceValue > 0 ? '+' : ''}
                    {formatRp(totalEstimatedVarianceValue)}
                  </span>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setConfirmOpnameOpen(false)}
                    className="rounded-full border border-[#2a1d15]/15 px-4 py-2 text-xs font-semibold text-[#594336] cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void executeBatchOpname()}
                    className="rounded-full bg-[#3a2619] text-[#fbf1e6] px-5 py-2 text-xs font-bold disabled:opacity-50 cursor-pointer"
                  >
                    {saving ? 'Menyimpan...' : 'Ya, Simpan Penyesuaian'}
                  </button>
                </div>
              </div>
            </div>
          )}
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
