import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  ChefHat,
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  MonitorSmartphone,
  Package,
  ReceiptText,
  ShieldAlert,
  Timer,
  Truck,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import type { AuthUser } from '../lib/api.js';

export type AdminScreenId =
  | 'A2'
  | 'A3'
  | 'A4'
  | 'A5'
  | 'A6'
  | 'A7'
  | 'A8'
  | 'A9'
  | 'A10'
  | 'A11'
  | 'A12'
  | 'A13';

interface AdminShellProps {
  activeScreen: AdminScreenId;
  onNavigate: (screen: AdminScreenId) => void;
  user: AuthUser;
  onLogout: () => void;
  playIntroOnMount?: boolean;
  onIntroComplete?: () => void;
  children: React.ReactNode;
}

interface ParticleSpec {
  left: string;
  top: string;
  dur: string;
  del: string;
  dx: string;
  dy: string;
  scale: number;
}

function buildParticles(): ParticleSpec[] {
  return Array.from({ length: 28 }, (_, i) => {
    const seed = (i + 1) * 37;
    return {
      left: `${(seed * 29) % 100}%`,
      top: `${(seed * 53) % 100}%`,
      dur: `${6 + (seed % 7)}s`,
      del: `-${(seed * 13) % 8}s`,
      dx: `${(seed % 160) - 80}px`,
      dy: `${-40 - (seed % 130)}px`,
      scale: 0.5 + (seed % 10) / 10,
    };
  });
}

export const AdminShell: React.FC<AdminShellProps> = ({
  activeScreen,
  onNavigate,
  user,
  onLogout,
  playIntroOnMount = false,
  onIntroComplete,
  children,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const logoBtnRef = useRef<HTMLButtonElement | null>(null);
  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const [introPhase, setIntroPhase] = useState<'idle' | 'logo-in' | 'logo-fly' | 'reveal'>(() => {
    if (!playIntroOnMount) return 'idle';
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return prefersReduced ? 'idle' : 'logo-in';
  });
  const [introTarget, setIntroTarget] = useState(() => {
    const cw = typeof document !== 'undefined' ? document.documentElement.clientWidth : 1280;
    const ch = typeof document !== 'undefined' ? document.documentElement.clientHeight : 800;
    return {
      startX: cw / 2 - 28,
      startY: ch / 2 - 28,
      endX: 31,
      endY: 38,
      clipX: 59,
      clipY: 66,
      scale: 0.5,
    };
  });
  const [maxRadius, setMaxRadius] = useState(() =>
    typeof window !== 'undefined' ? Math.hypot(window.innerWidth, window.innerHeight) * 1.08 : 1800
  );

  const particles = useMemo(() => buildParticles(), []);

  const measureLogoTarget = useCallback(() => {
    const cw = typeof document !== 'undefined' ? document.documentElement.clientWidth : 1280;
    const ch = typeof document !== 'undefined' ? document.documentElement.clientHeight : 800;
    const startX = cw / 2 - 28;
    const startY = ch / 2 - 28;
    const el = logoImgRef.current ?? logoBtnRef.current;
    if (!el) {
      return { startX, startY, endX: 31, endY: 38, clipX: 59, clipY: 66, scale: 0.5 };
    }
    const rect = el.getBoundingClientRect();
    const stageRect = stageRef.current?.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const clipX = stageRect ? cx - stageRect.left : cx;
    const clipY = stageRect ? cy - stageRect.top : cy;
    const scale = rect.width > 0 ? rect.width / 56 : 0.5;
    return { startX, startY, endX: cx - 28, endY: cy - 28, clipX, clipY, scale };
  }, []);

  const playIntro = useCallback(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setIntroPhase('idle');
      return;
    }
    setIntroTarget(measureLogoTarget());
    setMaxRadius(Math.hypot(window.innerWidth, window.innerHeight) * 1.08);
    setIntroPhase('logo-in');
  }, [measureLogoTarget]);

  useEffect(() => {
    if (introPhase === 'logo-in') {
      const id = window.setTimeout(() => {
        setIntroTarget(measureLogoTarget());
        setMaxRadius(Math.hypot(window.innerWidth, window.innerHeight) * 1.08);
        setIntroPhase('logo-fly');
      }, 650);
      return () => window.clearTimeout(id);
    }
    if (introPhase === 'logo-fly') {
      const id = window.setTimeout(() => setIntroPhase('reveal'), 620);
      return () => window.clearTimeout(id);
    }
    if (introPhase === 'reveal') {
      const id = window.setTimeout(() => {
        setIntroPhase('idle');
        onIntroComplete?.();
      }, 1050);
      return () => window.clearTimeout(id);
    }
  }, [introPhase, measureLogoTarget, onIntroComplete]);

  const allNavLinks: Array<{ id: AdminScreenId; label: string; icon: React.ReactNode; ownerOnly?: boolean }> = [
    {
      id: 'A2',
      label: user.role === 'owner' ? 'A2 · Dashboard Pemilik' : 'A2 · Dashboard Manajer',
      icon: <LayoutDashboard className="w-[18px] h-[18px]" />,
    },
    { id: 'A3', label: 'A3 · Kelola Menu', icon: <UtensilsCrossed className="w-[18px] h-[18px]" /> },
    { id: 'A4', label: 'A4 · Editor Resep & HPP', icon: <ChefHat className="w-[18px] h-[18px]" /> },
    { id: 'A5', label: 'A5 · Bahan & Kartu Stok', icon: <Package className="w-[18px] h-[18px]" /> },
    { id: 'A6', label: 'A6 · Pembelian Bahan', icon: <Truck className="w-[18px] h-[18px]" /> },
    { id: 'A7', label: 'A7 · Opname & Waste', icon: <ClipboardCheck className="w-[18px] h-[18px]" /> },
    { id: 'A8', label: 'A8 · Meja & Tarif', icon: <Timer className="w-[18px] h-[18px]" /> },
    { id: 'A9', label: 'A9 · Laporan & Ekspor', icon: <BarChart3 className="w-[18px] h-[18px]" /> },
    { id: 'A10', label: 'A10 · Riwayat Pesanan', icon: <ReceiptText className="w-[18px] h-[18px]" /> },
    { id: 'A11', label: 'A11 · Log Aktivitas', icon: <ShieldAlert className="w-[18px] h-[18px]" /> },
    { id: 'A12', label: 'A12 · Pengguna & Pengaturan', icon: <Users className="w-[18px] h-[18px]" />, ownerOnly: true },
    { id: 'A13', label: 'A13 · Perangkat Kasir', icon: <MonitorSmartphone className="w-[18px] h-[18px]" /> },
  ];
  const navLinks = allNavLinks.filter((item) => !item.ownerOnly || user.role === 'owner');

  const isIntroVisible = introPhase !== 'idle';
  const stageClipPath =
    introPhase === 'logo-in' || introPhase === 'logo-fly'
      ? `circle(0px at ${introTarget.clipX}px ${introTarget.clipY}px)`
      : introPhase === 'reveal'
        ? `circle(${maxRadius}px at ${introTarget.clipX}px ${introTarget.clipY}px)`
        : undefined;

  const initials = user.name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen relative">
      {isIntroVisible && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-10 overflow-hidden pointer-events-none"
          style={{
            background:
              'radial-gradient(60% 55% at 50% 50%, #5a3a26 0%, #2b1b12 45%, #140b06 100%)',
          }}
        >
          {particles.map((p, idx) => (
            <span
              key={idx}
              className="admin-particle absolute w-[3px] h-[3px] rounded-full bg-[#f4dcbc] opacity-0"
              style={
                {
                  left: p.left,
                  top: p.top,
                  transform: `scale(${p.scale})`,
                  '--dur': p.dur,
                  '--del': p.del,
                  '--dx': p.dx,
                  '--dy': p.dy,
                } as React.CSSProperties
              }
            />
          ))}

          <motion.div
            initial={{ opacity: 0, scale: 0.65, x: introTarget.startX, y: introTarget.startY }}
            animate={
              introPhase === 'logo-fly' || introPhase === 'reveal'
                ? {
                    opacity: 1,
                    scale: introTarget.scale,
                    x: introTarget.endX,
                    y: introTarget.endY,
                  }
                : { opacity: 1, scale: 1, x: introTarget.startX, y: introTarget.startY }
            }
            transition={{ duration: 0.62, ease: [0.7, 0, 0.2, 1] }}
            style={{ transformOrigin: 'center center' }}
            className="fixed left-0 top-0 w-14 h-14 flex items-center justify-center"
          >
            <img
              src="/images/v2/logo-mark-white.png"
              alt=""
              className="w-14 h-auto object-contain"
            />
          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: introPhase === 'logo-in' ? 1 : 0 }}
            transition={{ duration: 0.35 }}
            className="fixed inset-x-0 top-1/2 mt-10 text-center text-xs tracking-[0.14em] uppercase text-[#faecdc]/65"
          >
            Coffee &amp; Cue Workspace
          </motion.div>
        </div>
      )}

      <div
        ref={stageRef}
        className="admin-stage relative z-20 min-h-screen p-2 sm:p-3.5"
        style={{
          clipPath: stageClipPath,
          transition:
            introPhase === 'reveal'
              ? 'clip-path 1.05s cubic-bezier(0.65, 0, 0.25, 1)'
              : undefined,
        }}
      >
        <div className="admin-shell relative flex gap-3 sm:gap-4 lg:gap-[18px] min-h-[calc(100vh-28px)] rounded-[24px] sm:rounded-[30px] p-2.5 sm:p-4">
          {/* 58px Espresso Floating Pill Sidebar (1:1 ui-prototype-v2) */}
          <nav
            aria-label="Navigasi panel pengelola"
            className="admin-side sticky top-3 self-start flex-none w-[52px] sm:w-[58px] min-h-[calc(100vh-56px)] rounded-[26px] sm:rounded-[30px] flex flex-col items-center justify-between py-3.5 sm:py-4 z-40"
          >
            <div className="flex flex-col items-center gap-2 w-full">
              <button
                ref={logoBtnRef}
                type="button"
                onClick={playIntro}
                aria-label="Putar ulang animasi intro"
                className="group relative w-10 h-10 rounded-[14px] grid place-items-center mb-2 hover:bg-white/10 transition-colors cursor-pointer"
              >
                <img
                  ref={logoImgRef}
                  src="/images/v2/logo-mark-white.png"
                  alt="Coffee & Cue"
                  width={28}
                  height={23}
                  className="w-7 h-auto object-contain"
                />
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-[calc(100%+14px)] top-1/2 -translate-y-1/2 -translate-x-1 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-150 ease-out whitespace-nowrap rounded-xl bg-[#24170f] text-[#fbf1e6] border border-[#e3bd8f]/25 px-3 py-1.5 text-xs font-medium shadow-[0_12px_28px_-8px_rgba(20,10,4,0.65)] z-50"
                >
                  <span
                    aria-hidden="true"
                    className="absolute -left-1 top-1/2 -translate-y-1/2 w-2 h-2 rotate-45 bg-[#24170f] border-l border-b border-[#e3bd8f]/25"
                  />
                  Putar Ulang Intro
                </span>
              </button>

              <div className="flex flex-col items-center gap-1.5 w-full">
                {navLinks.map((item) => {
                  const active = activeScreen === item.id;
                  const [codePart, namePart] = item.label.split(' · ');
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => onNavigate(item.id)}
                      className={`group relative w-[40px] h-[40px] sm:w-[42px] sm:h-[42px] rounded-full grid place-items-center transition-colors cursor-pointer ${
                        active ? 'text-[#2e1f17]' : 'text-[#faecdc]/65 hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="admin-side-active"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="admin-side-glow absolute inset-0 rounded-full"
                        />
                      )}
                      <span className="relative z-10">{item.icon}</span>
                      <span
                        role="tooltip"
                        className="pointer-events-none absolute left-[calc(100%+14px)] top-1/2 -translate-y-1/2 -translate-x-1 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-150 ease-out whitespace-nowrap rounded-xl bg-[#24170f] text-[#fbf1e6] border border-[#e3bd8f]/25 px-3 py-1.5 text-xs font-medium shadow-[0_12px_28px_-8px_rgba(20,10,4,0.65)] z-50 flex items-center gap-1.5"
                      >
                        <span
                          aria-hidden="true"
                          className="absolute -left-1 top-1/2 -translate-y-1/2 w-2 h-2 rotate-45 bg-[#24170f] border-l border-b border-[#e3bd8f]/25"
                        />
                        <span className="text-[10.5px] font-bold text-[#e3bd8f] tracking-wide">
                          {codePart}
                        </span>
                        {namePart && <span className="text-[#fbf1e6]">{namePart}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col items-center gap-2 pt-3 border-t border-white/10 w-8">
              <div
                tabIndex={0}
                aria-label={`${user.name} (${user.role})`}
                className="group relative w-9 h-9 rounded-full bg-[#e3bd8f]/20 border border-[#e3bd8f]/40 text-[#f4dcbc] text-[11px] font-bold grid place-items-center"
              >
                {initials}
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-[calc(100%+14px)] top-1/2 -translate-y-1/2 -translate-x-1 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-150 ease-out whitespace-nowrap rounded-xl bg-[#24170f] text-[#fbf1e6] border border-[#e3bd8f]/25 px-3 py-1.5 text-xs font-medium shadow-[0_12px_28px_-8px_rgba(20,10,4,0.65)] z-50"
                >
                  <span
                    aria-hidden="true"
                    className="absolute -left-1 top-1/2 -translate-y-1/2 w-2 h-2 rotate-45 bg-[#24170f] border-l border-b border-[#e3bd8f]/25"
                  />
                  {user.name} · <span className="capitalize text-[#e3bd8f]">{user.role}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={onLogout}
                aria-label="Keluar ke Login (A1)"
                className="group relative w-9 h-9 rounded-full text-[#faecdc]/65 hover:text-white hover:bg-white/10 grid place-items-center transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-[calc(100%+14px)] top-1/2 -translate-y-1/2 -translate-x-1 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-150 ease-out whitespace-nowrap rounded-xl bg-[#24170f] text-[#fbf1e6] border border-[#e3bd8f]/25 px-3 py-1.5 text-xs font-medium shadow-[0_12px_28px_-8px_rgba(20,10,4,0.65)] z-50"
                >
                  <span
                    aria-hidden="true"
                    className="absolute -left-1 top-1/2 -translate-y-1/2 w-2 h-2 rotate-45 bg-[#24170f] border-l border-b border-[#e3bd8f]/25"
                  />
                  Keluar ke Login (A1)
                </span>
              </button>
            </div>
          </nav>

          {/* Main Workspace Area */}
          <div className="flex-1 min-w-0 flex flex-col gap-4">
            {/* Compact Top Status Bar */}
            <header className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div>
                <div className="text-[11px] uppercase tracking-[0.14em] text-[#8a786b] font-semibold">
                  Panel Pengelola · Coffee &amp; Cue Makassar
                </div>
                <div className="text-sm font-semibold text-[#2a1d15]">
                  {navLinks.find((l) => l.id === activeScreen)?.label}
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="rounded-full bg-white/75 border border-white/80 px-3 py-1 font-semibold text-[#2a1d15]">
                  {user.name}
                </span>
                <span className="rounded-full bg-[#3a2619] text-[#f0cfa6] px-3 py-1 font-semibold capitalize">
                  {user.role}
                </span>
              </div>
            </header>

            <main className="flex-1 min-w-0">{children}</main>
          </div>
        </div>
      </div>
    </div>
  );
};
