import { useState } from 'react';
import { CheckCircle2, ClipboardCheck, Flame } from 'lucide-react';
import { api, formatNumber, type ApiIngredient } from '../lib/api.js';

interface A7OpnameWasteProps {
  ingredients: ApiIngredient[];
  onRefresh: () => Promise<void>;
}

export function A7OpnameWaste({ ingredients, onRefresh }: A7OpnameWasteProps) {
  const [tab, setTab] = useState<'opname' | 'waste'>('opname');
  const [ingredientId, setIngredientId] = useState(ingredients[0]?.id ?? '');
  const [qtyText, setQtyText] = useState('0');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const selected = ingredients.find((i) => i.id === ingredientId) ?? ingredients[0];
  const numericQty = Math.max(0, Number.parseFloat(qtyText) || 0);
  const opnameDelta = selected ? numericQty - selected.balance : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    setToast(null);
    try {
      if (tab === 'opname') {
        const res = await api.createOpname({
          ingredientId: selected.id,
          countedQty: numericQty,
          note: note.trim() || 'Stok opname fisik',
        });
        setToast(
          `Stok opname ${selected.name} tercatat (selisih ${res.delta >= 0 ? '+' : ''}${formatNumber(res.delta)} ${selected.baseUnit}).`
        );
      } else {
        if (!note.trim() || numericQty <= 0) return;
        const res = await api.createWaste({
          ingredientId: selected.id,
          qty: numericQty,
          note: note.trim(),
        });
        setToast(
          `Waste ${selected.name} (-${formatNumber(numericQty)} ${selected.baseUnit}) tercatat. Saldo baru: ${formatNumber(res.newBalance)} ${selected.baseUnit}.`
        );
      }
      setNote('');
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="admin-hero p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            A7 · Stok Opname &amp; Pencatatan Waste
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
            onClick={() => setTab('opname')}
            className={`rounded-full px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'opname' ? 'bg-[#D9A66C] text-[#1A100A]' : 'text-[#faecdc]/75'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>Stok Opname</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('waste')}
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
        <div className="rounded-2xl bg-[#163B28] text-[#F5ECE2] px-4 py-3 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#5EB585] shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="admin-card max-w-2xl p-6 space-y-4">
        <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
          {tab === 'opname' ? 'Input Hasil Hitung Fisik' : 'Catat Bahan Rusak / Tumpah (Waste)'}
        </h2>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
            Bahan Baku
          </label>
          <select
            value={selected?.id ?? ''}
            onChange={(e) => {
              const id = e.target.value;
              setIngredientId(id);
              const found = ingredients.find((i) => i.id === id);
              if (tab === 'opname' && found) setQtyText(String(Math.max(0, Math.round(found.balance))));
            }}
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
            {tab === 'opname'
              ? `Jumlah Fisik Terhitung (${selected?.baseUnit ?? ''})`
              : `Jumlah Waste (${selected?.baseUnit ?? ''})`}
          </label>
          <input
            type="number"
            min={0}
            step="any"
            value={qtyText}
            onChange={(e) => setQtyText(e.target.value)}
            className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-sm font-bold tabular-nums outline-none"
          />
          {tab === 'opname' && selected && (
            <div className="mt-2 text-xs font-semibold tabular-nums text-[#594336]">
              Selisih penyesuaian:{' '}
              <span className={opnameDelta < 0 ? 'text-rose-700' : 'text-[#163B28]'}>
                {opnameDelta >= 0 ? '+' : ''}
                {formatNumber(opnameDelta)} {selected.baseUnit}
              </span>
            </div>
          )}
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#8a786b] mb-1">
            {tab === 'waste' ? 'Alasan Waste (Wajib)' : 'Catatan Opname (Opsional)'}
          </label>
          <input
            type="text"
            required={tab === 'waste'}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              tab === 'waste'
                ? 'Contoh: Susu kedaluwarsa / tumpah saat steaming'
                : 'Contoh: Opname rutin akhir shift malam'
            }
            className="w-full rounded-2xl bg-white border border-[#2a1d15]/15 px-4 py-2.5 text-xs outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={saving || !selected}
          className="w-full min-h-[46px] rounded-full text-xs font-bold text-[#3b1a08] shadow-md disabled:opacity-50 cursor-pointer"
          style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
        >
          {saving ? 'Menyimpan...' : tab === 'opname' ? 'Simpan Penyesuaian Opname' : 'Catat Waste'}
        </button>
      </form>
    </div>
  );
}
