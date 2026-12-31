import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import {
  ChevronLeft,
  ChevronRight,
  Menu,
  Search,
  Star,
  X,
} from 'lucide-react';

gsap.registerPlugin(ScrollTrigger, useGSAP);
import {
  DEFAULT_MENU_CATEGORIES,
  DEFAULT_PUBLIC_RATE_PLANS,
  DEFAULT_PUBLIC_TABLES,
  DEMO_MENU_ITEMS,
  fetchPublicCatalog,
  formatPublicRateSubtitle,
  OUTLET_SETTINGS,
  type MenuCategory,
  type PublicMenuItem,
  type PublicOutletInfo,
  type PublicRatePlanItem,
  type PublicTablesSummary,
} from '../lib/publicCatalog.js';
import { formatRp } from '../lib/api.js';
import { HeroDrinkOrnaments, type OrnamentTheme } from '../components/HeroDrinkOrnaments.js';

const IS_DEMO_MODE =
  import.meta.env.VITE_DEMO_MODE === 'true' ||
  (import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== 'false');

interface P1LandingProps {
  onOpenAdmin: () => void;
  onOpenReceiptDemo: () => void;
  menuPrices?: Record<string, number>;
}

interface HeroDrinkItem {
  id: string;
  menuId: string;
  shortLabel: string;
  title: string;
  watermark: string;
  brewNote: string;
  tastingNotes: string;
  origin: string;
  image: string;
  alt: string;
  ornament: OrnamentTheme;
  stageSizeClass?: string;
}

const HERO_DRINKS: HeroDrinkItem[] = [
  {
    id: 'drink-palm',
    menuId: 'menu-1',
    shortLabel: 'Palm Latte',
    title: 'Velvet Palm Espresso Latte',
    watermark: 'Velvet Palm Latte',
    brewNote: 'Double Ristretto, Disajikan Dingin',
    tastingNotes:
      'Dua shot Toraja Sapan di atas susu segar dingin dan gula aren organik. Lembut dan seimbang.',
    origin: 'Toraja Sapan, 18g dose',
    image: '/images/v2/hero-iced-palm-latte-cutout.webp',
    alt: 'Gelas tinggi Velvet Palm Espresso Latte dingin dengan pusaran crema dan krim kocok',
    ornament: 'coffee',
  },
  {
    id: 'drink-rosetta',
    menuId: 'menu-2',
    shortLabel: 'Hot Rosetta',
    title: 'Artisan Rosetta Caffe Latte',
    watermark: 'Artisan Rosetta',
    brewNote: 'Microfoam Hangat, Cangkir Keramik',
    tastingNotes:
      'House blend medium-dark dengan susu steam 62 derajat Celsius untuk tekstur sutra cokelat panggang.',
    origin: 'Toraja & Flores Bajawa',
    image: '/images/v2/hero-hot-rosetta-latte-cutout.webp',
    alt: 'Cangkir keramik stoneware berisi Artisan Rosetta Caffe Latte hangat dengan latte art rosetta',
    ornament: 'coffee',
  },
  {
    id: 'drink-matcha',
    menuId: 'menu-5',
    shortLabel: 'Matcha Cloud',
    title: 'Ceremonial Uji Matcha Oat',
    watermark: 'Uji Matcha Oat',
    brewNote: 'First-Harvest Uji, Oat Barista',
    tastingNotes:
      'Matcha seremonial dikocok tangan dengan chasen bambu di atas susu oat dingin. Bersih dan lembut.',
    origin: 'Uji Kyoto, 4g ceremonial',
    image: '/images/v2/hero-matcha-cloud-cutout.webp',
    alt: 'Gelas tinggi Ceremonial Uji Matcha Oat berlapis hijau pekat dan susu oat dingin',
    ornament: 'matcha',
  },
  {
    id: 'drink-coldbrew',
    menuId: 'menu-3',
    shortLabel: 'Cold Brew',
    title: 'Cold Brew Citrus Tonic',
    watermark: 'Cold Brew Citrus',
    brewNote: 'Seduh Dingin 18 Jam, Sparkling',
    tastingNotes:
      'Ekstraksi dingin 18 jam bersama air tonik dingin dan irisan jeruk kering. Ringan dan menyegarkan.',
    origin: 'Single Origin Gayo Washed',
    image: '/images/v2/hero-coldbrew-citrus-cutout.webp',
    alt: 'Gelas Cold Brew Citrus Tonic dengan balok es bening dan irisan jeruk',
    ornament: 'citrus',
    stageSizeClass: 'max-w-[78%] max-h-[78%]',
  },
];

function buildWhatsAppHref(phone: string, text?: string): string {
  const digits = phone.replace(/\D/g, '');
  const normalized = digits.startsWith('0')
    ? `62${digits.slice(1)}`
    : digits.startsWith('62')
      ? digits
      : digits.length > 0
        ? `62${digits}`
        : '628114402880';
  return text
    ? `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`
    : `https://wa.me/${normalized}`;
}

function formatBpsPct(bps: number): string {
  const pct = bps / 100;
  return Number.isInteger(pct) ? String(pct) : pct.toFixed(1).replace('.', ',');
}

function buildStoryChapters(outlet: PublicOutletInfo, tables: PublicTablesSummary) {
  return [
    {
      id: 'roast',
      bannerTitle: 'Sangrai Harian Toraja',
      bannerSub: 'Batch kecil tiap pekan untuk crema pekat',
      bannerImage: '/images/v2/story-roast-beans.webp',
      heading: 'Tentang Suasana',
      subtitle: 'Kopi Sangrai Gelap, Permainan Presisi',
      body: `Di ${outlet.outletAddress}, ${outlet.outletName} menyatukan bar espresso single-origin Toraja Sapan dengan ${tables.totalCount} meja biliar 9-feet dalam satu ruang hangat. Pencahayaan terarah di atas meja slate, aroma sangrai gelap dari bar, dan sajian segar berjalan harmonis menemani obrolan maupun permainan.`,
      photo: '/images/v2/story-espresso-pull.webp',
      photoAlt:
        'Ekstraksi double espresso berwarna keemasan mengalir dari portafilter ke cangkir keramik',
      photoTag: 'Bar Espresso · Toraja Sapan 18g',
    },
    {
      id: 'biliar',
      bannerTitle: `${tables.totalCount} Meja Slate 9-Feet`,
      bannerSub: `${tables.regularCount} meja reguler & ${tables.vipCount} ruang VIP privat`,
      bannerImage: '/images/v2/story-billiard-lounge.webp',
      heading: 'Lantai Biliar',
      subtitle: 'Felt Hijau Zamrud & Lampu Kuningan',
      body: `${tables.regularCount} meja reguler berlapis felt hijau dan ${tables.vipCount} ruang VIP berlapis felt burgundy siap menemani sesi santai hingga pukul ${outlet.closeTime} WITA. Tarif dihitung transparan dengan minimum ${outlet.sessionMinimumMinutes} menit dan pembulatan ${outlet.sessionRoundUpMinutes} menit tanpa biaya tersembunyi.`,
      photo: '/images/v2/story-billiard-lounge.webp',
      photoAlt:
        'Meja biliar 9-feet berlapis felt hijau zamrud dengan lampu gantung kuningan dan secangkir espresso',
      photoTag: `Lantai Biliar · ${tables.totalCount} Meja Slate`,
    },
    {
      id: 'ruang-vip',
      bannerTitle: 'Ruang VIP & Acara Privat',
      bannerSub: 'Nyaman untuk turnamen mini, komunitas & kumpul tim',
      bannerImage: '/images/v2/story-espresso-pull.webp',
      heading: 'Lounge Privat & Sajian Meja',
      subtitle: 'Pesan Kopi & Hidangan Langsung ke Meja Main',
      body: `Nikmati kenyamanan ruang VIP privat, Wi-Fi cepat, serta layanan antar kopi signature dan hidangan hangat langsung ke sisi meja biliar Anda. Cocok untuk pertandingan persahabatan, kumpul komunitas, hingga acara privat kantor sampai larut malam.`,
      photo: '/images/v2/story-roast-beans.webp',
      photoAlt: 'Biji kopi sangrai Toraja Sapan di dalam karung goni di atas meja kayu walnut',
      photoTag: `Buka Setiap Hari · ${outlet.openTime}-${outlet.closeTime} WITA`,
    },
  ];
}

const NAV_LINKS = [
  { href: '#racikan', label: 'Racikan' },
  { href: '#cerita', label: 'Cerita' },
  { href: '#menu', label: 'Menu' },
  { href: '#biliar', label: 'Biliar' },
];

const CUSTOMER_REVIEWS = [
  {
    id: 'rev-1',
    name: 'Raka Pratama',
    role: 'Komunitas Biliar Makassar',
    initials: 'RP',
    rating: 5,
    tag: 'Meja B2 · Palm Latte',
    date: '1 minggu lalu',
    quote:
      'Bola jalan rata banget di meja 9-feet mereka, pencahayaan lampu kuningannya juga pas di mata. Pesan Velvet Palm Latte langsung diantar ke pinggir meja, karamel gula arennya bersih.',
  },
  {
    id: 'rev-2',
    name: 'Andi Nurul Aisyah',
    role: 'Desainer Interior, Panakkukang',
    initials: 'AN',
    rating: 5,
    tag: 'Uji Matcha Oat',
    date: '2 minggu lalu',
    quote:
      'Jarang ada tempat biliar yang kopinya seserius ini. Ceremonial Uji Matcha Oat-nya pekat dan tidak kemanisan, suasananya juga tenang buat kerja sore sebelum jam ramai malam.',
  },
  {
    id: 'rev-3',
    name: 'Hendra Wijaya',
    role: 'Pengunjung Ruang VIP',
    initials: 'HW',
    rating: 5,
    tag: 'Ruang VIP Burgundy',
    date: '2 minggu lalu',
    quote:
      'Booking Ruang VIP-1 buat kumpul kantor Jumat malam. Felt burgundy-nya mulus, ruangannya privat, dan Cold Brew Citrus Tonic benar-benar segar menemani main sampai tengah malam.',
  },
  {
    id: 'rev-4',
    name: 'Siti Rahma',
    role: 'Penikmat Single-Origin',
    initials: 'SR',
    rating: 5,
    tag: 'Hot Rosetta · Tiramisu',
    date: '3 minggu lalu',
    quote:
      'Habis sunset di Pantai Losari mampir ke sini. Artisan Rosetta pakai biji Toraja Sapan punya body tebal dengan aroma cokelat panggang, pas banget dipadukan sama Tiramisu Espresso.',
  },
  {
    id: 'rev-5',
    name: 'Fajar Ramadhan',
    role: 'Pemain Reguler Akhir Pekan',
    initials: 'FR',
    rating: 5,
    tag: 'Reguler Malam · Meja B4',
    date: '1 bulan lalu',
    quote:
      'Tarif per jamnya jelas dari awal dan buka sampai jam 2 pagi. Stik house-nya terawat, meja rapi, jadi betah main beberapa frame bareng teman kampus tanpa khawatir biaya aneh-aneh.',
  },
  {
    id: 'rev-6',
    name: 'Nadia Kusuma',
    role: 'Arsitek, Makassar',
    initials: 'NK',
    rating: 5,
    tag: 'Espresso Bar & Lounge',
    date: '1 bulan lalu',
    quote:
      'Suka banget dengan interior kayu gelap dan pencahayaan hangatnya. Tidak terasa seperti lounge biliar yang pengap, melainkan ruang kopi modern yang nyaman buat ngobrol lama.',
  },
];

const EASE_EDITORIAL = [0.22, 1, 0.36, 1] as const;
const EASE_SILKY = [0.16, 1, 0.3, 1] as const;

const WATERMARK_VARIANTS = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 240 }),
  center: { opacity: 0.11, x: 0 },
  exit: (dir: number) => ({ opacity: 0, x: -dir * 240 }),
};

export const P1Landing: React.FC<P1LandingProps> = ({
  onOpenAdmin,
  onOpenReceiptDemo,
  menuPrices = {},
}) => {
  const [selectedDrinkIdx, setSelectedDrinkIdx] = useState<number>(0);
  const [drinkDirection, setDrinkDirection] = useState<number>(1);
  const [scrolled, setScrolled] = useState<boolean>(false);

  const handleSelectDrink = (nextIdx: number) => {
    if (nextIdx === selectedDrinkIdx) return;
    setDrinkDirection(nextIdx > selectedDrinkIdx ? 1 : -1);
    setSelectedDrinkIdx(nextIdx);
  };
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  const [activeCategory, setActiveCategory] = useState<MenuCategory>('Kopi Signature');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeStoryIdx, setActiveStoryIdx] = useState<number>(0);
  const [liveMenuItems, setLiveMenuItems] = useState<PublicMenuItem[]>(() =>
    IS_DEMO_MODE ? DEMO_MENU_ITEMS : []
  );
  const [outletInfo, setOutletInfo] = useState<PublicOutletInfo>(OUTLET_SETTINGS);
  const [liveRatePlans, setLiveRatePlans] = useState<PublicRatePlanItem[]>(() =>
    IS_DEMO_MODE ? DEFAULT_PUBLIC_RATE_PLANS : []
  );
  const [tableSummary, setTableSummary] = useState<PublicTablesSummary>(DEFAULT_PUBLIC_TABLES);
  const [catalogLoading, setCatalogLoading] = useState<boolean>(() => !IS_DEMO_MODE);
  const [catalogError, setCatalogError] = useState<boolean>(false);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const reviewScrollerRef = useRef<HTMLDivElement | null>(null);
  const reviewMarqueeRef = useRef<HTMLDivElement | null>(null);
  const marqueeTweenRef = useRef<gsap.core.Tween | null>(null);
  const isMarqueePausedRef = useRef<boolean>(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    setPrefersReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const { contextSafe } = useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const heroTl = gsap.timeline({ defaults: { ease: 'power3.out' } });
        heroTl
          .from('.gsap-hero-left', {
            y: 28,
            opacity: 0,
            duration: 0.8,
            stagger: 0.09,
            clearProps: 'transform,opacity',
          })
          .from(
            '.gsap-hero-right',
            {
              y: 24,
              opacity: 0,
              duration: 0.72,
              stagger: 0.08,
              clearProps: 'transform,opacity',
            },
            0.14
          );

        gsap.fromTo(
          '.gsap-scroll-progress',
          { scaleX: 0 },
          {
            scaleX: 1,
            ease: 'none',
            scrollTrigger: {
              trigger: pageRef.current,
              start: 'top top',
              end: 'bottom bottom',
              scrub: 0.2,
            },
          }
        );

        const addScrollReveal = (
          targets: string,
          trigger: string,
          opts?: { y?: number; duration?: number; stagger?: number; delay?: number; scale?: number }
        ) => {
          const y = opts?.y ?? 26;
          const duration = opts?.duration ?? 0.72;
          const stagger = opts?.stagger ?? 0;
          const delay = opts?.delay ?? 0;
          const scale = opts?.scale ?? 1;

          const play = () => {
            gsap.fromTo(
              targets,
              { y, opacity: 0, scale },
              {
                y: 0,
                opacity: 1,
                scale: 1,
                duration,
                stagger,
                delay,
                ease: 'power3.out',
                overwrite: 'auto',
              }
            );
          };

          ScrollTrigger.create({
            trigger,
            start: 'top 92%',
            once: true,
            onEnter: play,
          });
        };

        addScrollReveal('.gsap-cerita-tab', '#cerita', { y: 22, duration: 0.65, stagger: 0.08 });
        addScrollReveal('.gsap-cerita-split', '#cerita', { y: 30, duration: 0.78, delay: 0.08 });
        addScrollReveal('.gsap-menu-head', '#menu', { y: 24, duration: 0.68, stagger: 0.08 });
        addScrollReveal('.gsap-menu-card', '#menu-grid', { y: 32, duration: 0.7, stagger: 0.07, scale: 0.97 });
        addScrollReveal('.gsap-biliar-copy-1', '#biliar-band-1', { y: 26, duration: 0.72, stagger: 0.08 });
        addScrollReveal('.gsap-biliar-copy-2', '#biliar-band-2', { y: 24, duration: 0.7, stagger: 0.07 });

        gsap.fromTo(
          '.gsap-billiard-8ball',
          { y: 54, rotation: -8 },
          {
            y: -14,
            rotation: 5,
            ease: 'none',
            scrollTrigger: {
              trigger: '#biliar-band-1',
              start: 'top bottom',
              end: 'bottom top',
              scrub: 1.1,
            },
          }
        );

        gsap.fromTo(
          '.gsap-billiard-rack',
          { y: 62, scale: 0.95 },
          {
            y: -12,
            scale: 1.03,
            ease: 'none',
            scrollTrigger: {
              trigger: '#biliar-band-2',
              start: 'top bottom',
              end: 'bottom top',
              scrub: 1.1,
            },
          }
        );

        addScrollReveal('.gsap-ulasan-head', '#ulasan', { y: 24, duration: 0.7, stagger: 0.08 });
        addScrollReveal('.gsap-ulasan-track', '#ulasan', { y: 30, duration: 0.8, delay: 0.08 });
        addScrollReveal('.gsap-reservasi-card', '#reservasi', { y: 30, duration: 0.76 });

        gsap.fromTo(
          '.gsap-reservasi-photo',
          { yPercent: -5, scale: 1.08 },
          {
            yPercent: 5,
            scale: 1.08,
            ease: 'none',
            scrollTrigger: {
              trigger: '#reservasi',
              start: 'top bottom',
              end: 'bottom top',
              scrub: 1,
            },
          }
        );

        addScrollReveal('.gsap-footer-col', '#lokasi', { y: 20, duration: 0.66, stagger: 0.08 });

        if (reviewMarqueeRef.current) {
          marqueeTweenRef.current = gsap.to(reviewMarqueeRef.current, {
            xPercent: -50,
            duration: 42,
            ease: 'none',
            repeat: -1,
          });
        }
      });

      return () => {
        marqueeTweenRef.current = null;
      };
    },
    { scope: pageRef }
  );

  const pauseMarquee = contextSafe(() => {
    isMarqueePausedRef.current = true;
    if (marqueeTweenRef.current) {
      gsap.to(marqueeTweenRef.current, { timeScale: 0, duration: 0.45, ease: 'power2.out', overwrite: true });
    }
  });

  const resumeMarquee = contextSafe(() => {
    isMarqueePausedRef.current = false;
    if (marqueeTweenRef.current) {
      gsap.to(marqueeTweenRef.current, { timeScale: 1, duration: 0.6, ease: 'power2.out', overwrite: true });
    }
  });

  const scrollReviews = contextSafe((dir: -1 | 1) => {
    const tween = marqueeTweenRef.current;
    if (!tween) {
      reviewScrollerRef.current?.scrollBy({
        left: dir * 340,
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
      return;
    }
    const dur = tween.duration();
    const stepSeconds = dur / CUSTOMER_REVIEWS.length;
    const targetTime = gsap.utils.wrap(0, dur, tween.time() + dir * stepSeconds);
    gsap.to(tween, {
      time: targetTime,
      duration: 0.65,
      ease: 'power3.out',
      overwrite: 'auto',
      onComplete: () => {
        if (!isMarqueePausedRef.current) {
          tween.timeScale(1);
        }
      },
    });
  });

  const storyChapters = useMemo(
    () => buildStoryChapters(outletInfo, tableSummary),
    [outletInfo, tableSummary]
  );
  const activeStory = storyChapters[activeStoryIdx] ?? storyChapters[0]!;
  const servicePctLabel = formatBpsPct(outletInfo.serviceBps);
  const taxFnbPctLabel = formatBpsPct(outletInfo.taxBpsFnb);
  const taxHiburanPctLabel = formatBpsPct(outletInfo.taxBpsHiburan);
  const whatsAppReserveUrl = buildWhatsAppHref(
    outletInfo.outletPhone,
    `Halo ${outletInfo.outletName}, saya ingin reservasi meja biliar.`
  );
  const whatsAppDirectUrl = buildWhatsAppHref(outletInfo.outletPhone);
  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${outletInfo.outletName} ${outletInfo.outletAddress}`
  )}`;

  const activeDrink = HERO_DRINKS[selectedDrinkIdx] ?? HERO_DRINKS[0]!;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 28);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const preloadUrls = [
      ...HERO_DRINKS.map((d) => d.image),
      '/images/v2/ornament-coffee-bean.webp',
      '/images/v2/ornament-matcha-leaf.webp',
      '/images/v2/ornament-citrus-slice.webp',
    ];
    preloadUrls.forEach((url) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
    });
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const [catalogReloadKey, setCatalogReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    if (!IS_DEMO_MODE) {
      setCatalogLoading(true);
      setCatalogError(false);
    }
    void fetchPublicCatalog().then((catalog) => {
      if (!active) return;
      if (!catalog) {
        if (!IS_DEMO_MODE) {
          setCatalogLoading(false);
          setCatalogError(true);
        }
        return;
      }
      setOutletInfo(catalog.outlet);
      if (catalog.menuItems.length > 0 || !IS_DEMO_MODE) {
        setLiveMenuItems(catalog.menuItems);
      }
      if (catalog.ratePlans.length > 0 || !IS_DEMO_MODE) {
        setLiveRatePlans(catalog.ratePlans);
      }
      if (catalog.tables.totalCount > 0 || !IS_DEMO_MODE) {
        setTableSummary(catalog.tables);
      }
      setCatalogLoading(false);
      setCatalogError(false);
      window.requestAnimationFrame(() => {
        ScrollTrigger.refresh();
      });
    });
    return () => {
      active = false;
    };
  }, [catalogReloadKey]);

  const availableCategories = useMemo(() => {
    if (liveMenuItems.length === 0) return DEFAULT_MENU_CATEGORIES;
    const present = new Set(liveMenuItems.map((m) => m.category));
    const ordered = DEFAULT_MENU_CATEGORIES.filter((c) => present.has(c));
    for (const c of present) {
      if (!ordered.includes(c)) ordered.push(c);
    }
    return ordered.length > 0 ? ordered : DEFAULT_MENU_CATEGORIES;
  }, [liveMenuItems]);

  useEffect(() => {
    if (!availableCategories.includes(activeCategory) && availableCategories[0]) {
      setActiveCategory(availableCategories[0]);
    }
  }, [availableCategories, activeCategory]);

  const handleCategoryChange = (cat: MenuCategory) => {
    setActiveCategory(cat);
  };

  const filteredMenu = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return liveMenuItems.filter((item) => {
      const matchCat = q ? true : item.category === activeCategory;
      const matchQuery =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchCat && matchQuery;
    });
  }, [liveMenuItems, activeCategory, searchQuery]);

  const visibleMenu = filteredMenu;

  return (
    <div ref={pageRef} className="min-h-screen bg-[#120C09] text-[#F5ECE2]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2.5 focus:rounded-lg focus:bg-[#D9A66C] focus:text-[#1A100A] focus:font-semibold"
      >
        Lompat ke konten utama
      </a>

      <header
        className={`fixed top-0 inset-x-0 z-40 transition-all duration-300 ${
          scrolled
            ? 'bg-[#120C09]/84 backdrop-blur-md border-b border-[#D9A66C]/16 shadow-[0_14px_34px_-18px_rgba(0,0,0,0.75)]'
            : 'bg-transparent border-b border-transparent'
        }`}
      >
        <div
          aria-hidden="true"
          className="gsap-scroll-progress pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-gradient-to-r from-[#D9A66C]/70 via-[#E8C79F] to-[#D9A66C]"
          style={{ transform: 'scaleX(0)' }}
        />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 h-20 flex items-center justify-between gap-4">
          <a
            href="#racikan"
            className="flex items-center gap-3 min-h-[44px] pr-2 group"
            aria-label="Coffee & Cue Makassar, kembali ke atas"
          >
            <img
              src="/images/v2/logo-mark-white.webp"
              alt="Logo Coffee & Cue"
              width={48}
              height={40}
              className="h-10 w-auto object-contain"
            />
            <div className="leading-tight">
              <span className="font-display text-2xl font-semibold tracking-tight text-[#F5ECE2] block">
                Coffee &amp; Cue
              </span>
              <span className="text-[11px] tracking-[0.14em] uppercase text-[#C4B2A2] block">
                Makassar
              </span>
            </div>
          </a>

          <nav aria-label="Navigasi utama" className="hidden md:flex items-center gap-1">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="min-h-[44px] px-4 inline-flex items-center text-sm font-medium text-[#C4B2A2] hover:text-[#F5ECE2] transition-colors"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            <a
              href="#reservasi"
              className="hidden sm:inline-flex min-h-[44px] px-5 rounded-full bg-[#D9A66C] text-[#1A100A] hover:bg-[#E8C79F] active:scale-[0.98] transition-all items-center justify-center text-sm font-semibold"
            >
              Reservasi
            </a>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-drawer"
              className="md:hidden min-h-[44px] px-3.5 rounded-full border border-[#D9A66C]/30 text-[#F5ECE2] inline-flex items-center gap-2 text-xs font-semibold"
            >
              {mobileMenuOpen ? (
                <>
                  <X className="w-4 h-4" aria-hidden="true" />
                  <span>Tutup</span>
                </>
              ) : (
                <>
                  <Menu className="w-4 h-4" aria-hidden="true" />
                  <span>Menu</span>
                </>
              )}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {mobileMenuOpen && (
            <>
              <motion.button
                type="button"
                aria-label="Tutup menu navigasi"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={() => setMobileMenuOpen(false)}
                className="fixed inset-0 top-[76px] z-30 md:hidden bg-black/55 backdrop-blur-[2px] cursor-pointer"
              />
              <motion.div
                id="mobile-nav-drawer"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: EASE_EDITORIAL }}
                className="relative z-40 md:hidden overflow-hidden bg-[#18100C] border-b border-[#D9A66C]/20 shadow-2xl"
              >
                <div className="px-4 py-4 flex flex-col gap-1">
                  {NAV_LINKS.map((link) => (
                    <a
                      key={link.href}
                      href={link.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className="min-h-[44px] px-3 rounded-lg flex items-center text-base font-medium text-[#F5ECE2] hover:bg-[#2C1E16]"
                    >
                      {link.label}
                    </a>
                  ))}
                  <div className="pt-3 mt-2 border-t border-[#D9A66C]/15">
                    <a
                      href="#reservasi"
                      onClick={() => setMobileMenuOpen(false)}
                      className="min-h-[44px] w-full rounded-full bg-[#D9A66C] text-sm font-semibold text-[#1A100A] inline-flex items-center justify-center"
                    >
                      Reservasi Meja
                    </a>
                  </div>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </header>

      <main id="main-content">
        <section
          id="racikan"
          className="relative min-h-[700px] lg:min-h-[780px] pt-44 pb-12 sm:pt-52 sm:pb-16 lg:pt-60 lg:pb-16 flex flex-col justify-end overflow-hidden bg-[#120C09]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-x-0 top-[96px] sm:top-[104px] lg:top-[108px] h-[220px] flex items-start justify-center overflow-hidden z-[2]"
            style={{
              maskImage:
                'linear-gradient(to right, transparent 0%, black 8%, black 92%, transparent 100%)',
              WebkitMaskImage:
                'linear-gradient(to right, transparent 0%, black 8%, black 92%, transparent 100%)',
            }}
          >
            <AnimatePresence initial={false} custom={drinkDirection}>
              <motion.span
                key={activeDrink.id}
                custom={drinkDirection}
                variants={WATERMARK_VARIANTS}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.86, ease: EASE_SILKY }}
                className="absolute font-display font-medium tracking-[-0.02em] whitespace-nowrap text-[#F5ECE2] leading-none will-change-transform"
                style={{ fontSize: 'clamp(4.75rem, 14.2vw, 13.5rem)' }}
              >
                {activeDrink.watermark}
              </motion.span>
            </AnimatePresence>
          </div>

          <HeroDrinkOrnaments theme={activeDrink.ornament} drinkKey={activeDrink.id} />

          <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-6 items-center">
              <div className="lg:col-span-4 space-y-5 order-1 lg:pt-12">
                <h1
                  className="gsap-hero-left font-display font-medium text-[#F5ECE2] tracking-[-0.02em] leading-[1.08]"
                  style={{ fontSize: 'clamp(2.35rem, 3.6vw, 3.35rem)' }}
                >
                  Kopi Sangrai
                  <span className="block text-[#F5ECE2]">
                    &amp; <span className="italic text-[#D9A66C]">Meja Biliar</span>
                  </span>
                </h1>

                <p className="gsap-hero-left text-sm leading-relaxed text-[#C4B2A2] max-w-[320px]">
                  Single-origin Toraja Sapan dan {tableSummary.totalCount} meja slate 9-feet di{' '}
                  {outletInfo.outletName}.
                </p>

                <div className="gsap-hero-left text-xs text-[#E8C79F]/85 space-y-0.5 leading-relaxed">
                  <div className="font-semibold text-[#F5ECE2]">
                    Buka Setiap Hari · {outletInfo.openTime} - {outletInfo.closeTime} WITA
                  </div>
                  <div className="text-[#C4B2A2]">{outletInfo.outletAddress}</div>
                </div>

                <div className="gsap-hero-left pt-1">
                  <a
                    href="#menu"
                    className="min-h-[46px] px-8 rounded-full border border-[#D9A66C]/50 text-[#F5ECE2] hover:bg-[#D9A66C] hover:text-[#1A100A] hover:border-[#D9A66C] active:scale-[0.98] transition-all font-medium text-sm inline-flex items-center justify-center"
                  >
                    Lihat Menu
                  </a>
                </div>
              </div>

              <div className="lg:col-span-4 flex justify-center items-end order-2 relative lg:-mt-16">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-x-44 -inset-y-28 mix-blend-screen"
                >
                  <div
                    className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                      activeDrink.ornament === 'coffee' ? 'opacity-100' : 'opacity-0'
                    }`}
                    style={{
                      background:
                        'radial-gradient(ellipse closest-side at 50% 50%, rgba(246, 200, 142, 0.38) 0%, rgba(217, 166, 108, 0.20) 34%, rgba(217, 166, 108, 0.06) 62%, transparent 94%)',
                    }}
                  />
                  <div
                    className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                      activeDrink.ornament === 'matcha' ? 'opacity-100' : 'opacity-0'
                    }`}
                    style={{
                      background:
                        'radial-gradient(ellipse closest-side at 50% 50%, rgba(154, 224, 170, 0.36) 0%, rgba(116, 194, 134, 0.18) 34%, rgba(116, 194, 134, 0.06) 62%, transparent 94%)',
                    }}
                  />
                  <div
                    className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                      activeDrink.ornament === 'citrus' ? 'opacity-100' : 'opacity-0'
                    }`}
                    style={{
                      background:
                        'radial-gradient(ellipse closest-side at 50% 50%, rgba(252, 176, 104, 0.42) 0%, rgba(232, 146, 74, 0.22) 34%, rgba(232, 146, 74, 0.07) 62%, transparent 94%)',
                    }}
                  />
                </div>
                <div
                  className="relative w-[calc(100%+96px)] max-w-[476px] -mx-12 px-12 h-[390px] sm:h-[460px] lg:h-[500px] overflow-hidden flex items-center justify-center"
                  style={{
                    maskImage: 'linear-gradient(to bottom, black 85%, transparent 100%)',
                    WebkitMaskImage: 'linear-gradient(to bottom, black 85%, transparent 100%)',
                  }}
                >
                  <AnimatePresence initial={false}>
                    <motion.div
                      key={activeDrink.id}
                      initial={{ opacity: 0, y: 120, scale: 0.94 }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        scale: 1,
                        zIndex: 2,
                        transition: {
                          duration: 0.82,
                          ease: EASE_SILKY,
                        },
                      }}
                      exit={{
                        opacity: 0,
                        y: 80,
                        scale: 0.92,
                        zIndex: 1,
                        transition: {
                          duration: 0.52,
                          ease: EASE_EDITORIAL,
                        },
                      }}
                      className="absolute inset-x-12 inset-y-0 flex items-center justify-center will-change-transform"
                    >
                      <img
                        src={activeDrink.image}
                        alt={activeDrink.alt}
                        width={460}
                        height={600}
                        decoding="async"
                        fetchPriority="high"
                        className={`${activeDrink.stageSizeClass ?? 'max-w-full max-h-full'} w-auto h-auto object-contain drop-shadow-[0_22px_28px_rgba(0,0,0,0.75)]`}
                      />
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>

              <div className="lg:col-span-4 space-y-6 order-3 lg:pt-12">
                <div className="gsap-hero-right">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={activeDrink.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.42, ease: EASE_SILKY }}
                      className="space-y-2.5 will-change-transform"
                    >
                      <p className="font-display italic text-2xl sm:text-[1.75rem] text-[#F5ECE2] leading-snug">
                        {activeDrink.brewNote}
                      </p>
                      <p className="text-sm leading-relaxed text-[#C4B2A2] max-w-[330px]">
                        {activeDrink.tastingNotes}
                      </p>
                    </motion.div>
                  </AnimatePresence>
                </div>

                <div
                  role="tablist"
                  aria-label="Pilihan racikan unggulan"
                  className="gsap-hero-right grid grid-cols-4 gap-2.5 max-w-[348px]"
                >
                  {HERO_DRINKS.map((drink, idx) => {
                    const isSelected = idx === selectedDrinkIdx;
                    return (
                      <button
                        key={drink.id}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        aria-label={drink.title}
                        title={drink.shortLabel}
                        onClick={() => handleSelectDrink(idx)}
                        className={`relative aspect-square rounded-xl p-2 transition-colors min-h-[44px] flex items-center justify-center ${
                          isSelected
                            ? 'bg-[#1E140F]/90'
                            : 'bg-[#18100C]/80 hover:bg-[#1E140F] border border-[#D9A66C]/18'
                        }`}
                      >
                        {isSelected && (
                          <motion.span
                            layoutId="hero-drink-active-ring"
                            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                            className="absolute inset-0 rounded-xl border border-[#D9A66C] pointer-events-none"
                          />
                        )}
                        <img
                          src={drink.image}
                          alt=""
                          aria-hidden="true"
                          width={100}
                          height={120}
                          className="max-w-full max-h-full w-auto h-auto object-contain drop-shadow-[0_6px_10px_rgba(0,0,0,0.65)]"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          id="cerita"
          className="relative bg-[#EFE5D8] text-[#1E130D] scroll-mt-14"
        >
          {/* Organic sculpted paper transition from Dark Hero into Warm Parchment */}
          <div className="w-full overflow-hidden leading-none bg-[#120C09]" aria-hidden="true">
            <svg
              viewBox="0 0 1440 44"
              preserveAspectRatio="none"
              className="w-full h-7 sm:h-10 block fill-[#EFE5D8]"
            >
              <path d="M0,26 C140,8 260,34 420,22 C580,10 710,36 890,18 C1080,2 1240,32 1440,14 L1440,44 L0,44 Z" />
            </svg>
          </div>

          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-8 sm:py-10 lg:py-12 space-y-5">
            {/* Top Framed 3-Photo Banner Strip (Grindhouse-inspired, Coffee & Cue palette) */}
            <div
              role="tablist"
              aria-label="Sorotan suasana Coffee & Cue"
              className="rounded-2xl bg-[#E4D5C1] border border-[#1E130D]/10 p-2 sm:p-2.5 grid grid-cols-1 md:grid-cols-3 gap-2.5 shadow-[0_12px_28px_-22px_rgba(30,19,13,0.45)]"
            >
              {storyChapters.map((chapter, idx) => {
                const isSelected = idx === activeStoryIdx;
                return (
                  <button
                    key={chapter.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveStoryIdx(idx)}
                    className={`gsap-cerita-tab relative rounded-xl overflow-hidden min-h-[76px] sm:min-h-[84px] px-4 py-3 text-center flex flex-col items-center justify-center transition-[box-shadow] ${
                      isSelected
                        ? 'ring-2 ring-[#7C4A1D] ring-offset-2 ring-offset-[#E4D5C1]'
                        : 'hover:ring-1 hover:ring-[#7C4A1D]/50'
                    }`}
                  >
                    <img
                      src={chapter.bannerImage}
                      alt=""
                      aria-hidden="true"
                      width={420}
                      height={120}
                      loading="lazy"
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute inset-0"
                      style={{
                        background: isSelected
                          ? 'linear-gradient(135deg, rgba(18,12,9,0.72) 0%, rgba(78,42,23,0.68) 100%)'
                          : 'linear-gradient(135deg, rgba(18,12,9,0.80) 0%, rgba(44,30,22,0.74) 100%)',
                      }}
                    />
                    <span className="relative z-10 font-display text-xl sm:text-[22px] font-bold text-[#F5ECE2] leading-tight">
                      {chapter.bannerTitle}
                    </span>
                    <span className="relative z-10 text-xs text-[#E8C79F] mt-0.5 leading-snug">
                      {chapter.bannerSub}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Bottom 50/50 Editorial Split (Fits cleanly in 1 laptop viewport) */}
            <div className="gsap-cerita-split">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeStory.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.28, ease: EASE_EDITORIAL }}
                className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
              >
                {/* Left Card: Warm Parchment Editorial Card with Segmented Bar + Corner Cup */}
                <div
                  className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-[#1E130D]/12 p-7 sm:p-9 flex flex-col justify-between gap-6 shadow-[0_20px_42px_-28px_rgba(30,19,13,0.38)]"
                  style={{
                    background:
                      'radial-gradient(ellipse 90% 85% at 15% 15%, #FBF7F1 0%, #F4EBDF 62%, #EADBC8 100%)',
                  }}
                >
                  <div className="relative z-10 space-y-4">
                    <div>
                      <h2
                        className="font-display font-bold text-[#4E2A17] leading-[1.06] tracking-[-0.015em]"
                        style={{ fontSize: 'clamp(2rem, 3.2vw, 2.85rem)' }}
                      >
                        {activeStory.heading}
                      </h2>
                      <p className="font-display italic text-lg sm:text-xl text-[#7C4A1D] mt-1">
                        {activeStory.subtitle}
                      </p>
                    </div>

                    {/* Signature Segmented Editorial Bar (Grindhouse motif) */}
                    <div className="flex items-center gap-2" aria-hidden="true">
                      <span className="h-1 w-16 rounded-full bg-[#7C4A1D]" />
                      <span className="h-1 w-8 rounded-full bg-[#7C4A1D]/75" />
                      <span className="h-1 w-4 rounded-full bg-[#7C4A1D]/55" />
                      <span className="h-1 w-2 rounded-full bg-[#7C4A1D]/40" />
                    </div>

                    <p className="text-sm sm:text-[15.5px] text-[#3E2B20] leading-relaxed max-w-lg">
                      {activeStory.body}
                    </p>
                  </div>

                  {/* Subtle framed stoneware cup accent in bottom-right corner */}
                  <div
                    aria-hidden="true"
                    className="hidden sm:block pointer-events-none absolute -bottom-5 -right-5 w-36 h-36 rounded-full overflow-hidden border-4 border-[#F4EBDF] shadow-[0_12px_28px_-10px_rgba(30,19,13,0.45)] opacity-95"
                  >
                    <img
                      src="/images/v2/hero-hot-rosetta-latte.webp"
                      alt=""
                      width={160}
                      height={160}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>

                {/* Right Card: Full-Bleed Editorial Photograph */}
                <div className="lg:col-span-6 relative rounded-2xl overflow-hidden bg-[#18100C] border border-[#1E130D]/14 h-[280px] sm:h-[340px] lg:h-[390px] shadow-[0_20px_42px_-28px_rgba(18,12,9,0.55)]">
                  <img
                    src={activeStory.photo}
                    alt={activeStory.photoAlt}
                    width={840}
                    height={560}
                    loading="lazy"
                    className="w-full h-full object-cover object-center"
                  />
                </div>
              </motion.div>
            </AnimatePresence>
            </div>
          </div>

          {/* Matching organic sculpted wave transitioning Warm Parchment smoothly into Dark Menu */}
          <div className="w-full overflow-hidden leading-none bg-[#EFE5D8]" aria-hidden="true">
            <svg
              viewBox="0 0 1440 44"
              preserveAspectRatio="none"
              className="w-full h-7 sm:h-10 block fill-[#120C09]"
            >
              <path d="M0,18 C180,36 340,6 540,22 C740,38 920,8 1120,24 C1260,34 1360,18 1440,12 L1440,44 L0,44 Z" />
            </svg>
          </div>
        </section>

        <section id="menu" className="bg-[#120C09] text-[#F5ECE2] py-12 sm:py-14 lg:py-16 scroll-mt-14">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="gsap-menu-head space-y-1.5 max-w-xl">
                <h2
                  className="font-display font-semibold text-[#F5ECE2] leading-[1.05]"
                  style={{ fontSize: 'clamp(1.9rem, 3.1vw, 2.85rem)' }}
                >
                  Diracik untuk Meja Kopi &amp; Lantai Biliar
                </h2>
              </div>

              <div className="gsap-menu-head flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative">
                  <label htmlFor="menu-search" className="sr-only">
                    Cari menu atau catatan rasa
                  </label>
                  <Search
                    className="w-4 h-4 text-[#C4B2A2] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="menu-search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari kopi, matcha, tiramisu..."
                    className="min-h-[44px] w-full sm:w-64 pl-10 pr-4 rounded-full bg-[#1E140F] border border-[#D9A66C]/22 text-sm text-[#F5ECE2] placeholder:text-[#C4B2A2]/75 focus:border-[#D9A66C]"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D9A66C]/14 pb-3">
              <div
                role="tablist"
                aria-label="Filter kategori menu"
                className="flex flex-wrap items-center gap-1.5"
              >
                {availableCategories.map((cat) => {
                  const active = activeCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleCategoryChange(cat)}
                      className={`relative min-h-[44px] px-4 rounded-full text-sm font-semibold transition-colors ${
                        active ? 'text-[#1A100A]' : 'text-[#C4B2A2] hover:text-[#F5ECE2]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="menu-cat-pill"
                          transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                          className="absolute inset-0 rounded-full bg-[#D9A66C]"
                        />
                      )}
                      <span className="relative z-10">{cat}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {catalogLoading && liveMenuItems.length === 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-busy="true">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl bg-[#1E140F] border border-[#D9A66C]/12 p-4 space-y-3 animate-pulse"
                  >
                    <div className="aspect-[4/3] rounded-lg bg-[#2A1D15]" />
                    <div className="h-4 w-3/4 rounded bg-[#2A1D15]" />
                    <div className="h-3 w-1/2 rounded bg-[#2A1D15]" />
                  </div>
                ))}
              </div>
            ) : catalogError && liveMenuItems.length === 0 ? (
              <div className="rounded-xl bg-[#1E140F] border border-[#D9A66C]/16 p-8 text-center space-y-4">
                <h3 className="font-display text-2xl font-semibold text-[#F5ECE2]">
                  Daftar menu sedang tidak dapat dimuat
                </h3>
                <p className="text-sm text-[#C4B2A2] max-w-md mx-auto">
                  Periksa koneksi internet Anda lalu muat ulang untuk melihat daftar menu dan harga
                  terbaru.
                </p>
                <button
                  type="button"
                  onClick={() => setCatalogReloadKey((k) => k + 1)}
                  className="min-h-[44px] px-6 rounded-full bg-[#D9A66C] text-[#1A100A] font-semibold text-sm cursor-pointer"
                >
                  Muat Ulang Menu
                </button>
              </div>
            ) : filteredMenu.length === 0 ? (
              <div className="rounded-xl bg-[#1E140F] border border-[#D9A66C]/16 p-8 text-center space-y-4">
                <h3 className="font-display text-2xl font-semibold text-[#F5ECE2]">
                  {searchQuery.trim()
                    ? `Tidak ada menu yang cocok dengan "${searchQuery}"`
                    : `Belum ada menu di kategori ${activeCategory}`}
                </h3>
                <p className="text-sm text-[#C4B2A2] max-w-md mx-auto">
                  Coba kata kunci lain seperti Toraja, Matcha, atau Tiramisu, atau pilih kategori
                  lain.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveCategory(availableCategories[0] ?? 'Kopi Signature');
                  }}
                  className="min-h-[44px] px-6 rounded-full bg-[#D9A66C] text-[#1A100A] font-semibold text-sm cursor-pointer"
                >
                  Kembali ke {availableCategories[0] ?? 'Kopi Signature'}
                </button>
              </div>
            ) : null}

            <p className="text-xs text-[#C4B2A2]/85">
              Harga menu belum termasuk Biaya Layanan {servicePctLabel}% dan PBJT F&amp;B{' '}
              {taxFnbPctLabel}%.
            </p>

            {visibleMenu.length > 0 && (
              <div id="menu-grid" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {visibleMenu.map((item, idx) => {
                  const price = menuPrices[item.id] ?? item.price;
                  const isBaristaPick = activeCategory === 'Kopi Signature' && !searchQuery.trim() && idx === 0;
                  return (
                    <article
                      key={item.id}
                      className={`gsap-menu-card rounded-xl bg-[#1E140F] transition-colors overflow-hidden flex flex-col border ${
                        isBaristaPick
                          ? 'border-[#D9A66C]/45'
                          : 'border-[#D9A66C]/16 hover:border-[#D9A66C]/42'
                      }`}
                    >
                      <div className="relative aspect-[4/3] bg-[#18100C] overflow-hidden">
                        <img
                          src={item.image}
                          alt={item.name}
                          width={440}
                          height={330}
                          loading="lazy"
                          className="w-full h-full object-cover object-[center_26%] hover:scale-[1.03] transition-transform duration-500"
                        />
                        {isBaristaPick && (
                          <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-[#120C09]/84 border border-[#D9A66C]/45 text-[11px] font-semibold text-[#E8C79F]">
                            Pilihan Barista
                          </span>
                        )}
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div className="space-y-1">
                          <span className="text-[11px] font-medium text-[#D9A66C]">
                            {item.category}
                          </span>
                          <h3 className="font-display text-xl font-semibold text-[#F5ECE2] leading-snug">
                            {item.name}
                          </h3>
                          <p className="text-xs text-[#C4B2A2] leading-relaxed line-clamp-2">
                            {item.notes}
                          </p>
                        </div>
                        <div className="flex items-center justify-between pt-3 border-t border-[#D9A66C]/12">
                          <span className="text-base font-semibold text-[#F5ECE2] tabular-nums">
                            {formatRp(price)}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <section
          id="biliar"
          className="relative scroll-mt-20 overflow-x-clip"
        >
          {/* Organic transition from Dark Menu into Warm Ivory Band 1 */}
          <div className="w-full overflow-hidden leading-none bg-[#120C09]" aria-hidden="true">
            <svg
              viewBox="0 0 1440 44"
              preserveAspectRatio="none"
              className="w-full h-7 sm:h-10 block fill-[#F6EFE6]"
            >
              <path d="M0,26 C180,8 340,36 520,22 C700,8 880,34 1080,18 C1240,6 1360,26 1440,14 L1440,44 L0,44 Z" />
            </svg>
          </div>

          {/* BAND 1: Sculptural 8-Ball Peeking Left + Editorial Intro Right */}
          <div id="biliar-band-1" className="relative bg-[#F6EFE6] text-[#1E130D] overflow-hidden border-b border-[#1E130D]/8">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pt-10 sm:pt-14 lg:pt-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-end">
                <div className="lg:col-span-6 flex justify-center lg:justify-start order-2 lg:order-1">
                  <div className="gsap-billiard-8ball relative w-[260px] sm:w-[340px] lg:w-[400px] -mb-20 sm:-mb-28 lg:-mb-32 select-none will-change-transform">
                    <img
                      src="/images/v2/billiard-eight-ball-cutout.webp"
                      alt="Bola biliar hitam nomor 8 mengilap"
                      width={440}
                      height={446}
                      loading="lazy"
                      className="w-full h-auto object-contain drop-shadow-[0_18px_28px_rgba(30,19,13,0.22)]"
                    />
                  </div>
                </div>

                <div className="lg:col-span-6 pb-10 sm:pb-14 lg:pb-16 space-y-5 order-1 lg:order-2">
                  <h2
                    className="gsap-biliar-copy-1 font-display font-semibold text-[#1E130D] leading-[1.05] tracking-[-0.015em]"
                    style={{ fontSize: 'clamp(2.2rem, 3.8vw, 3.4rem)' }}
                  >
                    Selamat Datang di Lantai Permainan Presisi.
                  </h2>
                  <p className="gsap-biliar-copy-1 text-sm sm:text-base text-[#4B392C] leading-relaxed max-w-xl">
                    {tableSummary.regularCount} meja reguler berlapis felt emerald dan{' '}
                    {tableSummary.vipCount} ruang VIP privat berlapis felt burgundy berdiri sejajar
                    di atas batu slate 9-feet. Pencahayaan gantung kuningan terarah menjaga fokus
                    permainan dari pukul {outletInfo.openTime} hingga {outletInfo.closeTime} WITA.
                  </p>
                  <div className="gsap-biliar-copy-1 pt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-semibold text-[#1E130D] border-t border-[#1E130D]/12">
                    <span className="tabular-nums">{tableSummary.totalCount} Meja Slate 9-Feet</span>
                    <span className="text-[#7A4B1E]" aria-hidden="true">·</span>
                    <span>{tableSummary.regularCount} Reguler Emerald</span>
                    <span className="text-[#7A4B1E]" aria-hidden="true">·</span>
                    <span>{tableSummary.vipCount} Ruang VIP Burgundy</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* BAND 2: Editorial Rate Ledger Left + Walnut Triangle Rack Peeking Right */}
          <div id="biliar-band-2" className="relative bg-[#EFE5D8] text-[#1E130D] overflow-hidden shadow-[inset_0_12px_24px_-18px_rgba(30,19,13,0.22)] scroll-mt-20">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pt-10 sm:pt-14 lg:pt-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-end">
                <div className="lg:col-span-6 pb-10 sm:pb-14 lg:pb-16 space-y-5">
                  <div className="gsap-biliar-copy-2 space-y-2.5">
                    <h3
                      className="font-display font-semibold text-[#1E130D] leading-[1.06]"
                      style={{ fontSize: 'clamp(2rem, 3.4vw, 3rem)' }}
                    >
                      Tarif Jelas Tanpa Tebakan.
                    </h3>
                    <p className="text-sm text-[#4B392C] leading-relaxed max-w-lg">
                      Minimum bermain {outletInfo.sessionMinimumMinutes} menit dengan
                      pembulatan per {outletInfo.sessionRoundUpMinutes} menit. Harga belum termasuk
                      Biaya Layanan {servicePctLabel}% dan PBJT Hiburan {taxHiburanPctLabel}%.
                    </p>
                  </div>

                  <div className="divide-y divide-[#1E130D]/14 border-y border-[#1E130D]/14 text-sm">
                    {catalogLoading && liveRatePlans.length === 0 ? (
                      <div className="py-5 text-xs text-[#594435]">Memuat daftar tarif meja...</div>
                    ) : liveRatePlans.length === 0 ? (
                      <div className="py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#594435]">
                        <span>Daftar tarif belum dapat dimuat saat ini.</span>
                        <button
                          type="button"
                          onClick={() => setCatalogReloadKey((k) => k + 1)}
                          className="rounded-full bg-[#1E130D] text-[#F5ECE2] px-4 py-1.5 font-semibold cursor-pointer"
                        >
                          Muat Ulang
                        </button>
                      </div>
                    ) : (
                      liveRatePlans.map((plan) => (
                        <div
                          key={plan.id}
                          className="gsap-biliar-copy-2 py-3 flex items-center justify-between gap-4"
                        >
                          <div>
                            <span className="font-semibold text-[#1E130D] block">{plan.name}</span>
                            <span className="text-xs text-[#594435]">
                              {formatPublicRateSubtitle(plan, tableSummary.vipCodes)}
                            </span>
                          </div>
                          <span className="font-semibold text-[#1E130D] tabular-nums shrink-0">
                            {formatRp(plan.pricePerHour)} / jam
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="gsap-biliar-copy-2 inline-flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href="#lokasi"
                      className="min-h-[46px] px-6 rounded-full bg-[#1E130D] text-[#F5ECE2] hover:bg-[#322117] transition-colors text-xs sm:text-sm font-semibold inline-flex items-center"
                    >
                      Lokasi &amp; Jam Buka
                    </a>
                    <a
                      href="#menu"
                      className="min-h-[46px] px-5 rounded-full border border-[#1E130D]/28 text-[#1E130D] hover:bg-[#1E130D]/6 transition-colors text-xs sm:text-sm font-semibold inline-flex items-center"
                    >
                      Lihat Menu Kopi
                    </a>
                  </div>
                </div>

                <div className="lg:col-span-6 flex justify-center lg:justify-end">
                  <div className="gsap-billiard-rack relative w-[300px] sm:w-[390px] lg:w-[460px] -mb-16 sm:-mb-24 lg:-mb-28 select-none will-change-transform">
                    <img
                      src="/images/v2/billiard-rack-cutout.webp"
                      alt="Rak kayu walnut segitiga berisi 15 bola biliar mengilap"
                      width={480}
                      height={415}
                      loading="lazy"
                      className="w-full h-auto object-contain drop-shadow-[0_18px_28px_rgba(30,19,13,0.22)]"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Organic transition from Warm Parchment back into Dark Espresso */}
          <div className="w-full overflow-hidden leading-none bg-[#EFE5D8]" aria-hidden="true">
            <svg
              viewBox="0 0 1440 44"
              preserveAspectRatio="none"
              className="w-full h-7 sm:h-10 block fill-[#120C09]"
            >
              <path d="M0,16 C180,34 360,8 560,24 C760,38 960,10 1160,26 C1290,34 1380,18 1440,22 L1440,44 L0,44 Z" />
            </svg>
          </div>
        </section>

        <section
          id="ulasan"
          className="relative bg-[#120C09] text-[#F5ECE2] pt-10 pb-16 sm:pt-14 sm:pb-20 overflow-hidden scroll-mt-20"
        >
          {/* Ambient warm studio light washes behind frosted glass cards */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <div
              className="absolute -left-24 top-1/2 -translate-y-1/2 w-[520px] h-[420px]"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(217, 166, 108, 0.16) 0%, rgba(217, 166, 108, 0.04) 46%, transparent 72%)',
              }}
            />
            <div
              className="absolute left-1/2 -translate-x-1/2 top-[58%] -translate-y-1/2 w-[620px] h-[380px]"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(32, 94, 62, 0.15) 0%, rgba(32, 94, 62, 0.04) 48%, transparent 74%)',
              }}
            />
            <div
              className="absolute -right-24 top-1/2 -translate-y-1/2 w-[520px] h-[420px]"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(168, 92, 42, 0.15) 0%, rgba(217, 166, 108, 0.04) 48%, transparent 72%)',
              }}
            />
          </div>

          <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="gsap-ulasan-head space-y-2.5 max-w-2xl">
                <h2
                  className="font-display font-semibold text-[#F5ECE2] leading-[1.06]"
                  style={{ fontSize: 'clamp(2.1rem, 3.6vw, 3.2rem)' }}
                >
                  Cerita dari Meja Kopi &amp; Lantai Biliar
                </h2>
                <div className="inline-flex items-center gap-2.5 pt-1 text-xs text-[#C4B2A2]">
                  <span className="inline-flex items-center gap-0.5 text-[#D9A66C]" aria-hidden="true">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star key={i} className="w-3.5 h-3.5 fill-[#D9A66C] text-[#D9A66C]" />
                    ))}
                  </span>
                  <span className="font-semibold text-[#F5ECE2] tabular-nums">4.9 / 5.0</span>
                  <span className="text-[#C4B2A2]/70" aria-hidden="true">·</span>
                  <span>340+ ulasan pengunjung outlet</span>
                </div>
              </div>

              <div className="gsap-ulasan-head flex items-center gap-2.5 self-start md:self-end">
                <button
                  type="button"
                  onClick={() => scrollReviews(-1)}
                  aria-label="Geser ulasan ke kiri"
                  className="min-h-[44px] min-w-[44px] rounded-full bg-[#F5ECE2]/[0.06] backdrop-blur-md border border-[#F5ECE2]/[0.14] text-[#F5ECE2] hover:border-[#D9A66C]/60 hover:bg-[#D9A66C]/15 transition-colors inline-flex items-center justify-center"
                >
                  <ChevronLeft className="w-5 h-5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollReviews(1)}
                  aria-label="Geser ulasan ke kanan"
                  className="min-h-[44px] min-w-[44px] rounded-full bg-[#F5ECE2]/[0.06] backdrop-blur-md border border-[#F5ECE2]/[0.14] text-[#F5ECE2] hover:border-[#D9A66C]/60 hover:bg-[#D9A66C]/15 transition-colors inline-flex items-center justify-center"
                >
                  <ChevronRight className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div
              ref={reviewScrollerRef}
              role="region"
              aria-label="Carousel ulasan pelanggan"
              onMouseEnter={pauseMarquee}
              onMouseLeave={resumeMarquee}
              onFocus={pauseMarquee}
              onBlur={resumeMarquee}
              className={`gsap-ulasan-track py-2 -mx-4 px-4 sm:mx-0 sm:px-0 ${
                prefersReducedMotion ? 'overflow-x-auto' : 'overflow-hidden'
              }`}
              style={
                prefersReducedMotion
                  ? undefined
                  : {
                      maskImage:
                        'linear-gradient(to right, transparent 0%, black 4%, black 96%, transparent 100%)',
                      WebkitMaskImage:
                        'linear-gradient(to right, transparent 0%, black 4%, black 96%, transparent 100%)',
                    }
              }
            >
              <div
                ref={reviewMarqueeRef}
                className="flex w-max gap-5 pr-5 will-change-transform"
              >
                {(prefersReducedMotion
                  ? CUSTOMER_REVIEWS
                  : [...CUSTOMER_REVIEWS, ...CUSTOMER_REVIEWS]
                ).map((review, dupIdx) => (
                  <article
                    key={`${review.id}-${dupIdx}`}
                    aria-hidden={!prefersReducedMotion && dupIdx >= CUSTOMER_REVIEWS.length}
                    className="w-[300px] sm:w-[355px] lg:w-[385px] shrink-0 rounded-2xl p-6 flex flex-col justify-between gap-5 bg-[#1B120D]/92 border border-[#F5ECE2]/[0.14] hover:border-[#D9A66C]/45 hover:-translate-y-1 transition-all duration-300 shadow-[inset_0_1px_0_rgba(245,236,226,0.12),0_18px_36px_-24px_rgba(0,0,0,0.85)]"
                  >
                    <div className="space-y-4">
                      <div className="flex items-center justify-between gap-3">
                        <div
                          className="inline-flex items-center gap-0.5 text-[#D9A66C]"
                          aria-label={`Rating ${review.rating} dari 5 bintang`}
                        >
                          {Array.from({ length: review.rating }).map((_, idx) => (
                            <Star
                              key={idx}
                              className="w-3.5 h-3.5 fill-[#D9A66C] text-[#D9A66C]"
                              aria-hidden="true"
                            />
                          ))}
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-[#D9A66C]/[0.12] border border-[#D9A66C]/25 text-[11px] font-medium text-[#E8C79F] truncate">
                          {review.tag}
                        </span>
                      </div>

                      <p className="text-sm sm:text-[15px] leading-relaxed text-[#F5ECE2]/92">
                        &ldquo;{review.quote}&rdquo;
                      </p>
                    </div>

                    <div className="pt-4 border-t border-[#F5ECE2]/[0.1] flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          aria-hidden="true"
                          className="w-10 h-10 rounded-full bg-[#D9A66C]/[0.16] border border-[#D9A66C]/35 text-[#E8C79F] font-display text-base font-semibold flex items-center justify-center shrink-0"
                        >
                          {review.initials}
                        </div>
                        <div className="min-w-0">
                          <span className="block text-sm font-semibold text-[#F5ECE2] truncate">
                            {review.name}
                          </span>
                          <span className="block text-xs text-[#C4B2A2] truncate">
                            {review.role}
                          </span>
                        </div>
                      </div>
                      <span className="text-[11px] text-[#C4B2A2]/75 shrink-0">{review.date}</span>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="reservasi" className="bg-[#120C09] pb-16 sm:pb-24 pt-6 scroll-mt-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10">
            <div className="gsap-reservasi-card rounded-2xl overflow-hidden bg-[#1E140F] border border-[#D9A66C]/22 grid grid-cols-1 lg:grid-cols-12 items-center shadow-[0_24px_54px_-28px_rgba(0,0,0,0.85)]">
              <div className="lg:col-span-7 p-7 sm:p-10 lg:p-14 space-y-5">
                <h2
                  className="font-display font-semibold text-[#F5ECE2] leading-[1.08]"
                  style={{ fontSize: 'clamp(2rem, 3.6vw, 3.1rem)' }}
                >
                  Amankan Meja Biliar atau Ruang VIP Sebelum Ramai
                </h2>
                <p className="text-sm sm:text-base text-[#C4B2A2] leading-relaxed max-w-xl">
                  Rencanakan kumpul santai bersama teman, komunitas, atau rekan kantor tanpa perlu
                  antre di jam malam. Pesan meja reguler 9-feet maupun {tableSummary.vipCount} ruang
                  VIP privat lebih awal, lengkap dengan sajian kopi sangrai gelap langsung ke meja.
                </p>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#E8C79F]/90 pt-1">
                  <span>{tableSummary.regularCount} Meja Reguler Emerald</span>
                  <span className="text-[#D9A66C]/50" aria-hidden="true">·</span>
                  <span>{tableSummary.vipCount} Ruang VIP Burgundy</span>
                  <span className="text-[#D9A66C]/50" aria-hidden="true">·</span>
                  <span>Konfirmasi cepat via WhatsApp</span>
                </div>
                <div className="flex flex-wrap gap-3 pt-2">
                  <a
                    href={whatsAppReserveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[48px] px-7 rounded-full bg-[#D9A66C] text-[#1A100A] hover:bg-[#E8C79F] transition-colors font-semibold text-sm inline-flex items-center justify-center"
                  >
                    Reservasi via WhatsApp
                  </a>
                  <a
                    href="#biliar-band-2"
                    className="min-h-[48px] px-6 rounded-full border border-[#D9A66C]/35 text-[#F5ECE2] hover:border-[#D9A66C] transition-colors font-medium text-sm inline-flex items-center justify-center"
                  >
                    Lihat Daftar Tarif
                  </a>
                </div>
              </div>
              <div className="lg:col-span-5 h-full overflow-hidden">
                <img
                  src="/images/v2/story-billiard-lounge.webp"
                  alt="Suasana ruang biliar 9-feet Coffee & Cue dengan lampu gantung kuningan"
                  width={680}
                  height={520}
                  loading="lazy"
                  className="gsap-reservasi-photo w-full h-64 lg:h-full object-cover will-change-transform"
                />
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer
        id="lokasi"
        className="text-[#C4B2A2] pt-14 pb-24 scroll-mt-20"
        style={{
          background: 'linear-gradient(180deg, #120C09 0%, #0C0705 28%, #0C0705 100%)',
        }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 mb-10 flex items-center gap-4" aria-hidden="true">
          <span className="flex-1 h-px bg-gradient-to-r from-transparent via-[#D9A66C]/20 to-transparent" />
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 grid grid-cols-1 md:grid-cols-12 gap-10">
          <div className="gsap-footer-col md:col-span-5 space-y-3">
            <a
              href="#racikan"
              aria-label="Coffee & Cue Makassar, kembali ke atas"
              className="inline-block"
            >
              <img
                src="/images/v2/logo-white.webp"
                alt="Logo Coffee & Cue Makassar"
                width={144}
                height={100}
                loading="lazy"
                className="h-16 sm:h-[72px] w-auto object-contain"
              />
            </a>
            <p className="text-sm leading-relaxed max-w-sm">
              {outletInfo.outletAddress}. Buka setiap hari pukul {outletInfo.openTime}{' '}
              hingga {outletInfo.closeTime} WITA.
            </p>
            <p className="text-xs text-[#C4B2A2]/75">
              Specialty Coffee Bar &amp; 9-Feet Billiard Lounge di tepi Pantai Losari.
            </p>
          </div>

          <div className="gsap-footer-col md:col-span-3 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F5ECE2]">
              Navigasi
            </h3>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              {[
                ...NAV_LINKS,
                { href: '#ulasan', label: 'Ulasan' },
                { href: '#reservasi', label: 'Reservasi' },
              ].map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    className="hover:text-[#F5ECE2] transition-colors min-h-[44px] inline-flex items-center"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="gsap-footer-col md:col-span-4 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F5ECE2]">
              Kontak &amp; Lokasi
            </h3>
            <ul className="space-y-1 text-sm">
              <li>
                <a
                  href={whatsAppDirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#F5ECE2] transition-colors min-h-[44px] inline-flex items-center"
                >
                  WhatsApp: {outletInfo.outletPhone}
                </a>
              </li>
              <li>
                <a
                  href="https://instagram.com/coffeeandcue.mks"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#F5ECE2] transition-colors min-h-[44px] inline-flex items-center"
                >
                  Instagram: @coffeeandcue.mks
                </a>
              </li>
              <li>
                <a
                  href={googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#F5ECE2] transition-colors min-h-[44px] inline-flex items-center"
                >
                  Google Maps: {outletInfo.outletAddress}
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="max-w-[1280px] mx-auto mt-10 pt-6 border-t border-[#D9A66C]/12 flex flex-wrap items-center justify-between gap-3 text-xs text-[#C4B2A2]/75">
          <span>© 2026 {outletInfo.outletName}</span>
          {IS_DEMO_MODE && (
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onOpenAdmin}
                className="hover:text-[#F5ECE2] transition-colors cursor-pointer"
              >
                Panel Pengelola
              </button>
              <a
                href={
                  typeof window !== 'undefined' && window.location.port === '5177'
                    ? `${window.location.protocol}//${window.location.hostname}:5176/`
                    : '/pos/'
                }
                className="hover:text-[#F5ECE2] transition-colors"
              >
                Terminal Kasir POS
              </a>
              <button
                type="button"
                onClick={onOpenReceiptDemo}
                className="hover:text-[#F5ECE2] transition-colors cursor-pointer"
              >
                Contoh Struk QR
              </button>
              <a
                href="https://github.com/Nafis255/coffee-and-cue"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#F5ECE2] transition-colors"
              >
                Repositori GitHub
              </a>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
};
