import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Plus,
  Minus,
  Trash2,
  Sparkles,
  CheckCircle2,
  RotateCcw,
  ArrowRight,
  TrendingUp,
  AlertTriangle,
} from 'lucide-react';
import {
  DEMO_INGREDIENTS,
  DEMO_MENU_ITEMS,
  INITIAL_RECIPES,
  type RecipeLine,
} from '../data/demoData';
import {
  calculateMarginPercent,
  calculateRecipeHpp,
  formatNumber,
  formatRp,
} from '../lib/engine';
import {
  AnimatedPercent,
  AnimatedRupiah,
  SPRING_SNAPPY,
} from '../components/MotionPrimitives';

interface A4RecipeEditorProps {
  selectedMenuId: string;
  onSelectMenu: (menuId: string) => void;
  recipes: Record<string, RecipeLine[]>;
  menuPrices: Record<string, number>;
  onUpdateRecipe: (menuId: string, lines: RecipeLine[]) => void;
  onUpdateMenuPrice: (menuId: string, price: number) => void;
  onBackToDashboard: () => void;
}

export const A4RecipeEditor: React.FC<A4RecipeEditorProps> = ({
  selectedMenuId,
  onSelectMenu,
  recipes,
  menuPrices,
  onUpdateRecipe,
  onUpdateMenuPrice,
  onBackToDashboard,
}) => {
  const [sortByMargin, setSortByMargin] = useState(false);
  const [newIngredientId, setNewIngredientId] = useState('');
  const [savedToast, setSavedToast] = useState(false);

  const ingredientMap = useMemo(() => new Map(DEMO_INGREDIENTS.map((i) => [i.id, i])), []);

  const menuSummaries = useMemo(() => {
    const list = DEMO_MENU_ITEMS.map((m) => {
      const price = menuPrices[m.id] ?? m.price;
      const lines = recipes[m.id] ?? [];
      const hpp = calculateRecipeHpp(
        lines.map((l) => ({
          qty: l.qty,
          avgCostPer1000: ingredientMap.get(l.ingredientId)?.avgCostPer1000 ?? 0,
        }))
      );
      const marginPct = calculateMarginPercent(price, hpp);
      return { ...m, price, hpp, marginPct, ingredientCount: lines.length };
    });
    return sortByMargin ? list.sort((a, b) => a.marginPct - b.marginPct) : list;
  }, [recipes, menuPrices, ingredientMap, sortByMargin]);

  const currentMenu = menuSummaries.find((m) => m.id === selectedMenuId) ?? menuSummaries[0];
  const currentLines = recipes[currentMenu.id] ?? [];
  const availableToAdd = DEMO_INGREDIENTS.filter(
    (ing) => !currentLines.some((l) => l.ingredientId === ing.id)
  );

  const handleQtyChange = (ingredientId: string, nextQty: number) => {
    const safe = Math.max(0.5, Number(nextQty) || 0);
    onUpdateRecipe(
      currentMenu.id,
      currentLines.map((l) => (l.ingredientId === ingredientId ? { ...l, qty: safe } : l))
    );
  };

  const handleRemoveIngredient = (ingredientId: string) => {
    onUpdateRecipe(
      currentMenu.id,
      currentLines.filter((l) => l.ingredientId !== ingredientId)
    );
  };

  const handleAddIngredient = () => {
    const targetId = newIngredientId || availableToAdd[0]?.id;
    if (!targetId) return;
    const ing = ingredientMap.get(targetId);
    const defaultQty = ing?.baseUnit === 'pcs' ? 1 : 20;
    onUpdateRecipe(currentMenu.id, [...currentLines, { ingredientId: targetId, qty: defaultQty }]);
    setNewIngredientId('');
  };

  const handleResetMenuRecipe = () => {
    const initialMenu = DEMO_MENU_ITEMS.find((m) => m.id === currentMenu.id);
    onUpdateRecipe(currentMenu.id, INITIAL_RECIPES[currentMenu.id] ?? []);
    if (initialMenu) onUpdateMenuPrice(currentMenu.id, initialMenu.price);
  };

  const handleSave = () => {
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2200);
  };

  const grossProfit = currentMenu.price - currentMenu.hpp;
  const marginStatus =
    currentMenu.marginPct >= 65
      ? { label: 'Margin Sehat', cls: 'bg-felt-600/45 text-felt-400 border-felt-400/35', bar: 'bg-felt-400' }
      : currentMenu.marginPct >= 52
        ? { label: 'Perlu Dipantau', cls: 'bg-amber-400/20 text-amber-300 border-amber-400/35', bar: 'bg-amber-400' }
        : { label: 'Margin Tipis!', cls: 'bg-rose-500/20 text-rose-300 border-rose-400/35', bar: 'bg-rose-400' };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-parchment-50 tracking-tight">
            Editor Resep &amp; HPP Otomatis
          </h1>
          <p className="text-xs sm:text-sm text-ink-primary/70 mt-1.5">
            Setiap gram atau ml bahan dihitung dari harga beli rata-rata tertimbang di Coffee &amp; Cue Makassar.
          </p>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={onBackToDashboard}
          className="min-h-[44px] px-4 py-2.5 rounded-full glass-dark-subtle text-xs font-bold text-caramel-300 hover:border-caramel-400/50 inline-flex items-center gap-1.5 w-fit transition-colors cursor-pointer"
        >
          <span>Lihat Dampak di Dashboard</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        </motion.button>
      </div>

      <div className="p-4 rounded-2xl glass-caramel flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-caramel-400 text-ink-on-accent flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="text-xs sm:text-sm text-ink-primary">
            <strong className="text-caramel-300">Simulasi Demo:</strong> Geser takaran{' '}
            <em>Oat Milk</em> atau <em>Matcha</em> di bawah untuk melihat HPP dan Margin % berubah secara langsung.
          </div>
        </div>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => onSelectMenu('menu-5')}
          className="min-h-[44px] px-4 py-2 rounded-full bg-parchment-50 text-ink-on-accent text-xs font-extrabold hover:bg-caramel-300 transition-colors cursor-pointer"
        >
          Cek Ceremonial Matcha Oat
        </motion.button>
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: Menu List */}
        <div className="lg:col-span-4 rounded-[1.75rem] surface-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-xs font-extrabold uppercase tracking-wider text-ink-primary/70">
              Daftar 12 Menu
            </span>
            <button
              type="button"
              aria-pressed={sortByMargin}
              onClick={() => setSortByMargin((v) => !v)}
              className={`min-h-[44px] text-xs font-bold px-3.5 py-2 rounded-full border transition-colors cursor-pointer ${
                sortByMargin
                  ? 'bg-caramel-400 text-ink-on-accent border-caramel-400'
                  : 'bg-parchment-50/5 text-ink-primary/80 border-border-subtle hover:border-caramel-400/50'
              }`}
            >
              {sortByMargin ? 'Urut: Margin Terendah' : 'Urutkan Margin'}
            </button>
          </div>

          <div className="space-y-1.5 max-h-[600px] overflow-y-auto pr-1">
            {menuSummaries.map((m) => {
              const active = m.id === currentMenu.id;
              const low = m.marginPct < 55;
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelectMenu(m.id)}
                  className={`relative min-h-[56px] w-full text-left p-2.5 rounded-2xl transition-colors cursor-pointer flex items-center justify-between gap-2.5 ${
                    active ? 'text-ink-on-accent' : 'text-ink-primary hover:bg-parchment-50/5'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="a4-menu-active"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-2xl bg-caramel-400"
                    />
                  )}
                  <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                    <img
                      src={m.image}
                      alt={m.name}
                      className="w-10 h-10 rounded-xl object-cover border border-roast-950/25 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-xs sm:text-sm truncate">{m.name}</div>
                      <div
                        className={`text-xs font-mono tabular-nums mt-0.5 ${
                          active ? 'text-ink-on-accent/80' : 'text-ink-primary/65'
                        }`}
                      >
                        HPP {formatRp(m.hpp)}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`relative z-10 font-mono font-extrabold text-xs px-2.5 py-1 rounded-full shrink-0 tabular-nums text-right ${
                      active
                        ? 'bg-ink-on-accent text-caramel-300'
                        : low
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-felt-600/45 text-felt-400'
                    }`}
                  >
                    {m.marginPct.toFixed(1).replace('.', ',')}%
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* RIGHT: Live Recipe & Margin Editor */}
        <div className="lg:col-span-8 space-y-5">
          <div className="rounded-[1.75rem] surface-card p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4">
                <img
                  src={currentMenu.image}
                  alt={currentMenu.name}
                  className="w-16 h-16 rounded-2xl object-cover border border-border-subtle shadow-lg shrink-0"
                />
                <div>
                  <h2 className="font-display font-bold text-2xl text-parchment-50">
                    {currentMenu.name}
                  </h2>
                  <span className="inline-block mt-1 text-xs font-bold text-caramel-400">
                    Kategori: {currentMenu.category}
                  </span>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold border ${marginStatus.cls}`}
              >
                {currentMenu.marginPct < 55 ? (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <TrendingUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                {marginStatus.label}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 tabular-nums">
              <div className="p-3.5 rounded-2xl glass-dark-subtle">
                <label
                  htmlFor="recipe-selling-price"
                  className="text-xs font-bold uppercase tracking-wider text-ink-primary/70 block"
                >
                  Harga Jual
                </label>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span className="font-mono font-bold text-xs text-caramel-400">Rp</span>
                  <input
                    id="recipe-selling-price"
                    type="number"
                    step={1000}
                    min={1000}
                    value={currentMenu.price}
                    onChange={(e) =>
                      onUpdateMenuPrice(currentMenu.id, Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full min-h-[44px] font-mono font-extrabold text-base text-right tabular-nums text-parchment-50 bg-roast-950/60 px-2.5 py-1.5 rounded-xl border border-border-subtle"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-2xl glass-dark-subtle flex flex-col justify-between">
                <div className="text-xs font-bold uppercase tracking-wider text-ink-primary/70">
                  HPP per Porsi
                </div>
                <AnimatedRupiah
                  value={currentMenu.hpp}
                  className="font-mono font-black text-xl text-parchment-50 mt-1 block text-right tabular-nums"
                />
                <div className="text-xs text-ink-primary/60 mt-0.5 text-right">
                  {currentLines.length} bahan baku
                </div>
              </div>

              <div className="p-3.5 rounded-2xl glass-dark-subtle flex flex-col justify-between">
                <div className="text-xs font-bold uppercase tracking-wider text-ink-primary/70">
                  Laba Kotor
                </div>
                <AnimatedRupiah
                  value={grossProfit}
                  className="font-mono font-black text-xl text-felt-400 mt-1 block text-right tabular-nums"
                />
                <div className="text-xs text-ink-primary/60 mt-0.5 text-right">
                  Sebelum pajak/service
                </div>
              </div>

              <div className="p-3.5 rounded-2xl glass-caramel flex flex-col justify-between">
                <div className="text-xs font-bold uppercase tracking-wider text-caramel-300">
                  Margin Kotor
                </div>
                <AnimatedPercent
                  value={currentMenu.marginPct}
                  className="font-mono font-black text-2xl text-parchment-50 mt-1 block text-right tabular-nums"
                />
                <div className="h-1.5 rounded-full bg-roast-950/50 overflow-hidden mt-2">
                  <motion.div
                    animate={{ scaleX: Math.max(0, Math.min(1, currentMenu.marginPct / 100)) }}
                    transition={SPRING_SNAPPY}
                    style={{ transformOrigin: 'left' }}
                    className={`h-full w-full rounded-full ${marginStatus.bar}`}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-[1.75rem] surface-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display font-bold text-lg text-parchment-50">
                Komposisi Resep (Satuan Dasar)
              </h3>
              <button
                type="button"
                onClick={handleResetMenuRecipe}
                className="min-h-[44px] px-3 rounded-xl text-xs font-bold text-caramel-400 hover:text-caramel-300 hover:bg-parchment-50/5 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Reset Standar</span>
              </button>
            </div>

            <div className="space-y-3">
              <AnimatePresence mode="popLayout" initial={false}>
                {currentLines.map((line) => {
                  const ing = ingredientMap.get(line.ingredientId);
                  if (!ing) return null;
                  const lineCost = Math.round((line.qty * ing.avgCostPer1000) / 1000);
                  const costSharePct =
                    currentMenu.hpp > 0 ? Math.round((lineCost / currentMenu.hpp) * 100) : 0;
                  const maxSlider = ing.baseUnit === 'pcs' ? 6 : 300;
                  const step = ing.baseUnit === 'pcs' ? 1 : 2;
                  const inputId = `qty-input-${line.ingredientId}`;

                  return (
                    <motion.div
                      layout
                      key={line.ingredientId}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: 16 }}
                      transition={SPRING_SNAPPY}
                      className="p-4 rounded-2xl glass-dark-subtle space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="font-bold text-sm text-parchment-50">{ing.name}</div>
                          <div className="text-xs font-mono text-ink-primary/65 tabular-nums">
                            HPP rata-rata: {formatRp(ing.avgCostPer1000)} / 1.000 {ing.baseUnit} · Saldo:{' '}
                            {formatNumber(ing.stockBalance)} {ing.baseUnit}
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="text-right tabular-nums">
                            <div className="font-mono font-extrabold text-sm text-caramel-300">
                              {formatRp(lineCost)}
                            </div>
                            <div className="text-xs font-bold text-caramel-400 font-mono">
                              {costSharePct}% dari HPP
                            </div>
                          </div>

                          <button
                            type="button"
                            aria-label={`Hapus ${ing.name} dari resep`}
                            onClick={() => handleRemoveIngredient(line.ingredientId)}
                            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border border-rose-400/30 text-rose-300 hover:bg-rose-500/15 flex items-center justify-center transition-colors cursor-pointer"
                            title="Hapus bahan"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <input
                          type="range"
                          aria-label={`Geser takaran ${ing.name}`}
                          min={1}
                          max={maxSlider}
                          step={1}
                          value={Math.min(maxSlider, line.qty)}
                          onChange={(e) => handleQtyChange(line.ingredientId, Number(e.target.value))}
                          className="flex-1 min-h-[44px] accent-caramel-400 cursor-pointer"
                        />
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            aria-label={`Kurangi takaran ${ing.name}`}
                            onClick={() => handleQtyChange(line.ingredientId, Math.max(0.5, line.qty - step))}
                            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border border-border-subtle bg-roast-900 text-parchment-50 hover:border-caramel-400/50 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Minus className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <label htmlFor={inputId} className="sr-only">
                            Takaran {ing.name} ({ing.baseUnit})
                          </label>
                          <input
                            id={inputId}
                            type="number"
                            min={0.5}
                            step={step}
                            value={line.qty}
                            onChange={(e) => handleQtyChange(line.ingredientId, Number(e.target.value))}
                            className="w-20 min-h-[44px] px-2.5 py-1.5 rounded-xl border border-border-subtle bg-roast-950/60 text-parchment-50 font-mono font-bold text-sm text-right tabular-nums"
                          />
                          <button
                            type="button"
                            aria-label={`Tambah takaran ${ing.name}`}
                            onClick={() => handleQtyChange(line.ingredientId, line.qty + step)}
                            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border border-border-subtle bg-roast-900 text-parchment-50 hover:border-caramel-400/50 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Plus className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <span className="text-xs font-extrabold text-caramel-400 w-9 text-right">
                            {ing.baseUnit}
                          </span>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>

            {availableToAdd.length > 0 && (
              <div className="pt-2 flex flex-col sm:flex-row gap-2">
                <label htmlFor="add-ingredient-select" className="sr-only">
                  Pilih bahan baru untuk ditambahkan
                </label>
                <select
                  id="add-ingredient-select"
                  value={newIngredientId || availableToAdd[0].id}
                  onChange={(e) => setNewIngredientId(e.target.value)}
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-border-subtle bg-surface-elevated text-ink-primary text-xs sm:text-sm font-semibold"
                >
                  {availableToAdd.map((ing) => (
                    <option key={ing.id} value={ing.id}>
                      {ing.name} ({ing.baseUnit} · {formatRp(ing.avgCostPer1000)}/1000 {ing.baseUnit})
                    </option>
                  ))}
                </select>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={handleAddIngredient}
                  className="min-h-[44px] px-4 rounded-xl glass-dark-subtle hover:border-caramel-400/55 text-caramel-300 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Tambah Bahan</span>
                </motion.button>
              </div>
            )}

            <div className="pt-4 border-t border-border-subtle flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-ink-primary/65">
                HPP disalin ke item pesanan oleh server saat sinkronisasi agar laporan historis tetap akurat.
              </div>
              <div className="flex items-center gap-2.5">
                <AnimatePresence>
                  {savedToast && (
                    <motion.span
                      role="status"
                      aria-live="polite"
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0 }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-felt-400"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      Resep tersimpan!
                    </motion.span>
                  )}
                </AnimatePresence>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={handleSave}
                  className="min-h-[44px] px-6 py-2.5 rounded-full bg-caramel-400 text-ink-on-accent font-extrabold text-sm hover:bg-caramel-300 transition-colors cursor-pointer"
                >
                  Simpan Perubahan Resep
                </motion.button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};