import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Clock,
  Coffee,
  Menu,
  Plus,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import type { ScreenId } from '../App';
import {
  DEMO_INGREDIENTS,
  DEMO_MENU_ITEMS,
  DEMO_RATE_PLANS,
  DEMO_WALKTHROUGH_STEPS,
  HERO_SHOWCASE_DRINKS,
  type PlayTable,
  type RecipeLine,
} from '../data/demoData';
import {
  calculateMarginPercent,
  calculateRecipeHpp,
  calculateSessionCharge,
  formatRp,
} from '../lib/engine';
import { EASE_OUT_EXPO, Reveal, SPRING_EDITORIAL, SPRING_TACTILE } from '../components/MotionPrimitives';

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
}

const PILLARS = [
  {
    icon: WifiOff,
    title: 'Kasir Tetap Jalan Saat Offline',
    desc: 'Pesanan dan pembayaran tersimpan aman di perangkat selama 8 jam lebih, lalu tersinkron otomatis tanpa data ganda.',
  },
  {
    icon: Clock,
    title: 'Pecah Tarif Biliar Otomatis',
    desc: 'Sesi yang melewati pergantian tarif siang ke malam dipecah per menit secara akurat, dengan pembulatan 15 menit.',
  },
  {
    icon: SlidersHorizontal,
    title: 'HPP Otomatis dari Resep',
    desc: 'Setiap cangkir kopi memotong bahan baku dalam satuan gram dan mililiter sehingga margin per menu selalu terlihat.',
  },
  {
    icon: ShieldCheck,
    title: 'Jejak Audit Tanpa Celah',
    desc: 'Pembatalan item, diskon di atas 10%, dan selisih kas di atas Rp10.000 wajib alasan dan tercatat permanen.',
  },
];

const SIGNATURE_IDS = ['menu-1', 'menu-5', 'menu-10', 'menu-11'];

const NAV_LINKS = [
  { href: '#signature', label: 'Menu & HPP' },
  { href: '#philosophy', label: 'Cara Kerja' },
  { href: '#demo-roles', label: 'Peran Demo' },
  { href: '#walkthrough', label: 'Panduan 3 Menit' },
];

export const P1Landing: React.FC<P1LandingProps> = ({
  onNavigate,
  tables,
  recipes,
  menuPrices,
}) => {
  const [selectedDrinkIdx, setSelectedDrinkIdx] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const menuToggleRef = useRef<HTMLButtonElement>(null);

  // Close mobile nav popover on Escape and restore focus to toggle button
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        menuToggleRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  const activeDrink = HERO_SHOWCASE_DRINKS[selectedDrinkIdx];

  const signatureItems = useMemo(
    () =>
      SIGNATURE_IDS.map((id) => DEMO_MENU_ITEMS.find((m) => m.id === id)).filter(
        (m): m is NonNullable<typeof m> => Boolean(m)
      ),
    []
  );

  // Live HPP and Margin calculation for the selected showcase drink
  const activeDrinkMetrics = useMemo(() => {
    const price = menuPrices[activeDrink.menuId] ?? activeDrink.price;
    const recipeLines = recipes[activeDrink.menuId] ?? [];
    const hpp = calculateRecipeHpp(
      recipeLines.map((line) => {
        const ing = DEMO_INGREDIENTS.find((i) => i.id === line.ingredientId);
        return { qty: line.qty, avgCostPer1000: ing?.avgCostPer1000 ?? 0 };
      })
    );
    const marginPct = calculateMarginPercent(price, hpp);
    return { price, hpp, marginPct };
  }, [activeDrink, menuPrices, recipes]);

  // Live billiard table telemetry from App state
  const liveTableSummary = useMemo(() => {
    const runningCount = tables.filter((t) => t.status !== 'available').length;
    const spotlightTable =
      tables.find((t) => t.code === 'B1' && t.session) ??
      tables.find((t) => t.session);

    if (!spotlightTable?.session) {
      return {
        runningCount,
        totalTables: tables.length,
        tableCode: 'B1',
        timeRange: 'Siap dibuka',
        amount: 0,
        hasSession: false,
      };
    }

    const charge = calculateSessionCharge({
      tableType: spotlightTable.type,
      dayType: 'weekday',
      startHour: spotlightTable.session.startHour,
      startMinute: spotlightTable.session.startMinute,
      actualMinutes: spotlightTable.session.elapsedMinutes,
      ratePlans: DEMO_RATE_PLANS,
    });

    const endTotalMin =
      spotlightTable.session.startHour * 60 +
      spotlightTable.session.startMinute +
      spotlightTable.session.elapsedMinutes;
    const endH = Math.floor((endTotalMin / 60) % 24)
      .toString()
      .padStart(2, '0');
    const endM = (endTotalMin % 60).toString().padStart(2, '0');
    const startH = spotlightTable.session.startHour.toString().padStart(2, '0');
    const startM = spotlightTable.session.startMinute.toString().padStart(2, '0');

    return {
      runningCount,
      totalTables: tables.length,
      tableCode: spotlightTable.code,
      timeRange: `${startH}.${startM}-${endH}.${endM} WITA`,
      amount: charge.totalAmount,
      hasSession: true,
    };
  }, [tables]);

  return (
    <div className="min-h-screen bg-surface-base text-ink-primary overflow-x-clip">
      {/* Skip Link for Keyboard & Screen Reader Users */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-3 focus:rounded-xl focus:bg-caramel-400 focus:text-ink-on-accent focus:text-sm focus:font-semibold"
      >
        Langsung ke konten utama
      </a>

      {/* Sticky Pill Navigation */}
      <header className="sticky top-0 z-30 pt-3 px-3 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto glass-nav-dark rounded-full px-3 sm:px-6 py-2 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <img
              src="/logo.png"
              alt="Logo Coffee & Cue"
              width={40}
              height={40}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover ring-1 ring-caramel-400/50 bg-parchment-50 shrink-0"
            />
            <div className="leading-tight min-w-0">
              <div className="font-display text-base sm:text-lg font-bold tracking-tight text-ink-primary whitespace-nowrap">
                Coffee &amp; Cue
              </div>
              <div className="hidden sm:block text-xs font-medium text-caramel-400 truncate">
                Outlet Demo Makassar
              </div>
            </div>
          </div>

          <nav
            aria-label="Navigasi utama"
            className="hidden lg:flex items-center gap-2 text-sm font-medium text-ink-primary/85"
          >
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="min-h-[44px] px-3 inline-flex items-center rounded-full hover:text-caramel-400 transition-colors"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('A2')}
              className="hidden sm:inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-full text-xs font-semibold text-ink-primary/90 hover:text-white border border-white/15 hover:border-caramel-400/45 transition-colors cursor-pointer"
            >
              <BarChart3 className="w-4 h-4 text-caramel-400" aria-hidden="true" />
              <span>Dashboard Pemilik</span>
            </button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => onNavigate('K3', { posDark: true })}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 sm:px-5 py-2 rounded-full text-xs font-semibold bg-caramel-400 text-ink-on-accent hover:bg-caramel-300 transition-colors cursor-pointer"
            >
              <span>Buka Kasir</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </motion.button>
            <button
              ref={menuToggleRef}
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-menu"
              aria-label={mobileMenuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
              className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full border border-white/15 text-ink-primary hover:border-caramel-400/50 cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Accessible Mobile Navigation Popover (< 1024px) with Backdrop & Escape */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <>
              <div
                aria-hidden="true"
                onClick={() => {
                  setMobileMenuOpen(false);
                  menuToggleRef.current?.focus();
                }}
                className="fixed inset-0 z-20 lg:hidden"
              />
              <motion.nav
                id="mobile-nav-menu"
                aria-label="Navigasi seluler"
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                className="relative z-30 lg:hidden max-w-7xl mx-auto mt-2 glass-nav-dark rounded-2xl p-3 flex flex-col gap-1"
              >
                {NAV_LINKS.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-ink-primary/90 hover:bg-white/10 hover:text-caramel-400 flex items-center justify-between"
                  >
                    <span>{link.label}</span>
                    <ArrowRight className="w-4 h-4 text-caramel-400" aria-hidden="true" />
                  </a>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate('A2');
                  }}
                  className="sm:hidden min-h-[44px] px-4 rounded-xl text-sm font-semibold text-caramel-300 hover:bg-white/10 flex items-center gap-2 text-left cursor-pointer"
                >
                  <BarChart3 className="w-4 h-4 text-caramel-400" aria-hidden="true" />
                  <span>Dashboard Pemilik</span>
                </button>
              </motion.nav>
            </>
          )}
        </AnimatePresence>
      </header>

      <main id="main-content">
        {/* SECTION 1: HERO (Mobile-safe grid-cols-1 + min-w-0, POS/HPP/Billiard Value Prop) */}
        <section
          aria-labelledby="hero-heading"
          className="relative pt-8 sm:pt-12 pb-16 sm:pb-24 px-4 sm:px-6 lg:px-8"
        >
          <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left Column: Product Value Proposition */}
            <div className="lg:col-span-6 min-w-0 space-y-6">
              <div className="inline-flex flex-wrap items-center gap-2 max-w-full px-3.5 py-1.5 rounded-2xl sm:rounded-full bg-surface-card border border-caramel-400/25 text-xs font-medium text-caramel-300">
                <Sparkles className="w-3.5 h-3.5 text-caramel-400 shrink-0" aria-hidden="true" />
                <span>Demo Portofolio · Coffee &amp; Cue Makassar (Outlet Fiktif)</span>
              </div>

              <h1
                id="hero-heading"
                className="font-display text-4xl sm:text-5xl xl:text-[3.5rem] font-bold leading-[1.1] tracking-tight text-ink-primary text-balance"
              >
                Kasir Offline, HPP Resep &amp; Billing Biliar dalam Satu Sistem
              </h1>

              <p className="text-base sm:text-lg text-ink-primary/80 leading-relaxed max-w-xl text-pretty">
                Dirancang untuk kafe dan lounge biliar skala UMKM: kasir tetap beroperasi saat WiFi
                putus, HPP (Harga Pokok Penjualan) terhitung otomatis per gram resep, dan tarif meja
                siang-malam dipecah presisi tanpa salah hitung.
              </p>

              {/* Focused Primary & Guided Demo Actions */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.98 }}
                  transition={SPRING_TACTILE}
                  onClick={() => onNavigate('K3', { posDark: true })}
                  className="inline-flex items-center gap-2 min-h-[48px] px-6 py-3 rounded-full bg-caramel-400 text-ink-on-accent text-sm font-semibold hover:bg-caramel-300 transition-colors cursor-pointer"
                >
                  <span>Coba Kasir Sekarang</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </motion.button>
                <a
                  href="#walkthrough"
                  className="inline-flex items-center gap-2 min-h-[48px] px-5 py-3 rounded-full bg-surface-card text-ink-primary text-sm font-semibold border border-caramel-400/30 hover:border-caramel-400/60 transition-colors"
                >
                  <BookOpen className="w-4 h-4 text-caramel-400" aria-hidden="true" />
                  <span>Mulai Panduan 3 Menit</span>
                </a>
              </div>

              {/* Compact Secondary Receipt Link */}
              <div className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-4 text-xs text-ink-primary/80">
                <button
                  type="button"
                  onClick={() => onNavigate('P2')}
                  className="inline-flex items-center gap-1.5 min-h-[44px] text-caramel-300 hover:text-caramel-400 underline cursor-pointer font-medium"
                >
                  <QrCode className="w-4 h-4" aria-hidden="true" />
                  <span>Lihat Contoh Struk Digital QR</span>
                </button>
                <a
                  href="#demo-roles"
                  className="inline-flex items-center gap-1 min-h-[44px] text-ink-primary/80 hover:text-caramel-400 font-medium"
                >
                  <span>Atau pilih peran demo (Pemilik, Manajer, Kasir)</span>
                </a>
              </div>
            </div>

            {/* Right Column: Live Interactive Menu HPP & Billiard Billing Preview */}
            <div className="lg:col-span-6 min-w-0 space-y-4">
              <div className="surface-card rounded-3xl p-4 sm:p-5">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  <div className="sm:col-span-5 relative rounded-2xl overflow-hidden bg-surface-elevated border border-white/10 aspect-square">
                    <AnimatePresence mode="wait">
                      <motion.img
                        key={activeDrink.id}
                        src={activeDrink.image}
                        alt={activeDrink.title}
                        width={640}
                        height={640}
                        fetchPriority="high"
                        initial={{ opacity: 0.7, scale: 0.98 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0.7, scale: 1.02 }}
                        transition={SPRING_EDITORIAL}
                        className="w-full h-full object-cover"
                      />
                    </AnimatePresence>
                  </div>

                  <div className="sm:col-span-7 min-w-0 space-y-3" aria-live="polite">
                    <div>
                      <h2 className="font-display text-xl sm:text-2xl font-bold text-ink-primary text-balance">
                        {activeDrink.title}
                      </h2>
                      <p className="text-xs text-caramel-300 mt-0.5 text-pretty">
                        Pratinjau Resep &amp; Margin · {activeDrink.tagline}
                      </p>
                    </div>

                    {/* Flat Divided Metric Strip (Zero Nested Cards) */}
                    <div className="grid grid-cols-3 divide-x divide-white/10 pt-3 border-t border-white/10">
                      <div className="pr-2">
                        <div className="text-xs text-ink-primary/75">Harga Jual</div>
                        <div className="text-sm font-bold text-ink-primary tabular-nums mt-0.5">
                          {formatRp(activeDrinkMetrics.price)}
                        </div>
                      </div>
                      <div className="px-2.5">
                        <div className="text-xs text-ink-primary/75">HPP Resep</div>
                        <div className="text-sm font-bold text-caramel-300 tabular-nums mt-0.5">
                          {formatRp(activeDrinkMetrics.hpp)}
                        </div>
                      </div>
                      <div className="pl-2.5">
                        <div className="text-xs text-ink-primary/75">Margin</div>
                        <div className="text-sm font-bold text-felt-400 tabular-nums mt-0.5">
                          {activeDrinkMetrics.marginPct.toFixed(1).replace('.', ',')}%
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('A4', { selectRecipeMenuId: activeDrink.menuId })
                      }
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-surface-elevated border border-caramel-400/30 text-xs font-semibold text-caramel-300 hover:border-caramel-400/60 hover:text-caramel-400 transition-colors cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Ubah Takaran Resep Ini</span>
                    </button>
                  </div>
                </div>

                {/* 4-Drink Switcher Bar (Above-fold eager thumbs, no mid-word truncation) */}
                <div
                  role="group"
                  aria-label="Pilih menu untuk pratinjau HPP dan margin"
                  className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4 pt-4 border-t border-white/10"
                >
                  {HERO_SHOWCASE_DRINKS.map((drink, idx) => {
                    const active = idx === selectedDrinkIdx;
                    return (
                      <button
                        key={drink.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedDrinkIdx(idx)}
                        className={`min-h-[48px] flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-caramel-400/15 border-caramel-400 text-ink-primary'
                            : 'bg-surface-base/70 border-white/10 text-ink-primary/80 hover:border-caramel-400/40'
                        }`}
                      >
                        <img
                          src={drink.image}
                          alt=""
                          aria-hidden="true"
                          width={32}
                          height={32}
                          decoding="async"
                          className="w-8 h-8 rounded-lg object-cover shrink-0"
                        />
                        <span className="text-xs font-semibold leading-tight line-clamp-2">
                          {drink.shortName}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Billiard Split-Rate Strip (Computed from App state) */}
              <button
                type="button"
                onClick={() => onNavigate('K4', { posDark: true })}
                className="w-full min-h-[64px] surface-card rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:border-felt-400/45 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Clock className="w-5 h-5 text-felt-400 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="w-2 h-2 rounded-full bg-felt-400 shrink-0" aria-hidden="true" />
                      <span className="text-xs font-semibold text-felt-400">
                        Meja {liveTableSummary.tableCode} · {liveTableSummary.timeRange}
                      </span>
                      <span className="text-xs text-ink-primary/75 tabular-nums">
                        ({liveTableSummary.runningCount}/{liveTableSummary.totalTables} Meja Aktif)
                      </span>
                    </div>
                    <div className="text-xs text-ink-primary/80 truncate mt-0.5">
                      Pecah tarif siang &amp; malam otomatis per menit
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-bold text-ink-primary tabular-nums">
                    {liveTableSummary.hasSession ? formatRp(liveTableSummary.amount) : 'Kosong'}
                  </div>
                  <div className="text-xs text-caramel-300 font-medium">Buka Denah</div>
                </div>
              </button>
            </div>
          </div>
        </section>

        {/* SECTION 2: 4 CORE CAPABILITIES (Warm Parchment Band, inline icons - zero icon-tile-stack) */}
        <section
          aria-label="Keunggulan utama sistem"
          className="bg-parchment-band py-14 sm:py-16 px-4 sm:px-6 lg:px-8 border-y border-caramel-400/25"
        >
          <div className="max-w-7xl mx-auto">
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8">
              {PILLARS.map((p, idx) => {
                const Icon = p.icon;
                return (
                  <Reveal key={p.title} delay={idx * 0.04} className="space-y-2.5">
                    <div className="flex items-center gap-2.5">
                      <Icon className="w-5 h-5 text-caramel-600 shrink-0" aria-hidden="true" />
                      <h2 className="font-display text-lg font-bold text-ink-parchment text-balance">
                        {p.title}
                      </h2>
                    </div>
                    <p className="text-sm text-ink-parchment/85 leading-relaxed text-pretty">
                      {p.desc}
                    </p>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        {/* SECTION 3: SIGNATURE MENU (Explicit cross-screen CTA + tax-exclusive note) */}
        <section
          id="signature"
          aria-labelledby="signature-heading"
          className="py-16 sm:py-24 px-4 sm:px-6 lg:px-8"
        >
          <div className="max-w-7xl mx-auto">
            <Reveal className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
              <div className="space-y-2">
                <h2
                  id="signature-heading"
                  className="font-display text-3xl sm:text-4xl font-bold text-ink-primary text-balance"
                >
                  Menu Demo Siap Coba di Kasir
                </h2>
                <p className="text-sm sm:text-base text-ink-primary/80 max-w-2xl text-pretty">
                  Pilih menu untuk langsung memasukkannya ke keranjang kasir dan melihat potongan
                  stok resep serta perhitungan pajak PBJT (Pajak Barang dan Jasa Tertentu).
                </p>
                <p className="text-xs text-caramel-300">
                  Harga menu belum termasuk biaya servis 5% dan PBJT 10%.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('K3', { posDark: true })}
                className="self-start sm:self-auto inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-full border border-caramel-400/35 text-sm font-semibold text-caramel-300 hover:border-caramel-400 hover:text-caramel-400 transition-colors cursor-pointer shrink-0"
              >
                <span>Lihat 12 Menu di Kasir</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </Reveal>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {signatureItems.map((item, idx) => (
                <Reveal key={item.id} delay={idx * 0.04}>
                  <article className="surface-card rounded-3xl overflow-hidden flex flex-col h-full">
                    <div className="relative h-52 overflow-hidden bg-surface-elevated">
                      <img
                        src={item.image}
                        alt={item.name}
                        width={480}
                        height={320}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-5 flex-1 flex flex-col">
                      <span className="text-xs font-medium text-caramel-400">
                        {item.category}
                      </span>
                      <h3 className="font-display text-lg font-bold text-ink-primary mt-1 leading-snug text-balance">
                        {item.name}
                      </h3>
                      <p className="text-sm text-ink-primary/75 mt-2 leading-relaxed line-clamp-2 text-pretty">
                        {item.notes}
                      </p>
                    </div>
                    <div className="mx-5 pb-5 pt-3 flex items-center justify-between gap-2 border-t border-white/10">
                      <div className="text-base font-bold text-ink-primary tabular-nums">
                        {formatRp(menuPrices[item.id] ?? item.price)}
                      </div>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() =>
                          onNavigate('K3', { posDark: true, addMenuId: item.id })
                        }
                        aria-label={`Tambah ${item.name} dan buka kasir`}
                        className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-full bg-caramel-400/15 border border-caramel-400/45 text-xs font-semibold text-caramel-300 hover:bg-caramel-400 hover:text-ink-on-accent transition-colors cursor-pointer shrink-0"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        <span>Coba di Kasir</span>
                      </motion.button>
                    </div>
                  </article>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 4: CARA KERJA & KONTEKS OUTLET DEMO (Borderless Editorial Stats) */}
        <section
          id="philosophy"
          aria-labelledby="philosophy-heading"
          className="py-16 sm:py-24 px-4 sm:px-6 lg:px-8 border-t border-white/10"
        >
          <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <Reveal className="lg:col-span-6 min-w-0 grid grid-cols-2 sm:grid-cols-12 gap-3.5 items-stretch">
              <div className="col-span-1 sm:col-span-7 rounded-3xl overflow-hidden border border-white/10 bg-surface-elevated">
                <img
                  src="/images/craft-barista-pour.jpg"
                  alt="Barista menyeduh espresso di bar Coffee & Cue Makassar"
                  width={560}
                  height={640}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-56 sm:h-full object-cover"
                />
              </div>
              <div className="col-span-1 sm:col-span-5 flex flex-col gap-3.5">
                <div className="rounded-3xl overflow-hidden border border-white/10 bg-surface-elevated flex-1">
                  <img
                    src="/images/craft-billiard-lounge.jpg"
                    alt="Suasana lounge meja biliar Coffee & Cue"
                    width={420}
                    height={360}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-56 sm:h-full object-cover"
                  />
                </div>
                <div className="hidden sm:block surface-card rounded-2xl p-4">
                  <div className="text-xs font-semibold text-caramel-400">
                    Outlet Demo · Makassar
                  </div>
                  <div className="font-display text-base font-bold text-ink-primary mt-1">
                    6 Meja Reguler &amp; 2 VIP Lounge
                  </div>
                  <div className="text-xs text-ink-primary/80 mt-1">
                    Hari operasional 06.00-06.00 WITA
                  </div>
                </div>
              </div>
              <div className="col-span-2 sm:hidden surface-card rounded-2xl p-4">
                <div className="text-xs font-semibold text-caramel-400">
                  Outlet Demo · Makassar
                </div>
                <div className="font-display text-lg font-bold text-ink-primary mt-1">
                  6 Meja Reguler &amp; 2 VIP Lounge
                </div>
                <div className="text-xs text-ink-primary/80 mt-1">
                  Hari operasional 06.00-06.00 WITA
                </div>
              </div>
            </Reveal>

            <Reveal delay={0.05} className="lg:col-span-6 min-w-0 space-y-6">
              <h2
                id="philosophy-heading"
                className="font-display text-3xl sm:text-4xl font-bold leading-tight text-ink-primary text-balance"
              >
                Dibangun untuk Ritme Operasional Kafe dan Biliar yang Nyata
              </h2>
              <p className="text-base text-ink-primary/80 leading-relaxed text-pretty">
                Usaha kafe-biliar kerap kehilangan margin karena catatan stok manual, salah hitung
                tarif malam, atau kasir terhenti saat WiFi putus. Prototipe ini mensimulasikan
                outlet fiktif <strong className="text-ink-primary">Coffee &amp; Cue Makassar</strong>{' '}
                dengan 90 hari data realistis untuk membuktikan alur operasional dari kasir hingga
                laporan pemilik.
              </p>

              {/* Open Hairline Stat Row (breaks dark-card monotony, fixes Rp0 formatting) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 pt-5 border-t border-white/10">
                {[
                  { val: '8 Meja', sub: '6 Reguler & 2 VIP' },
                  { val: '12 Menu', sub: '19 Bahan Baku' },
                  { val: '8 Jam+', sub: 'Tahan Offline' },
                  { val: 'Rp0', sub: 'Selisih Tarif' },
                ].map((s) => (
                  <div key={s.val}>
                    <div className="font-display text-2xl font-bold text-caramel-400 tabular-nums">
                      {s.val}
                    </div>
                    <div className="text-xs text-ink-primary/80 mt-1">{s.sub}</div>
                  </div>
                ))}
              </div>
            </Reveal>
          </div>
        </section>

        {/* SECTION 5: AUTHORITATIVE 3-ROLE DEMO LAUNCHPAD (No boxed icon-tile-stack) */}
        <section
          id="demo-roles"
          aria-labelledby="roles-heading"
          className="bg-smoked-stage py-16 sm:py-24 px-4 sm:px-6 lg:px-8 border-t border-white/10"
        >
          <div className="max-w-7xl mx-auto">
            <Reveal className="max-w-2xl space-y-2 mb-10">
              <h2
                id="roles-heading"
                className="font-display text-3xl sm:text-4xl font-bold text-ink-primary text-balance"
              >
                Masuk Demo per Peran Tanpa Login
              </h2>
              <p className="text-base text-ink-primary/80 text-pretty">
                Pilih peran untuk mencoba alur kerja sesuai hak akses: semua kalkulasi uang, pajak
                PBJT, tarif meja, dan HPP berjalan langsung di browser.
              </p>
            </Reveal>

            <div className="grid md:grid-cols-3 gap-6">
              {/* Role 1: Pemilik */}
              <Reveal delay={0.03}>
                <div className="surface-card rounded-3xl p-6 flex flex-col justify-between h-full">
                  <div>
                    <h3 className="font-display text-2xl font-bold text-ink-primary text-balance">
                      Andi Pratama
                    </h3>
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-caramel-400 mt-1.5">
                      <BarChart3 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Back-Office · Pemilik Usaha</span>
                    </div>
                    <p className="text-sm text-ink-primary/80 mt-3 leading-relaxed text-pretty">
                      Pantau omzet harian, perbandingan pendapatan F&amp;B vs. meja biliar, menu
                      dengan margin terendah, serta log pembatalan dan selisih kas.
                    </p>
                  </div>
                  <div className="mt-6 pt-4 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => onNavigate('A2')}
                      className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-caramel-400 text-ink-on-accent text-sm font-semibold hover:bg-caramel-300 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>Buka Dashboard Pemilik</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </Reveal>

              {/* Role 2: Manajer */}
              <Reveal delay={0.07}>
                <div className="surface-card rounded-3xl p-6 flex flex-col justify-between h-full">
                  <div>
                    <h3 className="font-display text-2xl font-bold text-ink-primary text-balance">
                      Rina Kusuma
                    </h3>
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-caramel-300 mt-1.5">
                      <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Back-Office · Manajer Outlet</span>
                    </div>
                    <p className="text-sm text-ink-primary/80 mt-3 leading-relaxed text-pretty">
                      Susun resep menu per gram, pantau perubahan HPP dan margin seketika, serta
                      kelola stok minimum dan otorisasi diskon di atas 10%.
                    </p>
                  </div>
                  <div className="mt-6 pt-4 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => onNavigate('A4')}
                      className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-surface-elevated border border-caramel-400/45 text-caramel-300 text-sm font-semibold hover:bg-caramel-400 hover:text-ink-on-accent transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>Buka Editor Resep &amp; HPP</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </Reveal>

              {/* Role 3: Kasir */}
              <Reveal delay={0.11}>
                <div className="surface-card rounded-3xl p-6 flex flex-col justify-between h-full">
                  <div>
                    <h3 className="font-display text-2xl font-bold text-ink-primary text-balance">
                      Sari Dewi
                    </h3>
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-felt-400 mt-1.5">
                      <Coffee className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>POS Lantai · Kasir Shift Sore</span>
                    </div>
                    <p className="text-sm text-ink-primary/80 mt-3 leading-relaxed text-pretty">
                      Layani pesanan dine-in atau takeaway, buka dan pindahkan meja biliar, terima
                      pembayaran campuran, dan uji mode offline saat koneksi terputus.
                    </p>
                  </div>
                  <div className="mt-6 pt-4 border-t border-white/10 grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => onNavigate('K3', { posDark: true })}
                      className="min-h-[48px] px-3 py-3 rounded-2xl bg-felt-600 text-ink-primary text-sm font-semibold hover:bg-felt-500 transition-colors cursor-pointer"
                    >
                      Buka Kasir
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('K4', { posDark: true })}
                      className="min-h-[48px] px-3 py-3 rounded-2xl bg-surface-elevated border border-white/15 text-ink-primary text-sm font-semibold hover:border-felt-400/50 transition-colors cursor-pointer"
                    >
                      Denah Meja
                    </button>
                  </div>
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* SECTION 6: 3-MINUTE GUIDED DEMO WALKTHROUGH (Elevated Tonal Band) */}
        <section
          id="walkthrough"
          aria-labelledby="walkthrough-heading"
          className="bg-roast-900 py-16 sm:py-24 px-4 sm:px-6 lg:px-8 border-t border-white/10"
        >
          <div className="max-w-7xl mx-auto">
            <Reveal className="max-w-2xl space-y-2 mb-10">
              <h2
                id="walkthrough-heading"
                className="font-display text-3xl sm:text-4xl font-bold text-ink-primary text-balance"
              >
                Skenario Demo 3 Menit Tanpa Pendampingan
              </h2>
              <p className="text-base text-ink-primary/80 text-pretty">
                Ikuti tiga skenario inti berikut untuk menguji langsung ketahanan offline, pecah
                tarif biliar, dan perhitungan HPP otomatis.
              </p>
            </Reveal>

            <div className="grid md:grid-cols-3 gap-6 mb-14">
              {DEMO_WALKTHROUGH_STEPS.map((step, idx) => (
                <Reveal key={step.id} delay={idx * 0.04}>
                  <div className="border-t-2 border-caramel-400/40 pt-5 h-full flex flex-col justify-between">
                    <div>
                      <div className="inline-flex items-center gap-2 text-xs font-semibold text-caramel-400 mb-2">
                        <BookOpen className="w-4 h-4" aria-hidden="true" />
                        <span>{step.stepLabel}</span>
                      </div>
                      <h3 className="font-display text-xl font-bold text-ink-primary text-balance">
                        {step.title}
                      </h3>
                      <p className="text-sm text-ink-primary/80 leading-relaxed mt-2.5 text-pretty">
                        {step.summary}
                      </p>
                    </div>
                    <div className="mt-5 pt-3">
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(step.targetScreen, {
                            posDark: step.targetScreen !== 'A4' ? true : undefined,
                            triggerOffline: step.triggerOffline,
                          })
                        }
                        className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-caramel-300 hover:text-caramel-400 transition-colors cursor-pointer"
                      >
                        <span>{step.ctaLabel}</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>

            {/* Closing CTA Card (Mobile-safe relative overlay) */}
            <Reveal>
              <div className="relative rounded-3xl overflow-hidden border border-caramel-400/30">
                <img
                  src="/images/lounge-interior.jpg"
                  alt="Suasana lounge biliar dan kafe Coffee & Cue"
                  width={1280}
                  height={520}
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="relative z-10 min-h-[20rem] bg-gradient-to-r from-surface-base/95 via-surface-base/85 to-surface-base/60 flex items-center p-6 sm:p-10 lg:p-12">
                  <div className="max-w-xl space-y-4">
                    <h2 className="font-display text-2xl sm:text-4xl font-bold text-ink-primary leading-tight text-balance">
                      Uji Kasir Offline &amp; Billing Meja Biliar Sekarang
                    </h2>
                    <p className="text-sm sm:text-base text-ink-primary/85 text-pretty">
                      Mulai langsung simulasi kasir dalam mode terputus dari internet, atau lihat
                      contoh struk digital pelanggan melalui QR.
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate('K3', { posDark: true, triggerOffline: true })
                        }
                        className="inline-flex items-center gap-2 min-h-[48px] px-5 py-3 rounded-full bg-caramel-400 text-ink-on-accent text-sm font-semibold hover:bg-caramel-300 transition-colors cursor-pointer"
                      >
                        <WifiOff className="w-4 h-4" aria-hidden="true" />
                        <span>Mulai Simulasi Kasir Offline</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('P2')}
                        className="inline-flex items-center gap-2 min-h-[48px] px-5 py-3 rounded-full bg-surface-card/90 text-ink-primary text-sm font-semibold border border-white/20 hover:border-caramel-400/60 transition-colors cursor-pointer"
                      >
                        <QrCode className="w-4 h-4 text-caramel-400" aria-hidden="true" />
                        <span>Lihat Contoh Struk Digital</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </section>
      </main>

      {/* Clean Footer with Honest Fictional Portfolio Attribution */}
      <footer className="border-t border-white/10 py-10 px-4 sm:px-6 lg:px-8 bg-roast-950">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="Logo Coffee & Cue"
              width={40}
              height={40}
              loading="lazy"
              decoding="async"
              className="w-10 h-10 rounded-full object-cover ring-1 ring-caramel-400/40 bg-parchment-50 shrink-0"
            />
            <div>
              <div className="font-display font-bold text-ink-primary">Coffee &amp; Cue</div>
              <div className="text-xs text-ink-primary/75">
                Demo Portofolio Interaktif · Coffee &amp; Cue Makassar adalah outlet fiktif dengan
                data simulasi 90 hari.
              </div>
            </div>
          </div>

          <div className="text-xs text-ink-primary/75">
            Zona Waktu WITA (UTC+8) · Format Rupiah (IDR)
          </div>
        </div>
      </footer>
    </div>
  );
};
