import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useScroll, useTransform } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  ChefHat,
  Clock,
  Coffee,
  History,
  LayoutGrid,
  MapPin,
  Menu,
  Plus,
  QrCode,
  Receipt,
  ShieldCheck,
  Sparkles,
  Star,
  Timer,
  WifiOff,
  X,
} from 'lucide-react';
import type { ScreenId } from '../App';
import {
  DEMO_INGREDIENTS,
  DEMO_MENU_ITEMS,
  DEMO_RATE_PLANS,
  DEMO_USERS,
  DEMO_WALKTHROUGH_STEPS,
  HERO_SHOWCASE_DRINKS,
  OUTLET_SETTINGS,
  type PlayTable,
  type RecipeLine,
} from '../data/demoData';
import {
  calculateMarginPercent,
  calculateRecipeHpp,
  calculateSessionCharge,
  formatRp,
} from '../lib/engine';
import { EASE_OUT_EXPO, Reveal, SPRING_EDITORIAL, SPRING_SNAPPY } from '../components/MotionPrimitives';

interface P1LandingProps {
  onNavigate: (
    screen: ScreenId,
    opts?: {
      posDark?: boolean;
      triggerOffline?: boolean;
      addMenuId?: string;
      selectRecipeMenuId?: string;
    }
  ) => void;
  tables: PlayTable[];
  recipes: Record<string, RecipeLine[]>;
  menuPrices: Record<string, number>;
  p1Variant?: 'cinematic' | 'glass';
  onToggleP1Variant?: () => void;
}

const FLOATING_PILLARS = [
  {
    icon: Coffee,
    title: 'Single-Origin Toraja',
    subtitle: 'Sangrai mingguan, aroma bersih',
  },
  {
    icon: WifiOff,
    title: 'Kasir Offline 8 Jam+',
    subtitle: 'IndexedDB auto-sync tanpa dobel',
  },
  {
    icon: Timer,
    title: 'Billing Biliar Presisi',
    subtitle: 'Pecah tarif siang/malam per menit',
  },
];

const NAV_LINKS = [
  { href: '#story', label: 'Cerita' },
  { href: '#signature', label: 'Menu' },
  { href: '#philosophy', label: 'Filosofi' },
  { href: '#demo-roles', label: 'Demo Sistem' },
];

/**
 * Custom decorative roasted coffee bean SVG for Glacé-style floating depth accents.
 */
const CoffeeBeanAccent: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <ellipse cx="32" cy="32" rx="22" ry="28" fill="url(#beanGrad)" />
    <path
      d="M34 6C27 18 39 30 30 58"
      stroke="#110906"
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    <path
      d="M36 7C29 19 41 31 32 58"
      stroke="#D9A875"
      strokeOpacity="0.28"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
    <defs>
      <radialGradient id="beanGrad" cx="35%" cy="30%" r="70%">
        <stop offset="0%" stopColor="#6E4534" />
        <stop offset="55%" stopColor="#3B2317" />
        <stop offset="100%" stopColor="#1A0E09" />
      </radialGradient>
    </defs>
  </svg>
);

/**
 * Cofféé-inspired rotating circular craft seal.
 */
const RotatingCraftSeal: React.FC = () => (
  <div className="relative w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center select-none pointer-events-none">
    <svg viewBox="0 0 120 120" className="w-full h-full animate-slow-spin" aria-hidden="true">
      <defs>
        <path
          id="craftSealPath"
          d="M 60, 60 m -44, 0 a 44,44 0 1,1 88,0 a 44,44 0 1,1 -88,0"
        />
      </defs>
      <circle cx="60" cy="60" r="56" fill="rgba(20,13,9,0.72)" stroke="rgba(217,168,117,0.35)" strokeWidth="1" />
      <text
        fill="#E7C6A2"
        fontSize="9.5"
        fontWeight="700"
        letterSpacing="3.2"
        className="font-sans uppercase"
      >
        <textPath href="#craftSealPath" startOffset="0%">
          BREWED WITH CRAFT • COFFEE &amp; CUE •
        </textPath>
      </text>
    </svg>
    <div className="absolute w-9 h-9 rounded-full bg-[#D9A875]/18 border border-[#D9A875]/45 flex items-center justify-center">
      <Coffee className="w-4 h-4 text-[#D9A875]" />
    </div>
  </div>
);

export const P1Landing: React.FC<P1LandingProps> = ({
  onNavigate,
  tables,
  recipes,
  menuPrices,
  onToggleP1Variant,
}) => {
  const [selectedDrinkIdx, setSelectedDrinkIdx] = useState(0);
  const [menuPage, setMenuPage] = useState(0); // 3 pages of 4 items across 12 menu items
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const heroRef = useRef<HTMLElement>(null);

  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const beanTopY = useTransform(scrollYProgress, [0, 1], [0, -48]);
  const beanBottomY = useTransform(scrollYProgress, [0, 1], [0, 56]);
  const centerpieceY = useTransform(scrollYProgress, [0, 1], [0, 26]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        menuToggleRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  const activeDrink = HERO_SHOWCASE_DRINKS[selectedDrinkIdx];

  const ingredientMap = useMemo(
    () => new Map(DEMO_INGREDIENTS.map((i) => [i.id, i])),
    []
  );

  const menuWithFinancials = useMemo(() => {
    return DEMO_MENU_ITEMS.map((item) => {
      const price = menuPrices[item.id] ?? item.price;
      const lines = recipes[item.id] ?? [];
      const hpp = calculateRecipeHpp(
        lines.map((l) => ({
          qty: l.qty,
          avgCostPer1000: ingredientMap.get(l.ingredientId)?.avgCostPer1000 ?? 0,
        }))
      );
      const marginPct = calculateMarginPercent(price, hpp);
      return { ...item, price, hpp, marginPct };
    });
  }, [recipes, menuPrices, ingredientMap]);

  const activeDrinkFinancials =
    menuWithFinancials.find((m) => m.id === activeDrink.menuId) ?? menuWithFinancials[0];

  const totalMenuPages = Math.ceil(menuWithFinancials.length / 4);
  const visibleSignatureItems = menuWithFinancials.slice(menuPage * 4, menuPage * 4 + 4);

  const runningTables = tables.filter((t) => t.status !== 'available');
  const liveTable = tables.find((t) => t.id === 'tbl-b1') ?? runningTables[0] ?? tables[0];
  const liveCharge = liveTable?.session
    ? calculateSessionCharge({
        tableType: liveTable.type,
        dayType: 'weekday',
        startHour: liveTable.session.startHour,
        startMinute: liveTable.session.startMinute,
        actualMinutes: liveTable.session.elapsedMinutes,
        ratePlans: DEMO_RATE_PLANS,
      })
    : null;

  return (
    <div className="min-h-screen bg-[#0E0A08] text-[#F4EAE0] overflow-x-clip">
      {/* =====================================================================
          1. FLOATING MINIMALIST LUXURY HEADER (Glacé + Cofféé + BODRIN)
         ===================================================================== */}
      <div className="sticky top-3 z-40 px-3 sm:px-6 pt-3">
        <header className="max-w-6xl mx-auto rounded-full glass-nav-dark px-3.5 sm:px-6 h-15 flex items-center justify-between gap-3">
          <a href="#top" className="flex items-center gap-3 shrink-0">
            <div className="w-9 h-9 rounded-full bg-[#F4EAE0] p-1 flex items-center justify-center shrink-0">
              <img src="/logo.png" alt="Coffee & Cue" className="w-full h-full object-contain" />
            </div>
            <div className="leading-none">
              <span className="font-display font-bold text-base tracking-wide text-[#F4EAE0] block">
                Coffee &amp; Cue
              </span>
              <span className="text-[9px] font-semibold tracking-[0.22em] uppercase text-[#D9A875] block mt-0.5">
                Taste The Moment
              </span>
            </div>
          </a>

          <nav aria-label="Navigasi utama" className="hidden lg:flex items-center gap-7 text-xs font-medium tracking-wider uppercase text-[#F4EAE0]/70">
            {NAV_LINKS.map((link) => (
              <a key={link.href} href={link.href} className="hover:text-[#D9A875] transition-colors cursor-pointer">
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {onToggleP1Variant && (
              <button
                type="button"
                onClick={onToggleP1Variant}
                title="Kembali ke tampilan P1 sebelumnya (Versi 3)"
                className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold text-[#E7C6A2]/80 hover:text-[#FBF7F2] border border-white/12 hover:border-[#D9A875]/40 transition-colors cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-[#D9A875]" />
                <span>Versi Sebelumnya</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigate('A2')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-[#E7C6A2] hover:text-white border border-[#E7C6A2]/20 hover:border-[#D9A875]/50 transition-colors cursor-pointer"
            >
              <span>Dashboard</span>
            </button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => onNavigate('K3', { posDark: true })}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#D9A875] text-[#140D09] text-xs font-extrabold hover:bg-[#E7C6A2] transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Buka Kasir</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </motion.button>

            <button
              ref={menuToggleRef}
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label="Buka menu navigasi"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full border border-white/15 text-[#F4EAE0]"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={SPRING_SNAPPY}
              className="lg:hidden max-w-6xl mx-auto mt-2 rounded-3xl glass-dark p-4 space-y-2"
            >
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block px-3 py-2 rounded-xl text-sm font-semibold text-[#F4EAE0] hover:bg-white/10"
                >
                  {link.label}
                </a>
              ))}
              {onToggleP1Variant && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onToggleP1Variant();
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs font-bold text-[#D9A875] hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                >
                  <History className="w-4 h-4" />
                  <span>Gunakan P1 Versi Sebelumnya</span>
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* =====================================================================
          2. CINEMATIC HERO — GLACÉ SEAMLESS CENTERPIECE + FLOATING BEANS + SEAL
         ===================================================================== */}
      <section id="top" ref={heroRef} className="relative pt-8 pb-24 sm:pt-12 sm:pb-32 overflow-hidden">
        {/* Warm studio backlight behind centerpiece */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 45%, rgba(217,168,117,0.22) 0%, rgba(110,69,52,0.12) 32%, rgba(14,10,8,0) 66%)',
          }}
        />

        {/* Floating 3D-Depth Roasted Coffee Beans (Glacé exact atmospheric touch) */}
        <motion.div style={{ y: beanTopY }} className="pointer-events-none hidden md:block absolute top-14 left-6 w-14 h-14 -rotate-24 blur-[1px] opacity-80">
          <CoffeeBeanAccent className="w-full h-full" />
        </motion.div>
        <motion.div style={{ y: beanTopY }} className="pointer-events-none hidden md:block absolute top-10 right-12 w-12 h-12 rotate-35 blur-[1.5px] opacity-75">
          <CoffeeBeanAccent className="w-full h-full" />
        </motion.div>
        <motion.div style={{ y: beanBottomY }} className="pointer-events-none hidden lg:block absolute bottom-28 left-[16%] w-11 h-11 rotate-12 blur-[0.8px] opacity-70">
          <CoffeeBeanAccent className="w-full h-full" />
        </motion.div>
        <motion.div style={{ y: beanBottomY }} className="pointer-events-none hidden lg:block absolute top-36 right-[29%] w-9 h-9 -rotate-12 opacity-85">
          <CoffeeBeanAccent className="w-full h-full" />
        </motion.div>

        {/* Giant Editorial Serif Watermark behind centerpiece (Glacé signature!) */}
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute inset-x-0 top-[44%] -translate-y-1/2 flex justify-center overflow-hidden"
        >
          <AnimatePresence mode="wait">
            <motion.span
              key={activeDrink.id}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.03 }}
              transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
              className="font-display font-bold text-[17vw] lg:text-[13.5rem] leading-none tracking-tight text-[#F4EAE0]/[0.05] whitespace-nowrap"
            >
              {activeDrink.watermark}
            </motion.span>
          </AnimatePresence>
        </div>

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 grid lg:grid-cols-12 gap-6 items-center">
          {/* LEFT: Editorial Typography + CTAs */}
          <div className="lg:col-span-4 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.04] border border-[#E7C6A2]/20 text-[10px] font-bold tracking-[0.2em] uppercase text-[#D9A875]">
              <Sparkles className="w-3 h-3" />
              <span>Makassar · Coffee &amp; Billiard</span>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeDrink.id}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
                className="space-y-3"
              >
                <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.35rem] font-bold text-[#FBF7F2] leading-[1.04] tracking-tight">
                  {activeDrink.title}
                  <br />
                  <span className="italic font-normal text-[#E7C6A2]">{activeDrink.subtitle}</span>
                </h1>
                <p className="text-sm text-[#F4EAE0]/75 leading-relaxed">
                  {activeDrink.description}
                </p>
              </motion.div>
            </AnimatePresence>

            {/* Live Price + HPP/Margin Insight badge */}
            <div className="inline-flex items-center gap-3 px-4 py-2 rounded-2xl glass-dark-subtle text-xs tabular-nums">
              <span className="font-mono font-extrabold text-[#E7C6A2] text-sm">
                {formatRp(activeDrinkFinancials.price)}
              </span>
              <span className="text-white/20">|</span>
              <span className="text-[#F4EAE0]/70">
                HPP <strong className="font-mono text-[#FBF7F2]">{formatRp(activeDrinkFinancials.hpp)}</strong>
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#1F5137]/50 text-[#5EB585] font-mono font-bold text-[11px]">
                {activeDrinkFinancials.marginPct.toFixed(1).replace('.', ',')}% Margin
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => onNavigate('K3', { posDark: true, addMenuId: activeDrink.menuId })}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#D9A875] text-[#140D09] text-xs sm:text-sm font-extrabold hover:bg-[#E7C6A2] transition-colors cursor-pointer"
              >
                <span>Pesan di Kasir (K3)</span>
                <ArrowRight className="w-4 h-4" />
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => onNavigate('K4', { posDark: true })}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full border border-[#E7C6A2]/30 text-[#F4EAE0] text-xs sm:text-sm font-semibold hover:border-[#D9A875] hover:bg-white/[0.04] transition-colors cursor-pointer"
              >
                <Timer className="w-4 h-4 text-[#5EB585]" />
                <span>Denah Meja (K4)</span>
              </motion.button>
            </div>
          </div>

          {/* CENTER: BORDERLESS FLOATING STUDIO DRINK (No Rectangular Box!) */}
          <div className="lg:col-span-4 flex items-center justify-center relative py-2">
            <motion.div
              style={{ y: centerpieceY }}
              className="relative w-[300px] sm:w-[370px] lg:w-[400px] aspect-square flex items-center justify-center"
            >
              {/* Soft warm halo behind seamless studio drink */}
              <div
                aria-hidden="true"
                className="absolute inset-8 rounded-full bg-[#C68B59]/22 blur-3xl"
              />

              <AnimatePresence mode="popLayout">
                <motion.img
                  key={activeDrink.id}
                  src={activeDrink.image}
                  alt={activeDrink.title}
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 1.03 }}
                  transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
                  className="relative z-10 w-full h-full object-contain seamless-drink-mask drop-shadow-[0_24px_45px_rgba(0,0,0,0.9)]"
                />
              </AnimatePresence>

              {/* Cofféé-inspired rotating circular seal tucked cleanly at bottom-right */}
              <div className="absolute bottom-3 right-2 z-20">
                <RotatingCraftSeal />
              </div>

              {/* BODRIN-style floating glass badge at top-left */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => onNavigate('K4', { posDark: true })}
                className="hidden sm:flex absolute top-5 left-0 z-20 px-3.5 py-2 rounded-2xl glass-nav-dark items-center gap-2.5 text-left hover:border-[#D9A875]/50 transition-colors cursor-pointer"
              >
                <span className="w-2.5 h-2.5 rounded-full bg-[#5EB585] animate-pulse shrink-0" />
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#5EB585]">
                    Meja {liveTable?.code ?? 'B1'} Aktif
                  </div>
                  <div className="font-mono text-xs font-extrabold text-[#FBF7F2] tabular-nums">
                    {liveCharge ? formatRp(liveCharge.totalAmount) : 'Rp92.917'}
                  </div>
                </div>
              </motion.button>
            </motion.div>
          </div>

          {/* RIGHT: Glacé Italic Tagline + 4 Seamless Drink Switchers + Quick Links */}
          <div className="lg:col-span-4 space-y-5 lg:pl-4">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeDrink.id}
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.25 }}
              >
                <div className="font-editorial italic text-3xl sm:text-[2.15rem] text-[#E7C6A2] font-semibold leading-tight">
                  {activeDrink.tagline}
                </div>
                <p className="text-xs text-[#F4EAE0]/65 mt-2 leading-relaxed">
                  Racikan bahan batch kecil di atas es kristal. Klik varian di bawah untuk mengganti sorotan bar, atau langsung uji resepnya di A4.
                </p>
              </motion.div>
            </AnimatePresence>

            {/* 4-Drink Seamless Thumbnail Selector (Glacé Signature!) */}
            <div className="grid grid-cols-4 gap-2.5">
              {HERO_SHOWCASE_DRINKS.map((drink, idx) => {
                const active = idx === selectedDrinkIdx;
                return (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    key={drink.id}
                    onClick={() => setSelectedDrinkIdx(idx)}
                    className="relative group rounded-2xl p-1.5 cursor-pointer text-left"
                  >
                    {active ? (
                      <motion.span
                        layoutId="glace-ring-v4"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-2xl border-2 border-[#D9A875] bg-[#1D130E]"
                      />
                    ) : (
                      <span className="absolute inset-0 rounded-2xl border border-white/12 bg-[#140D09]/80 group-hover:border-[#D9A875]/45 transition-colors" />
                    )}
                    <div className="relative z-10 aspect-square rounded-xl overflow-hidden bg-[#0E0A08]">
                      <img
                        src={drink.image}
                        alt={drink.shortName}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div
                      className={`relative z-10 text-[10px] font-semibold text-center mt-1.5 truncate ${
                        active ? 'text-[#E7C6A2]' : 'text-[#F4EAE0]/55'
                      }`}
                    >
                      {drink.shortName}
                    </div>
                  </motion.button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => onNavigate('A4', { selectRecipeMenuId: activeDrink.menuId })}
                className="text-[#D9A875] hover:underline font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <ChefHat className="w-3.5 h-3.5" />
                <span>Cek Resep &amp; HPP di A4</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('P2')}
                className="text-[#F4EAE0]/70 hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5 text-[#D9A875]" />
                <span>Struk QR</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          3. AURORA BREW OVERLAPPING DARK BAR + COFFÉÉ TORN PARCHMENT STORY
         ===================================================================== */}
      <section id="story" className="relative bg-parchment-band text-[#241710] pb-20 sm:pb-24">
        {/* Top Torn Paper Transition Edge (Cofféé exact motif!) */}
        <div className="w-full overflow-hidden leading-none -mt-8 relative z-20 pointer-events-none">
          <svg
            viewBox="0 0 1440 54"
            preserveAspectRatio="none"
            className="w-full h-9 sm:h-12 fill-[#F3E9DD]"
          >
            <path d="M0,32 C90,14 180,44 270,28 C360,12 450,42 540,26 C630,10 720,40 810,22 C900,8 990,38 1080,24 C1170,12 1260,36 1350,22 C1395,15 1420,26 1440,28 L1440,54 L0,54 Z" />
          </svg>
        </div>

        {/* Floating Overlapping 3-Column Dark Feature Strip (Aurora Brew exact motif!) */}
        <div className="max-w-3xl mx-auto px-4 sm:px-6 -mt-14 sm:-mt-16 relative z-30 mb-14">
          <div className="rounded-2xl bg-[#1A110C] text-[#F4EAE0] border border-[#D9A875]/30 shadow-2xl shadow-black/45 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-white/10">
            {FLOATING_PILLARS.map((p) => {
              const Icon = p.icon;
              return (
                <div key={p.title} className="p-4 sm:p-5 flex flex-col items-center text-center gap-1.5">
                  <Icon className="w-5 h-5 text-[#D9A875]" />
                  <div className="font-display font-bold text-xs sm:text-sm text-[#FBF7F2]">
                    {p.title}
                  </div>
                  <div className="text-[11px] text-[#F4EAE0]/65">{p.subtitle}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Aurora Brew Parchment Editorial Story Layout */}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 grid lg:grid-cols-12 gap-8 items-stretch">
          {/* Left 7 cols: Heading + 2 Bean/Roastery Photos + 3 Editorial Columns */}
          <Reveal className="lg:col-span-7 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <p className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-[#6E4534]">
                A Rich &amp; Authentic Experience
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#1E130D] leading-tight">
                Pengalaman Kopi &amp; Lounge yang Kaya,
                <span className="italic font-normal text-[#6E4534]"> Terukur di Setiap Gram.</span>
              </h2>
              <p className="text-sm text-[#3D2B20]/85 leading-relaxed max-w-xl">
                Dari karung biji Toraja pilihan hingga sistem kasir offline-first di balik bar—setiap
                cangkir yang diseduh dan setiap menit di meja biliar kami dikelola tanpa celah.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-2xl overflow-hidden border border-[#3D2B20]/15 shadow-md aspect-[4/3]">
                <img
                  src="/images/burlap-beans.jpg"
                  alt="Karung goni biji kopi single origin Toraja"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="rounded-2xl overflow-hidden border border-[#3D2B20]/15 shadow-md aspect-[4/3]">
                <img
                  src="/images/craft-billiard-lounge.jpg"
                  alt="Meja biliar emerald Coffee & Cue"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            {/* Aurora Brew 3-column story links */}
            <div className="grid sm:grid-cols-3 gap-4 pt-3 border-t border-[#3D2B20]/15">
              <div>
                <div className="font-display font-bold text-base text-[#1E130D]">Cerita Kami</div>
                <p className="text-xs text-[#3D2B20]/75 mt-0.5">Kafe &amp; biliar modern Makassar</p>
                <a href="#philosophy" className="inline-block mt-1 text-xs font-bold text-[#6E4534] hover:underline">
                  Baca filosofi →
                </a>
              </div>
              <div>
                <div className="font-display font-bold text-base text-[#1E130D]">Resep &amp; HPP</div>
                <p className="text-xs text-[#3D2B20]/75 mt-0.5">19 bahan baku satuan g/ml/pcs</p>
                <button
                  type="button"
                  onClick={() => onNavigate('A4')}
                  className="inline-block mt-1 text-xs font-bold text-[#6E4534] hover:underline cursor-pointer"
                >
                  Uji editor A4 →
                </button>
              </div>
              <div>
                <div className="font-display font-bold text-base text-[#1E130D]">Meja Biliar</div>
                <p className="text-xs text-[#3D2B20]/75 mt-0.5">6 meja reguler &amp; 2 VIP lounge</p>
                <button
                  type="button"
                  onClick={() => onNavigate('K4', { posDark: true })}
                  className="inline-block mt-1 text-xs font-bold text-[#6E4534] hover:underline cursor-pointer"
                >
                  Lihat denah K4 →
                </button>
              </div>
            </div>
          </Reveal>

          {/* Right 5 cols: Aurora Brew Espresso Extraction Card + White Inset Note */}
          <Reveal delay={0.08} className="lg:col-span-5 flex flex-col justify-between rounded-[1.75rem] overflow-hidden bg-[#FBF7F2] border border-[#3D2B20]/15 shadow-xl">
            <div className="aspect-[4/3] overflow-hidden">
              <img
                src="/images/espresso-extraction.jpg"
                alt="Ekstraksi espresso crema keemasan"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-[#241710] text-[#D9A875] flex items-center justify-center shrink-0">
                <Coffee className="w-6 h-6" />
              </div>
              <div>
                <div className="font-display font-bold text-base text-[#1E130D]">
                  Rasa Presisi, Laporan Instan
                </div>
                <p className="text-xs text-[#3D2B20]/80 mt-1 leading-relaxed">
                  Setiap ekstraksi espresso otomatis mencatat pemakaian 18 g kopi &amp; 140 ml susu ke buku besar stok di server.
                </p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* =====================================================================
          4. COFFÉÉ SIGNATURE MENU 4-CARD GALLERY WITH WORKING CAROUSEL ARROWS
         ===================================================================== */}
      <section id="signature" className="relative py-20 sm:py-24 bg-[#110B08]">
        {/* Inverted subtle top wave */}
        <div className="absolute top-0 inset-x-0 overflow-hidden leading-none pointer-events-none">
          <svg viewBox="0 0 1440 36" preserveAspectRatio="none" className="w-full h-7 fill-[#EADAC8]">
            <path d="M0,0 L1440,0 L1440,14 C1280,32 1060,6 820,22 C580,36 320,8 0,24 Z" />
          </svg>
        </div>

        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 space-y-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-[#D9A875]">
                Our Signature Menu
              </p>
              <h2 className="font-display text-3xl sm:text-5xl font-bold text-[#FBF7F2] tracking-tight mt-2">
                Diracik Khusus{' '}
                <span className="italic font-normal text-[#E7C6A2]">Untuk Anda</span>
              </h2>
            </div>

            {/* Cofféé-style View Full Menu + < > Carousel Arrows */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('K3', { posDark: true })}
                className="px-4 py-2.5 rounded-full glass-dark-subtle text-xs font-bold text-[#E7C6A2] hover:border-[#D9A875]/60 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>Buka Menu Kasir</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Halaman menu sebelumnya"
                onClick={() => setMenuPage((p) => (p - 1 + totalMenuPages) % totalMenuPages)}
                className="w-10 h-10 rounded-full glass-dark-subtle flex items-center justify-center text-[#E7C6A2] hover:bg-[#D9A875] hover:text-[#140D09] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Halaman menu berikutnya"
                onClick={() => setMenuPage((p) => (p + 1) % totalMenuPages)}
                className="w-10 h-10 rounded-full glass-dark-subtle flex items-center justify-center text-[#E7C6A2] hover:bg-[#D9A875] hover:text-[#140D09] transition-colors cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={menuPage}
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -14 }}
              transition={SPRING_SNAPPY}
              className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5"
            >
              {visibleSignatureItems.map((item) => (
                <div
                  key={item.id}
                  className="group rounded-[1.5rem] bg-[#1A120D] border border-[#E7C6A2]/14 overflow-hidden flex flex-col justify-between hover:border-[#D9A875]/45 transition-colors"
                >
                  <div>
                    <div className="relative aspect-[4/3] overflow-hidden bg-[#120C09]">
                      <img
                        src={item.image}
                        alt={item.name}
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      <span className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#110B08]/85 backdrop-blur-md text-[#E7C6A2] font-mono text-[11px] font-bold border border-[#E7C6A2]/15">
                        <Star className="w-3 h-3 fill-[#D9A875] text-[#D9A875]" />
                        {item.rating}
                      </span>
                    </div>
                    <div className="p-5">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-[#D9A875]">
                        {item.category}
                      </span>
                      <h3 className="font-display font-bold text-lg text-[#FBF7F2] mt-1 leading-snug">
                        {item.name}
                      </h3>
                      <p className="text-xs text-[#F4EAE0]/65 mt-2 leading-relaxed line-clamp-2">
                        {item.notes}
                      </p>
                    </div>
                  </div>

                  <div className="px-5 pb-5 pt-3 flex items-center justify-between border-t border-white/8 mx-5 px-0">
                    <div>
                      <div className="font-mono font-bold text-base text-[#E7C6A2] tabular-nums">
                        {formatRp(item.price)}
                      </div>
                      <div className="text-[10px] font-mono text-[#5EB585]">
                        Margin {item.marginPct.toFixed(1).replace('.', ',')}%
                      </div>
                    </div>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.9 }}
                      onClick={() => onNavigate('K3', { posDark: true, addMenuId: item.id })}
                      className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-[#D9A875] text-[#E7C6A2] hover:text-[#140D09] border border-[#E7C6A2]/25 flex items-center justify-center transition-colors cursor-pointer"
                      title={`Tambah ${item.name} di Kasir`}
                    >
                      <Plus className="w-4 h-4" />
                    </motion.button>
                  </div>
                </div>
              ))}
            </motion.div>
          </AnimatePresence>
        </div>
      </section>

      {/* =====================================================================
          5. COFFÉÉ ORGANIC BLOB PHILOSOPHY + BODRIN 4-STAT STRIP
         ===================================================================== */}
      <section id="philosophy" className="py-20 sm:py-24 bg-[#0E0A08] border-t border-white/8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 grid lg:grid-cols-12 gap-12 items-center">
          <Reveal className="lg:col-span-6 space-y-6">
            <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-[#D9A875]">
              Our Philosophy
            </p>
            <h2 className="font-display text-3xl sm:text-5xl font-bold text-[#FBF7F2] leading-[1.08]">
              Lebih Dari Sekadar Kopi,
              <br />
              <span className="italic font-normal text-[#E7C6A2]">Ini Tentang Pengalaman &amp; Kontrol.</span>
            </h2>
            <p className="text-sm sm:text-base text-[#F4EAE0]/75 leading-relaxed">
              Kami percaya setiap cangkir kopi spesialti dan setiap sesi meja biliar berhak atas suasana
              hangat sekaligus pencatatan yang jujur. Server menjadi sumber kebenaran akhir untuk uang,
              stok gramasi, dan menit bermain—sementara kasir tetap melaju saat internet terputus.
            </p>

            {/* BODRIN-style 4-Stat Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-5 border-y border-white/10 tabular-nums">
              <div>
                <div className="font-display text-2xl font-bold text-[#D9A875]">8 Jam+</div>
                <div className="text-[11px] text-[#F4EAE0]/60 mt-0.5">Tahan Offline</div>
              </div>
              <div>
                <div className="font-display text-2xl font-bold text-[#D9A875]">12 Menu</div>
                <div className="text-[11px] text-[#F4EAE0]/60 mt-0.5">Resep Terukur</div>
              </div>
              <div>
                <div className="font-display text-2xl font-bold text-[#D9A875]">8 Meja</div>
                <div className="text-[11px] text-[#F4EAE0]/60 mt-0.5">6 Reguler · 2 VIP</div>
              </div>
              <div>
                <div className="font-display text-2xl font-bold text-[#D9A875]">0 Rp</div>
                <div className="text-[11px] text-[#F4EAE0]/60 mt-0.5">Selisih Tarif</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => onNavigate('A2')}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#D9A875] text-[#140D09] text-xs sm:text-sm font-extrabold hover:bg-[#E7C6A2] transition-colors cursor-pointer"
              >
                <BarChart3 className="w-4 h-4" />
                <span>Dashboard Pemilik (A2)</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => onNavigate('A4')}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full glass-dark-subtle text-[#E7C6A2] text-xs sm:text-sm font-semibold hover:border-[#D9A875]/50 transition-colors cursor-pointer"
              >
                <ChefHat className="w-4 h-4" />
                <span>Editor Resep (A4)</span>
              </motion.button>
            </div>
          </Reveal>

          {/* Right: Cofféé-inspired Organic Sculpted Photo Mask + Botanical Line Accent */}
          <Reveal delay={0.08} className="lg:col-span-6 relative flex justify-center">
            <div className="relative w-full max-w-md">
              {/* Botanical line accent behind organic shape */}
              <div
                aria-hidden="true"
                className="absolute -inset-4 rounded-full bg-[#C68B59]/12 blur-2xl"
              />
              <div className="relative overflow-hidden organic-photo-frame border border-[#D9A875]/30 shadow-2xl aspect-[4/3]">
                <img
                  src="/images/craft-barista-pour.jpg"
                  alt="Barista Coffee & Cue menuang latte art"
                  className="w-full h-full object-cover"
                />
              </div>

              {/* Floating Smoked Glass Walkthrough Trigger */}
              <button
                type="button"
                onClick={() => onNavigate('P2')}
                className="absolute -bottom-4 left-4 right-4 sm:right-auto sm:w-72 p-3.5 rounded-2xl glass-nav-dark text-left flex items-center justify-between gap-3 hover:border-[#D9A875]/50 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#D9A875]/20 text-[#D9A875] flex items-center justify-center shrink-0">
                    <QrCode className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[#FBF7F2]">Struk Digital QR (P2)</div>
                    <div className="text-[10px] text-[#F4EAE0]/65">Rincian PBJT &amp; Tarif Meja</div>
                  </div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-[#D9A875] shrink-0" />
              </button>
            </div>
          </Reveal>
        </div>
      </section>

      {/* =====================================================================
          6. INTERACTIVE DEMO ROLES + 3-MINUTE WALKTHROUGH (SMOKED GLASS)
         ===================================================================== */}
      <section id="demo-roles" className="py-20 sm:py-24 bg-smoked-stage border-t border-white/8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-12">
          <Reveal className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-[#D9A875]">
                Interactive System Demo
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#FBF7F2] mt-2">
                Masuk Sistem per Peran{' '}
                <span className="italic font-normal text-[#E7C6A2]">(1-Klik)</span>
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#F4EAE0]/70 max-w-md leading-relaxed">
              Pilih peran untuk menguji alur lengkap: Kasir offline (K3–K6), Denah meja biliar (K4),
              Dashboard Pemilik (A2), hingga Editor Resep (A4).
            </p>
          </Reveal>

          <div className="grid md:grid-cols-3 gap-5">
            {/* Pemilik */}
            <Reveal delay={0.04}>
              <div className="h-full rounded-[1.75rem] glass-dark p-6 flex flex-col justify-between hover:border-[#D9A875]/40 transition-colors">
                <div>
                  <div className="flex items-center justify-between mb-5">
                    <div className="w-11 h-11 rounded-2xl bg-[#D9A875]/18 border border-[#D9A875]/35 text-[#E7C6A2] font-display font-bold text-base flex items-center justify-center">
                      {DEMO_USERS[0].avatarInitials}
                    </div>
                    <span className="font-mono text-[11px] font-bold px-3 py-1 rounded-full bg-white/6 text-[#D9A875] border border-white/10">
                      PIN {DEMO_USERS[0].pin}
                    </span>
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-widest text-[#D9A875]">
                    {DEMO_USERS[0].roleLabel}
                  </div>
                  <h3 className="font-display text-2xl font-bold text-[#FBF7F2] mt-1">
                    {DEMO_USERS[0].name}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#F4EAE0]/70 mt-2.5 leading-relaxed">
                    {DEMO_USERS[0].summary}
                  </p>
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => onNavigate('A2')}
                  className="mt-6 w-full py-3 rounded-full bg-[#D9A875] text-[#140D09] text-xs font-extrabold hover:bg-[#E7C6A2] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <BarChart3 className="w-4 h-4" />
                  <span>Buka Dashboard (A2)</span>
                </motion.button>
              </div>
            </Reveal>

            {/* Manajer */}
            <Reveal delay={0.1}>
              <div className="h-full rounded-[1.75rem] glass-caramel p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-5">
                    <div className="w-11 h-11 rounded-2xl bg-[#110B08]/70 border border-[#E7C6A2]/30 text-[#E7C6A2] font-display font-bold text-base flex items-center justify-center">
                      {DEMO_USERS[1].avatarInitials}
                    </div>
                    <span className="font-mono text-[11px] font-bold px-3 py-1 rounded-full bg-[#110B08]/55 text-[#E7C6A2] border border-[#E7C6A2]/25">
                      PIN {DEMO_USERS[1].pin}
                    </span>
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-widest text-[#E7C6A2]">
                    {DEMO_USERS[1].roleLabel}
                  </div>
                  <h3 className="font-display text-2xl font-bold text-[#FBF7F2] mt-1">
                    {DEMO_USERS[1].name}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#F4EAE0]/80 mt-2.5 leading-relaxed">
                    {DEMO_USERS[1].summary}
                  </p>
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => onNavigate('A4')}
                  className="mt-6 w-full py-3 rounded-full bg-[#FBF7F2] text-[#140D09] text-xs font-extrabold hover:bg-[#E7C6A2] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ChefHat className="w-4 h-4" />
                  <span>Buka Editor Resep (A4)</span>
                </motion.button>
              </div>
            </Reveal>

            {/* Kasir */}
            <Reveal delay={0.16}>
              <div className="h-full rounded-[1.75rem] glass-dark p-6 flex flex-col justify-between hover:border-[#5EB585]/45 transition-colors">
                <div>
                  <div className="flex items-center justify-between mb-5">
                    <div className="w-11 h-11 rounded-2xl bg-[#1F5137]/40 border border-[#5EB585]/35 text-[#5EB585] font-display font-bold text-base flex items-center justify-center">
                      {DEMO_USERS[2].avatarInitials}
                    </div>
                    <span className="font-mono text-[11px] font-bold px-3 py-1 rounded-full bg-white/6 text-[#5EB585] border border-white/10">
                      PIN {DEMO_USERS[2].pin}
                    </span>
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-widest text-[#5EB585]">
                    {DEMO_USERS[2].roleLabel}
                  </div>
                  <h3 className="font-display text-2xl font-bold text-[#FBF7F2] mt-1">
                    {DEMO_USERS[2].name}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#F4EAE0]/70 mt-2.5 leading-relaxed">
                    {DEMO_USERS[2].summary}
                  </p>
                </div>
                <div className="mt-6 grid grid-cols-2 gap-2">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => onNavigate('K3', { posDark: true })}
                    className="py-3 px-3 rounded-full bg-[#D9A875] text-[#140D09] text-xs font-extrabold hover:bg-[#E7C6A2] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>Kasir K3</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => onNavigate('K4', { posDark: true })}
                    className="py-3 px-3 rounded-full bg-[#1F5137] text-[#FBF7F2] text-xs font-bold hover:bg-[#286847] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Timer className="w-3.5 h-3.5" />
                    <span>Meja K4</span>
                  </motion.button>
                </div>
              </div>
            </Reveal>
          </div>

          {/* 3-Step Guided Demo Walkthrough */}
          <div className="grid md:grid-cols-3 gap-4 pt-2">
            {DEMO_WALKTHROUGH_STEPS.map((st) => (
              <button
                type="button"
                key={st.id}
                onClick={() =>
                  onNavigate(st.targetScreen, {
                    posDark: st.targetScreen !== 'A4',
                    triggerOffline: st.triggerOffline,
                  })
                }
                className="text-left p-5 rounded-2xl glass-dark-subtle hover:border-[#D9A875]/45 transition-colors flex flex-col justify-between gap-3 cursor-pointer"
              >
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#D9A875]">
                    {st.stepLabel}
                  </span>
                  <div className="font-display font-bold text-base text-[#FBF7F2] mt-1">
                    {st.title}
                  </div>
                  <p className="text-xs text-[#F4EAE0]/65 mt-1.5 leading-relaxed">{st.summary}</p>
                </div>
                <span className="text-xs font-bold text-[#E7C6A2] inline-flex items-center gap-1">
                  {st.ctaLabel} <ArrowUpRight className="w-3.5 h-3.5" />
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
          7. AURORA BREW 3-PANEL DARK SHOWCASE CLOSING BAND
         ===================================================================== */}
      <section className="bg-[#0B0705] border-t border-white/10">
        <div className="max-w-6xl mx-auto grid md:grid-cols-12 items-stretch">
          {/* Left Panel: Studio Hot Latte */}
          <div className="md:col-span-4 relative min-h-[260px] overflow-hidden border-b md:border-b-0 md:border-r border-white/10">
            <img
              src="/images/seamless-hot-latte.jpg"
              alt="Rosetta latte art Coffee & Cue"
              className="w-full h-full object-cover"
            />
          </div>

          {/* Center Panel: Aurora Brew Bold Metrics + CTA */}
          <div className="md:col-span-4 p-8 sm:p-10 flex flex-col items-center justify-center text-center bg-[#140D09] space-y-6">
            <div className="grid grid-cols-3 gap-4 w-full tabular-nums">
              <div>
                <div className="font-display text-2xl sm:text-3xl font-bold text-[#FBF7F2]">16+</div>
                <div className="text-[11px] text-[#F4EAE0]/65 mt-1">Jam Buka Harian</div>
              </div>
              <div>
                <div className="font-display text-2xl sm:text-3xl font-bold text-[#FBF7F2]">90</div>
                <div className="text-[11px] text-[#F4EAE0]/65 mt-1">Hari Data Demo</div>
              </div>
              <div>
                <div className="font-display text-2xl sm:text-3xl font-bold text-[#FBF7F2]">100%</div>
                <div className="text-[11px] text-[#F4EAE0]/65 mt-1">Audit &amp; Offline</div>
              </div>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => onNavigate('K3', { posDark: true, triggerOffline: true })}
              className="px-7 py-3 rounded-lg bg-[#C68B59] hover:bg-[#D9A875] text-[#140D09] font-extrabold text-xs sm:text-sm tracking-wide transition-colors cursor-pointer"
            >
              Simulasikan Kasir Offline
            </motion.button>
          </div>

          {/* Right Panel: Roastery Pouches on Dark Walnut */}
          <div className="md:col-span-4 relative min-h-[260px] overflow-hidden border-t md:border-t-0 md:border-l border-white/10">
            <img
              src="/images/roastery-pouches.jpg"
              alt="Kemasan Biji Kopi House Blend Coffee & Cue"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* =====================================================================
          8. MULTI-COLUMN LUXURY FOOTER (BODRIN / COFFÉÉ)
         ===================================================================== */}
      <footer className="bg-[#0B0705] text-[#F4EAE0] py-12 border-t border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 grid md:grid-cols-12 gap-8 items-start">
          <div className="md:col-span-5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[#F4EAE0] p-1 flex items-center justify-center">
                <img src="/logo.png" alt="Coffee & Cue" className="w-full h-full object-contain" />
              </div>
              <div>
                <div className="font-display font-bold text-lg">Coffee &amp; Cue</div>
                <div className="text-[11px] text-[#D9A875]">{OUTLET_SETTINGS.outletName}</div>
              </div>
            </div>
            <p className="text-xs text-[#F4EAE0]/60 leading-relaxed max-w-sm">
              Sistem kasir offline-first, manajemen stok &amp; HPP resep otomatis, dan billing meja biliar berbasis waktu.
            </p>
          </div>

          <div className="md:col-span-4 space-y-2 text-xs text-[#F4EAE0]/70">
            <div className="font-bold uppercase tracking-widest text-[10px] text-[#D9A875] mb-2">
              Lokasi &amp; Jam Operasional
            </div>
            <div className="flex items-start gap-2">
              <MapPin className="w-3.5 h-3.5 text-[#D9A875] shrink-0 mt-0.5" />
              <span>{OUTLET_SETTINGS.outletAddress}</span>
            </div>
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-[#D9A875] shrink-0" />
              <span>Setiap Hari · 10.00 – 02.00 WITA</span>
            </div>
          </div>

          <div className="md:col-span-3 space-y-2.5">
            <div className="font-bold uppercase tracking-widest text-[10px] text-[#D9A875] mb-2">
              Akses Cepat 7 Layar
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['P1', 'P2', 'K3', 'K4', 'K6', 'A2', 'A4'] as ScreenId[]).map((s) => (
                <button
                  type="button"
                  key={s}
                  onClick={() => onNavigate(s)}
                  className="px-2.5 py-1 rounded-full bg-white/6 hover:bg-[#D9A875] hover:text-[#140D09] text-[11px] font-bold transition-colors cursor-pointer"
                >
                  {s}
                </button>
              ))}
            </div>
            {onToggleP1Variant && (
              <button
                type="button"
                onClick={onToggleP1Variant}
                className="text-[11px] font-semibold text-[#D9A875] hover:underline flex items-center gap-1 pt-1 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Revert ke P1 Sebelumnya</span>
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
};
