import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  ChefHat,
  Minus,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { calculateMarginPercent, calculateRecipeHpp } from '@coffee-and-cue/shared';
import {
  api,
  formatNumber,
  formatRp,
  toDisplayUnitCost,
  unitCostDisplayLabel,
  type ApiIngredient,
  type ApiMenuItem,
} from '../lib/api.js';
import { CurrencyInput } from '../components/CurrencyInput.js';
import { FeedbackBanner } from '../components/FeedbackBanner.js';

interface A4RecipeEditorProps {
  menus: ApiMenuItem[];
  ingredients: ApiIngredient[];
  initialMenuId?: string;
  onRefresh: () => Promise<void>;
}

const EASE_RISE = [0.2, 0.8, 0.2, 1] as const;

export function A4RecipeEditor({
  menus,
  ingredients,
  initialMenuId,
  onRefresh,
}: A4RecipeEditorProps) {
  const [selectedMenuId, setSelectedMenuId] = useState<string>(
    initialMenuId ?? menus[0]?.id ?? ''
  );
  const [sortByMargin, setSortByMargin] = useState(false);
  const [draftLines, setDraftLines] = useState<Array<{ ingredientId: string; qty: number }>>([]);
  const [qtyTexts, setQtyTexts] = useState<Record<string, string>>({});
  const [draftPrice, setDraftPrice] = useState<number>(0);
  const [pendingSwitchMenuId, setPendingSwitchMenuId] = useState<string | null>(null);
  const [newIngredientId, setNewIngredientId] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [undoRemovedLine, setUndoRemovedLine] = useState<{
    ingredientId: string;
    qty: number;
    name: string;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const ingredientMap = useMemo(
    () => new Map(ingredients.map((i) => [i.id, i])),
    [ingredients]
  );

  const sortedMenus = useMemo(() => {
    const list = [...menus];
    return sortByMargin ? list.sort((a, b) => a.marginPercent - b.marginPercent) : list;
  }, [menus, sortByMargin]);

  const currentMenu = useMemo(
    () => menus.find((m) => m.id === selectedMenuId) ?? menus[0],
    [menus, selectedMenuId]
  );

  useEffect(() => {
    if (!currentMenu) return;
    setSelectedMenuId(currentMenu.id);
    const nextLines = currentMenu.recipeLines.map((rl) => ({
      ingredientId: rl.ingredientId,
      qty: rl.qty,
    }));
    setDraftLines(nextLines);
    setQtyTexts(Object.fromEntries(nextLines.map((l) => [l.ingredientId, String(l.qty)])));
    setDraftPrice(currentMenu.price);
    setPendingSwitchMenuId(null);
  }, [currentMenu?.id]);

  const isDirty = useMemo(() => {
    if (!currentMenu) return false;
    if (draftPrice !== currentMenu.price) return true;
    if (draftLines.length !== currentMenu.recipeLines.length) return true;
    return draftLines.some((dl, idx) => {
      const orig = currentMenu.recipeLines[idx];
      return !orig || orig.ingredientId !== dl.ingredientId || Math.abs(orig.qty - dl.qty) > 0.0001;
    });
  }, [currentMenu, draftPrice, draftLines]);

  const requestSelectMenu = (nextId: string) => {
    if (nextId === currentMenu?.id) return;
    if (isDirty) {
      setPendingSwitchMenuId(nextId);
      return;
    }
    setSelectedMenuId(nextId);
  };

  const liveHpp = useMemo(
    () =>
      calculateRecipeHpp(
        draftLines.map((l) => ({
          qty: l.qty,
          avgCostPer1000: ingredientMap.get(l.ingredientId)?.avgCostPer1000 ?? 0,
        }))
      ),
    [draftLines, ingredientMap]
  );

  const liveMarginPct = useMemo(
    () => calculateMarginPercent(draftPrice, liveHpp),
    [draftPrice, liveHpp]
  );

  const availableToAdd = useMemo(
    () => ingredients.filter((ing) => !draftLines.some((l) => l.ingredientId === ing.id)),
    [ingredients, draftLines]
  );

  if (!currentMenu) {
    return (
      <div className="admin-card p-10 text-center text-sm text-[#5e4d41]">
        Belum ada menu tersedia. Tambahkan menu di tab Daftar Menu terlebih dahulu.
      </div>
    );
  }

  const grossProfit = draftPrice - liveHpp;
  const marginStatus =
    liveMarginPct >= 65
      ? {
          label: 'Margin Sehat',
          cls: 'bg-[#163B28]/14 text-[#163B28]',
          bar: 'linear-gradient(90deg, #286847, #5EB585)',
        }
      : liveMarginPct >= 52
        ? {
            label: 'Perlu Dipantau',
            cls: 'bg-[#a0673f]/16 text-[#7a4a2b]',
            bar: 'linear-gradient(90deg, #c9864a, #e3bd8f)',
          }
        : {
            label: 'Margin Tipis',
            cls: 'bg-rose-600/14 text-rose-700',
            bar: 'linear-gradient(90deg, #be123c, #f43f5e)',
          };

  const handleAddIngredient = () => {
    const targetId = newIngredientId || availableToAdd[0]?.id;
    if (!targetId) return;
    const ing = ingredientMap.get(targetId);
    const defaultQty = ing?.baseUnit === 'pcs' ? 1 : 20;
    setDraftLines((prev) => [...prev, { ingredientId: targetId, qty: defaultQty }]);
    setQtyTexts((prev) => ({ ...prev, [targetId]: String(defaultQty) }));
    setNewIngredientId('');
  };

  const handleSave = async (switchAfterToId?: string) => {
    setSaving(true);
    try {
      if (draftPrice !== currentMenu.price) {
        await api.updateMenuItem(currentMenu.id, {
          price: draftPrice,
          version: currentMenu.version,
        });
      }
      await api.putMenuRecipe(currentMenu.id, draftLines);
      await onRefresh();
      setToast({
        tone: 'success',
        text: `Resep & harga jual ${currentMenu.name} berhasil disimpan.`,
      });
      window.setTimeout(() => setToast(null), 3200);
      if (switchAfterToId) {
        setPendingSwitchMenuId(null);
        setSelectedMenuId(switchAfterToId);
      }
    } catch (err) {
      setToast({
        tone: 'error',
        text: err instanceof Error ? `Gagal menyimpan: ${err.message}` : 'Gagal menyimpan resep.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <motion.section
        initial={{ opacity: 0, y: 18, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.5, ease: EASE_RISE }}
        className="admin-hero relative overflow-hidden p-5 sm:px-6 flex flex-col lg:flex-row justify-between gap-4"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-14 -top-20 w-64 h-64 rounded-full"
          style={{
            background: 'radial-gradient(circle, rgba(227,189,143,0.22), transparent 70%)',
          }}
        />
        <div className="relative z-10 space-y-1.5">
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            Editor Resep &amp; Modal Sajian (HPP)
          </div>
          <h1 className="text-[clamp(22px,2.3vw,30px)] font-medium tracking-[-0.02em] leading-[1.12] text-[#fbf1e6]">
            Presisi resep &amp;{' '}
            <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
              margin
            </em>{' '}
            setiap sajian
          </h1>
          <p className="text-xs text-[#faecdc]/65 max-w-lg leading-relaxed">
            Setiap perubahan gramasi bahan atau harga jual langsung menghitung ulang HPP tertimbang
            dan langsung terbarui otomatis di layar kasir.
          </p>
        </div>

        <div className="relative z-10 flex items-center lg:items-end gap-2 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="min-h-[42px] px-5 rounded-full text-xs font-semibold text-[#3b1a08] inline-flex items-center gap-1.5 shadow-[0_8px_20px_-8px_rgba(201,134,74,0.85)] hover:-translate-y-0.5 active:scale-95 transition-transform disabled:opacity-50 cursor-pointer"
            style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Menyimpan...' : isDirty ? 'Simpan Perubahan' : 'Simpan Resep'}</span>
          </button>
        </div>
      </motion.section>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
          >
            <FeedbackBanner
              tone={toast.tone}
              message={toast.text}
              onDismiss={() => setToast(null)}
            />
          </motion.div>
        )}
        {pendingSwitchMenuId && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            role="alert"
            className="px-4 py-3 rounded-2xl bg-amber-500/15 border border-amber-600/35 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2.5"
          >
            <span className="font-semibold">
              Ada perubahan resep atau harga pada <strong>{currentMenu.name}</strong> yang belum
              disimpan.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave(pendingSwitchMenuId)}
                className="rounded-full bg-[#3a2619] text-[#fbf1e6] px-3.5 py-1.5 font-semibold cursor-pointer disabled:opacity-50"
              >
                Simpan &amp; Pindah
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingSwitchMenuId;
                  setPendingSwitchMenuId(null);
                  setSelectedMenuId(target);
                }}
                className="rounded-full bg-rose-600/15 text-rose-800 px-3.5 py-1.5 font-semibold cursor-pointer"
              >
                Buang Perubahan
              </button>
              <button
                type="button"
                onClick={() => setPendingSwitchMenuId(null)}
                className="rounded-full bg-white/80 text-[#5e4d41] px-3 py-1.5 font-semibold cursor-pointer"
              >
                Batal
              </button>
            </div>
          </motion.div>
        )}
        {undoRemovedLine && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="px-4 py-2.5 rounded-2xl bg-[#3a2619] text-[#fbf1e6] text-xs font-semibold flex items-center justify-between gap-3"
          >
            <span>
              <strong>{undoRemovedLine.name}</strong> dihapus dari draf resep (belum disimpan).
            </span>
            <button
              type="button"
              onClick={() => {
                const restore = undoRemovedLine;
                setDraftLines((prev) =>
                  prev.some((l) => l.ingredientId === restore.ingredientId)
                    ? prev
                    : [...prev, { ingredientId: restore.ingredientId, qty: restore.qty }]
                );
                setUndoRemovedLine(null);
                if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
              }}
              className="inline-flex items-center gap-1 rounded-full bg-[#D9A66C] text-[#1A100A] px-3.5 py-1 font-bold cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Urungkan</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 4 Live KPI Cards (1:1 ui-prototype-v2) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <section className="admin-card admin-card-hov p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-[#5e4d41]">
            <span>Harga Jual</span>
            <span className="text-[11px] font-semibold text-[#a0673f]">Atur cepat</span>
          </div>
          <div className="flex items-center justify-between gap-2 my-2">
            <div className="flex items-baseline gap-1 min-w-0">
              <span className="text-sm font-semibold text-[#5e4d41]">Rp</span>
              <CurrencyInput
                ariaLabel="Harga jual langsung"
                value={String(draftPrice)}
                onValueChange={(digits) => {
                  setDraftPrice(Math.max(0, Number.parseInt(digits || '0', 10) || 0));
                }}
                className="w-32 bg-transparent text-2xl font-semibold tracking-tight text-[#2a1d15] tabular-nums border-b border-transparent focus-visible:border-[#8a532c]"
              />
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label="Kurangi harga Rp1.000"
                onClick={() => setDraftPrice((p) => Math.max(0, p - 1000))}
                className="w-8 h-8 rounded-full bg-[#2a1d15]/6 hover:bg-[#2a1d15]/12 grid place-items-center text-[#2a1d15] cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Tambah harga Rp1.000"
                onClick={() => setDraftPrice((p) => p + 1000)}
                className="w-8 h-8 rounded-full bg-[#2a1d15]/6 hover:bg-[#2a1d15]/12 grid place-items-center text-[#2a1d15] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="text-[11px] text-[#5e4d41]">{currentMenu.category}</div>
        </section>

        <section className="admin-card admin-card-hov p-4 flex flex-col justify-between">
          <div className="text-xs text-[#5e4d41]">HPP Otomatis (Resep)</div>
          <div className="text-2xl font-semibold tracking-tight text-[#2a1d15] tabular-nums my-2">
            {formatRp(liveHpp)}
          </div>
          <div className="text-[11px] text-[#5e4d41]">{draftLines.length} komponen bahan aktif</div>
        </section>

        <section className="admin-card admin-card-hov p-4 flex flex-col justify-between">
          <div className="text-xs text-[#5e4d41]">Laba Kotor / Porsi</div>
          <div className="text-2xl font-semibold tracking-tight text-[#163B28] tabular-nums my-2">
            {formatRp(grossProfit)}
          </div>
          <div className="text-[11px] text-[#5e4d41]">Sebelum service &amp; PBJT</div>
        </section>

        <section className="admin-card admin-card-hov p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-[#5e4d41]">
            <span>Margin Kontribusi</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${marginStatus.cls}`}>
              {marginStatus.label}
            </span>
          </div>
          <div className="text-2xl font-semibold tracking-tight text-[#2a1d15] tabular-nums my-1.5">
            {liveMarginPct.toFixed(1)}%
          </div>
          <div className="h-2 rounded-full bg-[#2a1d15]/8 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${Math.max(4, Math.min(100, liveMarginPct))}%`,
                background: marginStatus.bar,
              }}
            />
          </div>
        </section>
      </div>

      {/* Main Split: Left Menu Selector, Right Live Recipe Lines */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <aside className="lg:col-span-4 admin-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold text-[#2a1d15]">Daftar Menu</h2>
            <button
              type="button"
              onClick={() => setSortByMargin((s) => !s)}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                sortByMargin ? 'bg-[#3a2619] text-[#f0cfa6]' : 'bg-[#2a1d15]/6 text-[#594336]'
              }`}
            >
              <TrendingUp className="w-3 h-3" />
              <span>{sortByMargin ? 'Margin Terendah' : 'Urut Default'}</span>
            </button>
          </div>

          <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
            {sortedMenus.map((m) => {
              const active = m.id === currentMenu.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => requestSelectMenu(m.id)}
                  className={`w-full rounded-2xl p-3 text-left transition cursor-pointer ${
                    active
                      ? 'bg-[#3a2619] text-[#fbf1e6] shadow-md'
                      : 'bg-white/60 hover:bg-white/90 text-[#2a1d15] border border-[#2a1d15]/6'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm truncate">{m.name}</span>
                    {m.recipeLines.length === 0 ? (
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                          active
                            ? 'bg-amber-400/20 text-[#f0cfa6]'
                            : 'bg-amber-500/18 text-amber-900'
                        }`}
                      >
                        Belum diatur
                      </span>
                    ) : (
                      <span
                        className={`text-xs font-bold tabular-nums ${
                          active ? 'text-[#f0cfa6]' : 'text-[#163B28]'
                        }`}
                      >
                        {m.marginPercent.toFixed(0)}%
                      </span>
                    )}
                  </div>
                  <div
                    className={`mt-1 flex justify-between text-[11px] tabular-nums ${
                      active ? 'text-[#faecdc]/70' : 'text-[#5e4d41]'
                    }`}
                  >
                    <span>Jual {formatRp(m.price)}</span>
                    <span>HPP {formatRp(m.hpp)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        <section className="lg:col-span-8 admin-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ChefHat className="w-5 h-5 text-[#a0673f]" />
              <h2 className="font-display text-2xl font-semibold text-[#2a1d15]">
                Komposisi Resep · {currentMenu.name}
              </h2>
            </div>
          </div>

          <div className="space-y-2.5">
            {draftLines.length === 0 ? (
              <div className="rounded-2xl bg-white/60 p-8 text-center text-xs text-[#5e4d41]">
                Belum ada bahan di resep ini. Tambahkan bahan baku di bawah.
              </div>
            ) : (
              draftLines.map((line) => {
                const ing = ingredientMap.get(line.ingredientId);
                const lineCost = Math.round((line.qty * (ing?.avgCostPer1000 ?? 0)) / 1000);
                return (
                  <div
                    key={line.ingredientId}
                    className="rounded-2xl bg-white/70 border border-[#2a1d15]/8 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#2a1d15]">
                        {ing?.name ?? line.ingredientId}
                      </div>
                      <div className="text-[11px] text-[#5e4d41] tabular-nums">
                        Modal rata-rata{' '}
                        {formatRp(toDisplayUnitCost(ing?.avgCostPer1000 ?? 0, ing?.baseUnit))} /{' '}
                        {unitCostDisplayLabel(ing?.baseUnit)}
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const nextVal = Math.max(0.5, Math.round((line.qty - 1) * 10) / 10);
                            setDraftLines((prev) =>
                              prev.map((l) =>
                                l.ingredientId === line.ingredientId ? { ...l, qty: nextVal } : l
                              )
                            );
                            setQtyTexts((prev) => ({
                              ...prev,
                              [line.ingredientId]: String(nextVal),
                            }));
                          }}
                          className="w-8 h-8 rounded-full bg-[#2a1d15]/8 hover:bg-[#2a1d15]/14 grid place-items-center cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Takaran ${ing?.name ?? 'bahan'}`}
                          value={qtyTexts[line.ingredientId] ?? String(line.qty)}
                          onChange={(e) => {
                            const raw = e.target.value.replace(',', '.');
                            if (!/^\d*\.?\d*$/.test(raw)) return;
                            setQtyTexts((prev) => ({ ...prev, [line.ingredientId]: raw }));
                            const parsed = Number.parseFloat(raw);
                            if (Number.isFinite(parsed) && parsed > 0) {
                              setDraftLines((prev) =>
                                prev.map((l) =>
                                  l.ingredientId === line.ingredientId ? { ...l, qty: parsed } : l
                                )
                              );
                            }
                          }}
                          onBlur={() => {
                            const raw = qtyTexts[line.ingredientId] ?? '';
                            const parsed = Number.parseFloat(raw);
                            const safe = Number.isFinite(parsed) && parsed >= 0.1 ? parsed : 0.5;
                            setDraftLines((prev) =>
                              prev.map((l) =>
                                l.ingredientId === line.ingredientId ? { ...l, qty: safe } : l
                              )
                            );
                            setQtyTexts((prev) => ({
                              ...prev,
                              [line.ingredientId]: String(safe),
                            }));
                          }}
                          className="w-16 rounded-xl bg-white border border-[#2a1d15]/15 py-1 text-center text-xs font-bold tabular-nums"
                        />
                        <span className="text-xs text-[#5e4d41] w-7">{ing?.baseUnit}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const nextVal = Math.round((line.qty + 1) * 10) / 10;
                            setDraftLines((prev) =>
                              prev.map((l) =>
                                l.ingredientId === line.ingredientId ? { ...l, qty: nextVal } : l
                              )
                            );
                            setQtyTexts((prev) => ({
                              ...prev,
                              [line.ingredientId]: String(nextVal),
                            }));
                          }}
                          className="w-8 h-8 rounded-full bg-[#D9A66C] text-[#1A100A] grid place-items-center cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="w-24 text-right text-xs font-bold tabular-nums text-[#2a1d15]">
                        {formatRp(lineCost)}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (confirmRemoveId !== line.ingredientId) {
                            setConfirmRemoveId(line.ingredientId);
                            window.setTimeout(() => {
                              setConfirmRemoveId((curr) =>
                                curr === line.ingredientId ? null : curr
                              );
                            }, 4000);
                            return;
                          }
                          setConfirmRemoveId(null);
                          setUndoRemovedLine({
                            ingredientId: line.ingredientId,
                            qty: line.qty,
                            name: ing?.name ?? line.ingredientId,
                          });
                          if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
                          undoTimerRef.current = window.setTimeout(() => setUndoRemovedLine(null), 5000);
                          setDraftLines((prev) =>
                            prev.filter((l) => l.ingredientId !== line.ingredientId)
                          );
                        }}
                        aria-label={confirmRemoveId === line.ingredientId ? 'Konfirmasi hapus bahan' : 'Hapus bahan'}
                        className={`rounded-full inline-flex items-center justify-center gap-1 transition cursor-pointer ${
                          confirmRemoveId === line.ingredientId
                            ? 'bg-rose-600 text-white px-3 py-1 text-[11px] font-bold shadow-sm'
                            : 'w-8 h-8 text-rose-600 hover:bg-rose-100'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {confirmRemoveId === line.ingredientId && <span>Yakin?</span>}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {availableToAdd.length > 0 && (
            <div className="pt-3 border-t border-[#2a1d15]/10 flex flex-wrap gap-2">
              <select
                value={newIngredientId || availableToAdd[0]?.id}
                onChange={(e) => setNewIngredientId(e.target.value)}
                className="flex-1 min-w-[200px] rounded-full bg-white/90 border border-[#2a1d15]/15 px-4 py-2 text-xs font-medium"
              >
                {availableToAdd.map((ing) => (
                  <option key={ing.id} value={ing.id}>
                    {ing.name} ({formatNumber(ing.balance)} {ing.baseUnit} ·{' '}
                    {formatRp(toDisplayUnitCost(ing.avgCostPer1000, ing.baseUnit))}/
                    {unitCostDisplayLabel(ing.baseUnit)})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddIngredient}
                className="rounded-full bg-[#3a2619] text-[#fbf1e6] px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#e3bd8f]" />
                <span>Tambah Bahan</span>
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
