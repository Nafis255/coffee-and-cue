import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  ChevronsLeft,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ReceiptText,
  Settings,
  ShieldAlert,
  Timer,
  UtensilsCrossed,
  X,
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

export const ADMIN_SCREEN_PATHS: Record<AdminScreenId, string> = {
  A2: '/admin',
  A3: '/admin/menu',
  A4: '/admin/menu/resep',
  A5: '/admin/stok',
  A6: '/admin/stok/pembelian',
  A7: '/admin/stok/opname',
  A8: '/admin/meja',
  A9: '/admin/laporan',
  A10: '/admin/pesanan',
  A11: '/admin/aktivitas',
  A12: '/admin/pengaturan',
  A13: '/admin/perangkat',
};

export function screenFromAdminPath(pathname: string): AdminScreenId {
  const normalized = pathname.replace(/\/+$/, '') || '/admin';
  const entries = Object.entries(ADMIN_SCREEN_PATHS) as Array<[AdminScreenId, string]>;
  const exact = entries.find(([, path]) => path === normalized);
  return exact ? exact[0] : 'A2';
}

export function formatRoleLabel(role: AuthUser['role']): string {
  switch (role) {
    case 'owner':
      return 'Pemilik';
    case 'manager':
      return 'Manajer';
    case 'cashier':
      return 'Kasir';
    case 'kitchen':
      return 'Dapur';
    default:
      return role;
  }
}

interface NavTabSpec {
  id: AdminScreenId;
  label: string;
}

interface NavGroupSpec {
  key: string;
  label: string;
  defaultScreen: AdminScreenId;
  screens: AdminScreenId[];
  icon: React.ReactNode;
  tabs?: NavTabSpec[];
}

interface AdminShellProps {
  activeScreen: AdminScreenId;
  onNavigate: (screen: AdminScreenId) => void;
  user: AuthUser;
  outletName?: string;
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

const TOOLTIP_CLASS =
  'pointer-events-none absolute left-[calc(100%+14px)] top-1/2 -translate-y-1/2 -translate-x-1 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-150 ease-out whitespace-nowrap rounded-xl bg-[#24170f] text-[#fbf1e6] border border-[#e3bd8f]/25 px-3 py-1.5 text-xs font-medium shadow-[0_12px_28px_-8px_rgba(20,10,4,0.65)] z-50';

const TOOLTIP_ARROW_CLASS =
  'absolute -left-1 top-1/2 -translate-y-1/2 w-2 h-2 rotate-45 bg-[#24170f] border-l border-b border-[#e3bd8f]/25';

export const AdminShell: React.FC<AdminShellProps> = ({
  activeScreen,
  onNavigate,
  user,
  outletName = 'Coffee & Cue Makassar',
  onLogout,
  playIntroOnMount = false,
  onIntroComplete,
  children,
}) => {
  // Desktop sidebar defaults to compact 58px icon-rail with tooltips; clicking the sidebar logo expands/collapses it
  const [expanded, setExpanded] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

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
    if (rect.width === 0 || rect.height === 0) {
      return { startX, startY, endX: 31, endY: 38, clipX: 59, clipY: 66, scale: 0.5 };
    }
    const stageRect = stageRef.current?.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const clipX = stageRect ? cx - stageRect.left : cx;
    const clipY = stageRect ? cy - stageRect.top : cy;
    const scale = rect.width / 56;
    return { startX, startY, endX: cx - 28, endY: cy - 28, clipX, clipY, scale };
  }, []);

  const skipIntro = useCallback(() => {
    setIntroPhase('idle');
    onIntroComplete?.();
  }, [onIntroComplete]);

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

  useEffect(() => {
    if (introPhase === 'idle') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skipIntro();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [introPhase, skipIntro]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const navGroups: NavGroupSpec[] = [
    {
      key: 'dashboard',
      label: 'Dashboard',
      defaultScreen: 'A2',
      screens: ['A2'],
      icon: <LayoutDashboard className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      key: 'menu',
      label: 'Menu & Resep',
      defaultScreen: 'A3',
      screens: ['A3', 'A4'],
      icon: <UtensilsCrossed className="w-[18px] h-[18px] shrink-0" />,
      tabs: [
        { id: 'A3', label: 'Daftar Menu' },
        { id: 'A4', label: 'Editor Resep & HPP' },
      ],
    },
    {
      key: 'stock',
      label: 'Stok & Bahan',
      defaultScreen: 'A5',
      screens: ['A5', 'A6', 'A7'],
      icon: <Package className="w-[18px] h-[18px] shrink-0" />,
      tabs: [
        { id: 'A5', label: 'Bahan & Kartu Stok' },
        { id: 'A6', label: 'Pembelian Bahan' },
        { id: 'A7', label: 'Opname & Bahan Rusak' },
      ],
    },
    {
      key: 'tables',
      label: 'Meja & Tarif',
      defaultScreen: 'A8',
      screens: ['A8'],
      icon: <Timer className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      key: 'reports',
      label: 'Laporan',
      defaultScreen: 'A9',
      screens: ['A9'],
      icon: <BarChart3 className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      key: 'orders',
      label: 'Riwayat Pesanan',
      defaultScreen: 'A10',
      screens: ['A10'],
      icon: <ReceiptText className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      key: 'activity',
      label: 'Log Aktivitas',
      defaultScreen: 'A11',
      screens: ['A11'],
      icon: <ShieldAlert className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      key: 'settings',
      label: user.role === 'owner' ? 'Pengaturan' : 'Akun & Perangkat',
      defaultScreen: 'A12',
      screens: ['A12', 'A13'],
      icon: <Settings className="w-[18px] h-[18px] shrink-0" />,
      tabs: [
        {
          id: 'A12',
          label: user.role === 'owner' ? 'Staf & Pengaturan' : 'Akun & Kata Sandi',
        },
        { id: 'A13', label: 'Perangkat Kasir' },
      ],
    },
  ];

  const activeGroup = navGroups.find((g) => g.screens.includes(activeScreen)) ?? navGroups[0];
  const activeTabLabel =
    activeGroup?.tabs?.find((t) => t.id === activeScreen)?.label ?? activeGroup?.label ?? 'Dashboard';

  const roleLabel = formatRoleLabel(user.role);
  const initials = user.name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleSelectNav = (screen: AdminScreenId) => {
    setMobileNavOpen(false);
    onNavigate(screen);
  };

  const isIntroVisible = introPhase !== 'idle';
  const stageClipPath =
    introPhase === 'logo-in' || introPhase === 'logo-fly'
      ? `circle(0px at ${introTarget.clipX}px ${introTarget.clipY}px)`
      : introPhase === 'reveal'
        ? `circle(${maxRadius}px at ${introTarget.clipX}px ${introTarget.clipY}px)`
        : undefined;

  return (
    <div className="min-h-screen relative">
      {isIntroVisible && (
        <div
          aria-hidden="true"
          onClick={skipIntro}
          className="fixed inset-0 z-10 overflow-hidden cursor-pointer"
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
            className="fixed left-0 top-0 w-14 h-14 flex items-center justify-center pointer-events-none"
          >
            <img
              src="/images/v2/logo-mark-white.webp"
              alt=""
              className="w-14 h-auto object-contain"
            />
          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: introPhase === 'logo-in' ? 1 : 0 }}
            transition={{ duration: 0.35 }}
            className="fixed inset-x-0 top-1/2 mt-10 text-center text-xs tracking-[0.14em] uppercase text-[#faecdc]/65 pointer-events-none"
          >
            Coffee &amp; Cue Workspace
          </motion.div>
        </div>
      )}

      {/* Mobile Navigation Drawer (< lg) */}
      {mobileNavOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi panel pengelola"
          className="fixed inset-0 z-50 lg:hidden flex"
        >
          <button
            type="button"
            aria-label="Tutup latar menu"
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 bg-[#120C09]/60 backdrop-blur-[2px] cursor-pointer"
          />
          <nav className="admin-side relative z-10 w-[276px] max-w-[85vw] h-full p-4 flex flex-col justify-between overflow-y-auto shadow-2xl">
            <div className="flex flex-col gap-2 w-full">
              <div className="flex items-center justify-between px-2 pb-2 border-b border-white/10">
                <button
                  type="button"
                  onClick={() => handleSelectNav('A2')}
                  aria-label="Kembali ke Dashboard"
                  className="flex items-center gap-2.5 min-h-[40px] rounded-xl px-1.5 hover:bg-white/10 transition-colors cursor-pointer min-w-0"
                >
                  <img
                    src="/images/v2/logo-mark-white.webp"
                    alt="Coffee & Cue"
                    width={28}
                    height={23}
                    className="w-7 h-auto object-contain shrink-0"
                  />
                  <div className="text-left min-w-0">
                    <div className="text-xs font-semibold text-[#fbf1e6] truncate leading-tight">
                      {outletName}
                    </div>
                    <div className="text-[10px] uppercase tracking-[0.12em] text-[#e3bd8f]/85">
                      Panel Pengelola
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Tutup menu navigasi"
                  className="w-10 h-10 rounded-xl text-[#faecdc]/80 hover:text-white hover:bg-white/10 grid place-items-center cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex flex-col gap-1 w-full pt-1">
                {navGroups.map((group) => {
                  const isActive = group.screens.includes(activeScreen);
                  return (
                    <button
                      key={group.key}
                      type="button"
                      aria-label={group.label}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => handleSelectNav(group.defaultScreen)}
                      className={`min-h-[42px] rounded-2xl transition-colors cursor-pointer flex items-center gap-3 px-3 w-full text-left ${
                        isActive
                          ? 'admin-side-glow text-[#2e1f17] font-semibold'
                          : 'text-[#faecdc]/80 hover:text-white hover:bg-white/10 font-medium'
                      }`}
                    >
                      {group.icon}
                      <span className="text-[13px] truncate">{group.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-3 border-t border-white/10 w-full">
              <div className="flex items-center gap-2.5 px-2 py-1">
                <div className="w-9 h-9 rounded-full bg-[#e3bd8f]/20 border border-[#e3bd8f]/40 text-[#f4dcbc] text-[11px] font-bold grid place-items-center shrink-0">
                  {initials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[#fbf1e6] truncate">{user.name}</div>
                  <div className="text-[11px] text-[#e3bd8f]">{roleLabel}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                aria-label="Keluar dari Panel Pengelola"
                className="min-h-[40px] rounded-xl text-[#faecdc]/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer flex items-center gap-2.5 px-3 w-full text-xs font-medium"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Keluar</span>
              </button>
            </div>
          </nav>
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
          {/* Desktop Espresso Floating Pill Sidebar (default 58px icon-rail + tooltips; click logo to expand/collapse) */}
          <nav
            aria-label="Navigasi panel pengelola"
            className={`admin-side hidden lg:flex sticky top-3 self-start flex-none min-h-[calc(100vh-56px)] flex-col justify-between py-4 z-40 transition-[width,border-radius,padding] duration-200 print-hide ${
              expanded
                ? 'w-[228px] rounded-[26px] px-2.5 items-stretch'
                : 'w-[58px] rounded-[30px] px-0 items-center'
            }`}
          >
            <div className={`flex flex-col gap-2 w-full ${expanded ? 'items-stretch' : 'items-center'}`}>
              <button
                ref={logoBtnRef}
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                aria-expanded={expanded}
                aria-label={expanded ? 'Lipat menu navigasi' : 'Perluas menu navigasi'}
                title={expanded ? 'Lipat menu navigasi' : undefined}
                className={`group relative rounded-[14px] hover:bg-white/10 transition-colors cursor-pointer ${
                  expanded
                    ? 'w-full min-h-[44px] px-2 py-1.5 mb-1 flex items-center justify-between gap-2 border-b border-white/10 rounded-b-none pb-3'
                    : 'w-10 h-10 grid place-items-center mb-2'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <img
                    ref={logoImgRef}
                    src="/images/v2/logo-mark-white.webp"
                    alt="Coffee & Cue"
                    width={28}
                    height={23}
                    className="w-7 h-auto object-contain shrink-0"
                  />
                  {expanded && (
                    <span className="text-left min-w-0">
                      <span className="block text-xs font-semibold text-[#fbf1e6] truncate leading-tight">
                        {outletName}
                      </span>
                      <span className="block text-[10px] uppercase tracking-[0.12em] text-[#e3bd8f]/85">
                        Panel Pengelola
                      </span>
                    </span>
                  )}
                </span>
                {expanded ? (
                  <ChevronsLeft className="w-4 h-4 text-[#faecdc]/70 group-hover:text-white shrink-0" />
                ) : (
                  <span role="tooltip" className={TOOLTIP_CLASS}>
                    <span aria-hidden="true" className={TOOLTIP_ARROW_CLASS} />
                    Perluas Menu
                  </span>
                )}
              </button>

              <div className={`flex flex-col gap-1.5 w-full ${expanded ? 'items-stretch' : 'items-center'}`}>
                {navGroups.map((group) => {
                  const isActive = group.screens.includes(activeScreen);
                  return (
                    <button
                      key={group.key}
                      type="button"
                      aria-label={group.label}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => handleSelectNav(group.defaultScreen)}
                      className={`group relative transition-colors cursor-pointer ${
                        expanded
                          ? 'w-full min-h-[42px] px-3 rounded-full flex items-center gap-3 text-left'
                          : 'w-[42px] h-[42px] rounded-full grid place-items-center'
                      } ${
                        isActive
                          ? 'text-[#2e1f17] font-semibold'
                          : 'text-[#faecdc]/70 hover:text-white hover:bg-white/10 font-medium'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="admin-side-active"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="admin-side-glow absolute inset-0 rounded-full"
                        />
                      )}
                      <span className="relative z-10 shrink-0">{group.icon}</span>
                      {expanded && (
                        <span className="relative z-10 text-[13px] truncate">{group.label}</span>
                      )}
                      {!expanded && (
                        <span role="tooltip" className={TOOLTIP_CLASS}>
                          <span aria-hidden="true" className={TOOLTIP_ARROW_CLASS} />
                          {group.label}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              className={`flex flex-col gap-2 pt-3 border-t border-white/10 ${
                expanded ? 'w-full items-stretch' : 'w-8 items-center'
              }`}
            >
              {expanded ? (
                <div className="flex items-center gap-2.5 px-2 py-1">
                  <div className="w-9 h-9 rounded-full bg-[#e3bd8f]/20 border border-[#e3bd8f]/40 text-[#f4dcbc] text-[11px] font-bold grid place-items-center shrink-0">
                    {initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[#fbf1e6] truncate">{user.name}</div>
                    <div className="text-[11px] text-[#e3bd8f]">{roleLabel}</div>
                  </div>
                </div>
              ) : (
                <div
                  tabIndex={0}
                  aria-label={`${user.name} (${roleLabel})`}
                  className="group relative w-9 h-9 rounded-full bg-[#e3bd8f]/20 border border-[#e3bd8f]/40 text-[#f4dcbc] text-[11px] font-bold grid place-items-center"
                >
                  {initials}
                  <span role="tooltip" className={TOOLTIP_CLASS}>
                    <span aria-hidden="true" className={TOOLTIP_ARROW_CLASS} />
                    {user.name} · <span className="text-[#e3bd8f]">{roleLabel}</span>
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={onLogout}
                aria-label="Keluar"
                className={`group relative text-[#faecdc]/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer ${
                  expanded
                    ? 'min-h-[40px] rounded-full flex items-center gap-2.5 px-3 w-full text-xs font-medium'
                    : 'w-9 h-9 rounded-full grid place-items-center'
                }`}
              >
                <LogOut className="w-4 h-4 shrink-0" />
                {expanded && <span>Keluar</span>}
                {!expanded && (
                  <span role="tooltip" className={TOOLTIP_CLASS}>
                    <span aria-hidden="true" className={TOOLTIP_ARROW_CLASS} />
                    Keluar
                  </span>
                )}
              </button>
            </div>
          </nav>

          {/* Main Workspace Area */}
          <div className="flex-1 min-w-0 flex flex-col gap-3.5">
            {/* Compact Top Header + Mobile Menu Button */}
            <header className="flex flex-wrap items-center justify-between gap-2.5 px-1 print-hide">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(true)}
                  aria-label="Buka menu navigasi"
                  aria-expanded={mobileNavOpen}
                  className="lg:hidden w-11 h-11 rounded-2xl bg-[#2e1f17] text-[#fbf1e6] grid place-items-center shrink-0 cursor-pointer shadow-sm"
                >
                  <Menu className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <div className="text-[11px] uppercase tracking-[0.12em] text-[#5e4d41] font-semibold truncate">
                    Panel Pengelola · {outletName}
                  </div>
                  <div className="text-base sm:text-lg font-semibold text-[#2a1d15] leading-tight truncate">
                    {activeTabLabel}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="hidden sm:inline-flex rounded-full bg-white/80 border border-[#2a1d15]/10 px-3 py-1.5 font-semibold text-[#2a1d15]">
                  {user.name}
                </span>
                <span className="rounded-full bg-[#3a2619] text-[#f0cfa6] px-3 py-1.5 font-semibold">
                  {roleLabel}
                </span>
              </div>
            </header>

            {/* Contextual Module Sub-Tabs for consolidated sections */}
            {activeGroup?.tabs && activeGroup.tabs.length > 1 && (
              <div
                role="tablist"
                aria-label={`Submenu ${activeGroup.label}`}
                className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-white/65 border border-[#2a1d15]/10 print-hide"
              >
                {activeGroup.tabs.map((tab) => {
                  const isTabActive = activeScreen === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isTabActive}
                      onClick={() => onNavigate(tab.id)}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                        isTabActive
                          ? 'bg-[#2e1f17] text-[#fbf1e6] shadow-sm'
                          : 'text-[#5e4d41] hover:bg-[#2a1d15]/8 hover:text-[#2a1d15]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}

            <main className="flex-1 min-w-0">{children}</main>
          </div>
        </div>
      </div>
    </div>
  );
};
