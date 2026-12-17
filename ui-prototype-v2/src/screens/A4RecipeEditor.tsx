import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChefHat,
  Minus,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  TrendingUp,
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

const EASE_RISE = [0.2, 0.8, 0.2, 1] as const;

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
    window.setTimeout(() => setSavedToast(false), 2200);
  };

  const grossProfit = currentMenu.price - currentMenu.hpp;
  const marginStatus =
    currentMenu.marginPct >= 65
      ? {
          label: 'Margin Sehat',
          cls: 'bg-[#163B28]/14 text-[#163B28]',
          bar: 'linear-gradient(90deg, #286847, #5EB585)',
        }
      : currentMenu.marginPct >= 52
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

  return (
    <div className="space-y-4">
      <motion.section
        initial={{ opacity: 0, y: 20, scale: 0.98, filter: 'blur(6px)' }}
        animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
        transition={{ duration: 0.6, delay: 0.04, ease: EASE_RISE }}
        className="admin-hero relative overflow-hidden p-5 sm:px-6 sm:py-5 flex flex-col lg:flex-row justify-between gap-4"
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
            Editor Resep &amp; HPP Otomatis · Coffee &amp; Cue Makassar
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
            dan memperbarui kesehatan margin di Dashboard Pemilik.
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap items-center lg:items-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="min-h-[40px] px-4 rounded-full text-xs font-medium text-[#faecdc]/85 border border-white/15 hover:bg-white/10 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#e3bd8f]" aria-hidden="true" />
            <span>Dashboard A2</span>
          </button>
          <button
            type="button"
            onClick={handleResetMenuRecipe}
            className="min-h-[40px] px-4 rounded-full text-xs font-medium text-[#faecdc]/85 border border-white/15 hover:bg-white/10 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#e3bd8f]" aria-hidden="true" />
            <span>Reset Default</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="min-h-[40px] px-4 rounded-full text-xs font-semibold text-[#3b1a08] inline-flex items-center gap-1.5 shadow-[0_8px_20px_-8px_rgba(201,134,74,0.85)] hover:-translate-y-0.5 active:scale-95 transition-transform cursor-pointer"
            style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Simpan Resep</span>
          </button>
        </div>
      </motion.section>

      <AnimatePresence>
        {savedToast && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="px-4 py-2.5 rounded-2xl bg-[#163B28] text-[#F5ECE2] text-xs font-semibold flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-[#5EB585] shrink-0" aria-hidden="true" />
            <span>Resep &amp; harga jual {currentMenu.name} berhasil disimpan ke katalog lokal.</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <motion.section
          initial={{ opacity: 0, y: 18, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.55, delay: 0.08, ease: EASE_RISE }}
          className="admin-card admin-card-hov p-4 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-xs text-[#8a786b]">
            <span>Harga Jual</span>
            <span className="text-[11px] font-semibold text-[#a0673f]">Atur cepat</span>
          </div>
          <div className="flex items-center justify-between gap-2 my-2">
            <AnimatedRupiah
              value={currentMenu.price}
              className="text-2xl font-semibold tracking-tight text-[#2a1d15] tabular-nums"
            />
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Kurangi harga Rp1.000"
                onClick={() => onUpdateMenuPrice(currentMenu.id, Math.max(5000, currentMenu.price - 1000))}
                className="w-8 h-8 rounded-full bg-[#2a1d15]/6 hover:bg-[#2a1d15]/12 grid place-items-center text-[#2a1d15] cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Tambah harga Rp1.000"
                onClick={() => onUpdateMenuPrice(currentMenu.id, currentMenu.price + 1000)}
                className="w-8 h-8 rounded-full bg-[#2e1f17] hover:bg-[#4a3122] grid place-items-center text-[#fbf1e6] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
          <span className="text-[11px] text-[#8a786b]">{currentMenu.category}</span>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 18, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.55, delay: 0.14, ease: EASE_RISE }}
          className="admin-card admin-card-hov p-4 flex flex-col justify-between"
        >
          <div className="flex items-center gap-2 text-xs text-[#8a786b]">
            <span className="w-7 h-7 rounded-full bg-[#e3bd8f]/35 text-[#a0673f] grid place-items-center">
              <ChefHat className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span>Total HPP / Porsi</span>
          </div>
          <AnimatedRupiah
            value={currentMenu.hpp}
            className="text-2xl font-semibold tracking-tight text-[#2a1d15] tabular-nums my-2 block"
          />
          <span className="text-[11px] text-[#8a786b] tabular-nums">
            {currentLines.length} komponen bahan baku
          </span>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 18, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.55, delay: 0.2, ease: EASE_RISE }}
          className="admin-card admin-card-hov p-4 flex flex-col justify-between"
        >
          <div className="flex items-center gap-2 text-xs text-[#8a786b]">
            <span className="w-7 h-7 rounded-full bg-[#163B28]/14 text-[#163B28] grid place-items-center">
              <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span>Laba Kotor / Porsi</span>
          </div>
          <AnimatedRupiah
            value={grossProfit}
            className="text-2xl font-semibold tracking-tight text-[#163B28] tabular-nums my-2 block"
          />
          <span className="text-[11px] text-[#8a786b] tabular-nums">
            Terjual {currentMenu.soldToday} porsi hari ini
          </span>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 18, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.55, delay: 0.26, ease: EASE_RISE }}
          className="admin-card admin-card-hov p-4 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#8a786b]">Margin Kotor</span>
            <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${marginStatus.cls}`}>
              {marginStatus.label}
            </span>
          </div>
          <AnimatedPercent
            value={currentMenu.marginPct}
            className="text-2xl font-semibold tracking-tight text-[#2a1d15] tabular-nums my-2 block"
          />
          <div className="h-2 rounded-full bg-[#2a1d15]/8 overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${Math.min(100, Math.max(5, currentMenu.marginPct))}%` }}
              transition={{ duration: 0.85, ease: EASE_RISE }}
              className="h-full rounded-full"
              style={{ background: marginStatus.bar }}
            />
          </div>
        </motion.section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <motion.section
          initial={{ opacity: 0, y: 20, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.6, delay: 0.2, ease: EASE_RISE }}
          className="admin-card lg:col-span-5 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-[16px] font-semibold text-[#2a1d15]">Daftar Menu</h2>
            <div className="inline-flex bg-[#2a1d15]/[0.06] rounded-full p-1">
              {[
                { key: false, label: 'Default' },
                { key: true, label: 'Margin Terendah' },
              ].map((opt) => {
                const active = sortByMargin === opt.key;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setSortByMargin(opt.key)}
                    className={`relative px-3 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                      active ? 'text-[#fbf1e6]' : 'text-[#8a786b] hover:text-[#2a1d15]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="a4-sort-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-full bg-[#2e1f17]"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
            {menuSummaries.map((item) => {
              const active = item.id === currentMenu.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectMenu(item.id)}
                  className={`w-full text-left rounded-2xl p-2.5 flex items-center gap-3 transition-all cursor-pointer border ${
                    active
                      ? 'bg-[#2e1f17] text-[#fbf1e6] border-[#2e1f17] shadow-md'
                      : 'bg-white/85 text-[#2a1d15] border-[#2a1d15]/6 hover:border-[#a0673f]/40'
                  }`}
                >
                  <img
                    src={item.image}
                    alt={item.name}
                    width={52}
                    height={52}
                    loading="lazy"
                    className="w-12 h-12 rounded-xl object-cover object-[center_26%] shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-display font-semibold text-lg leading-tight truncate">
                      {item.name}
                    </div>
                    <div
                      className={`text-[11px] mt-0.5 tabular-nums ${
                        active ? 'text-[#e3bd8f]' : 'text-[#8a786b]'
                      }`}
                    >
                      Jual {formatRp(item.price)} · HPP {formatRp(item.hpp)}
                    </div>
                    <div
                      className={`h-1 rounded-full mt-1.5 overflow-hidden ${
                        active ? 'bg-white/15' : 'bg-[#2a1d15]/8'
                      }`}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(8, item.marginPct))}%`,
                          background:
                            item.marginPct < 55
                              ? '#e11d48'
                              : active
                                ? '#e3bd8f'
                                : '#a0673f',
                        }}
                      />
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold px-2.5 py-1 rounded-full tabular-nums shrink-0 ${
                      item.marginPct < 55
                        ? 'bg-rose-600 text-white'
                        : active
                          ? 'bg-[#e3bd8f] text-[#2e1f17]'
                          : 'bg-[#f3e2cc] text-[#7a4a2b]'
                    }`}
                  >
                    {item.marginPct.toFixed(0)}%
                  </span>
                </button>
              );
            })}
          </div>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 20, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.6, delay: 0.28, ease: EASE_RISE }}
          className="admin-card lg:col-span-7 p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2a1d15]/8">
            <div className="flex items-center gap-3">
              <img
                src={currentMenu.image}
                alt={currentMenu.name}
                width={56}
                height={56}
                className="w-14 h-14 rounded-2xl object-cover object-[center_26%] border border-[#2a1d15]/10"
              />
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#a0673f]">
                  Komposisi Bahan Aktif
                </span>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#2a1d15] leading-none mt-0.5">
                  {currentMenu.name}
                </h2>
              </div>
            </div>

            {currentMenu.marginPct < 55 && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-rose-600/12 text-rose-700">
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Pertimbangkan penyesuaian harga / gramasi</span>
              </span>
            )}
          </div>

          <div className="space-y-2.5">
            {currentLines.map((line) => {
              const ing = ingredientMap.get(line.ingredientId);
              if (!ing) return null;
              const lineCost = Math.round((line.qty / 1000) * ing.avgCostPer1000);
              const sharePct = currentMenu.hpp > 0 ? Math.round((lineCost / currentMenu.hpp) * 100) : 0;
              const step = ing.baseUnit === 'pcs' ? 1 : 5;

              return (
                <div
                  key={line.ingredientId}
                  className="bg-white/90 rounded-2xl p-3 border border-[#2a1d15]/6 shadow-sm space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-[#2a1d15]">{ing.name}</div>
                      <div className="text-[11px] text-[#8a786b] tabular-nums">
                        Harga rata-rata {formatRp(ing.avgCostPer1000)} / 1.000 {ing.baseUnit} · porsi biaya {sharePct}%
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center rounded-full bg-[#2a1d15]/[0.05] p-1">
                        <button
                          type="button"
                          aria-label={`Kurangi ${ing.name}`}
                          onClick={() => handleQtyChange(line.ingredientId, line.qty - step)}
                          className="w-8 h-8 rounded-full hover:bg-white grid place-items-center text-[#2a1d15] cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <span className="px-2.5 text-xs font-semibold text-[#2a1d15] tabular-nums">
                          {formatNumber(line.qty)} {ing.baseUnit}
                        </span>
                        <button
                          type="button"
                          aria-label={`Tambah ${ing.name}`}
                          onClick={() => handleQtyChange(line.ingredientId, line.qty + step)}
                          className="w-8 h-8 rounded-full hover:bg-white grid place-items-center text-[#2a1d15] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="w-24 text-right text-sm font-semibold text-[#7a4a2b] tabular-nums">
                        {formatRp(lineCost)}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveIngredient(line.ingredientId)}
                        aria-label={`Hapus ${ing.name} dari resep`}
                        className="w-9 h-9 rounded-full hover:bg-rose-50 text-rose-700 grid place-items-center transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="h-1.5 rounded-full bg-[#2a1d15]/[0.06] overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(4, sharePct)}%` }}
                      transition={{ duration: 0.65, ease: EASE_RISE }}
                      className="h-full rounded-full"
                      style={{ background: 'linear-gradient(90deg, #a0673f, #e3bd8f)' }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {availableToAdd.length > 0 && (
            <div className="pt-2 flex flex-col sm:flex-row gap-2">
              <select
                aria-label="Pilih bahan baku untuk ditambahkan"
                value={newIngredientId || availableToAdd[0]?.id || ''}
                onChange={(e) => setNewIngredientId(e.target.value)}
                className="flex-1 min-h-[44px] px-4 rounded-full bg-white border border-[#2a1d15]/12 text-xs font-medium text-[#2a1d15] outline-none focus:border-[#a0673f]"
              >
                {availableToAdd.map((ing) => (
                  <option key={ing.id} value={ing.id}>
                    {ing.name} ({formatRp(ing.avgCostPer1000)} / 1.000 {ing.baseUnit})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddIngredient}
                className="min-h-[44px] px-5 rounded-full bg-[#2e1f17] hover:bg-[#4a3122] text-[#fbf1e6] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4 text-[#e3bd8f]" aria-hidden="true" />
                <span>Tambah Bahan</span>
              </button>
            </div>
          )}
        </motion.section>
      </div>
    </div>
  );
};
