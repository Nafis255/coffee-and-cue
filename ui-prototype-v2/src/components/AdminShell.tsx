import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  ChefHat,
  LayoutGrid,
  Timer,
  Receipt,
  Home,
  RotateCcw,
} from 'lucide-react';
import type { ScreenId } from '../App';

interface AdminShellProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId, opts?: { posDark?: boolean }) => void;
  roleLabel: string;
  userName: string;
  children: React.ReactNode;
}

let hasPlayedAdminIntro = false;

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
    const left = `${(seed * 29) % 100}%`;
    const top = `${(seed * 53) % 100}%`;
    const dur = `${6 + (seed % 7)}s`;
    const del = `-${(seed * 13) % 8}s`;
    const dx = `${((seed % 160) - 80)}px`;
    const dy = `${-40 - (seed % 130)}px`;
    const scale = 0.5 + ((seed % 10) / 10);
    return { left, top, dur, del, dx, dy, scale };
  });
}

export const AdminShell: React.FC<AdminShellProps> = ({
  activeScreen,
  onNavigate,
  roleLabel,
  userName,
  children,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const logoBtnRef = useRef<HTMLButtonElement | null>(null);
  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const [introPhase, setIntroPhase] = useState<'idle' | 'logo-in' | 'logo-fly' | 'reveal'>('idle');
  const [introTarget, setIntroTarget] = useState<{
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    clipX: number;
    clipY: number;
    scale: number;
  }>({
    startX: 640,
    startY: 400,
    endX: 31,
    endY: 38,
    clipX: 59,
    clipY: 66,
    scale: 0.5,
  });
  const [maxRadius, setMaxRadius] = useState<number>(1800);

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
    // Intro logo box is 56x56 anchored at fixed left-0 top-0; center lands exactly at (cx, cy)
    const scale = rect.width > 0 ? rect.width / 56 : 0.5;
    return {
      startX,
      startY,
      endX: cx - 28,
      endY: cy - 28,
      clipX,
      clipY,
      scale,
    };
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
    if (!hasPlayedAdminIntro) {
      hasPlayedAdminIntro = true;
      playIntro();
    }
  }, [playIntro]);

  useEffect(() => {
    if (introPhase === 'logo-in') {
      const id = window.setTimeout(() => {
        // Re-measure right before flying so parent transitions have fully settled
        setIntroTarget(measureLogoTarget());
        setMaxRadius(Math.hypot(window.innerWidth, window.innerHeight) * 1.08);
        setIntroPhase('logo-fly');
      }, 780);
      return () => window.clearTimeout(id);
    }
    if (introPhase === 'logo-fly') {
      const id = window.setTimeout(() => setIntroPhase('reveal'), 680);
      return () => window.clearTimeout(id);
    }
    if (introPhase === 'reveal') {
      const id = window.setTimeout(() => setIntroPhase('idle'), 1180);
      return () => window.clearTimeout(id);
    }
  }, [introPhase, measureLogoTarget]);

  const primaryLinks: { id: ScreenId; label: string; icon: React.ReactNode; dark?: boolean }[] = [
    { id: 'A2', label: 'Dashboard Pemilik', icon: <BarChart3 className="w-[18px] h-[18px]" aria-hidden="true" /> },
    { id: 'A4', label: 'Editor Resep & HPP', icon: <ChefHat className="w-[18px] h-[18px]" aria-hidden="true" /> },
    { id: 'K3', label: 'Kasir POS', icon: <LayoutGrid className="w-[18px] h-[18px]" aria-hidden="true" />, dark: true },
    { id: 'K4', label: 'Denah Meja', icon: <Timer className="w-[18px] h-[18px]" aria-hidden="true" />, dark: true },
    { id: 'P2', label: 'Struk Digital', icon: <Receipt className="w-[18px] h-[18px]" aria-hidden="true" /> },
  ];

  const isIntroVisible = introPhase !== 'idle';
  const stageClipPath =
    introPhase === 'logo-in' || introPhase === 'logo-fly'
      ? `circle(0px at ${introTarget.clipX}px ${introTarget.clipY}px)`
      : introPhase === 'reveal'
        ? `circle(${maxRadius}px at ${introTarget.clipX}px ${introTarget.clipY}px)`
        : undefined;

  return (
    <div className="min-h-screen relative">
      {/* Intro Overlay sits BEHIND stage (z-10) so stage's circular clip-path (z-20) reveals over it */}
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
            transition={{ duration: 0.68, ease: [0.7, 0, 0.2, 1] }}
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

      {/* Main Frosted Stage sits ABOVE intro overlay (z-20) and expands via circular clip-path */}
      <div
        ref={stageRef}
        className="admin-stage relative z-20 min-h-screen p-2 sm:p-3.5"
        style={{
          clipPath: stageClipPath,
          transition:
            introPhase === 'reveal'
              ? 'clip-path 1.15s cubic-bezier(0.65, 0, 0.25, 1)'
              : undefined,
        }}
      >
        <div className="admin-shell relative flex gap-3 sm:gap-4 lg:gap-[18px] min-h-[calc(100vh-28px)] rounded-[24px] sm:rounded-[30px] p-2.5 sm:p-4">
          {/* Espresso Floating Pill Sidebar */}
          <nav
            aria-label="Navigasi panel pengelola"
            className="admin-side sticky top-3 self-start flex-none w-[52px] sm:w-[58px] min-h-[calc(100vh-56px)] rounded-[26px] sm:rounded-[30px] flex flex-col items-center py-3.5 sm:py-4 gap-2 z-20"
          >
            <button
              ref={logoBtnRef}
              type="button"
              onClick={playIntro}
              title="Putar ulang animasi intro"
              aria-label="Putar ulang animasi intro Coffee & Cue"
              className="w-10 h-10 rounded-[14px] grid place-items-center mb-3 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <img
                ref={logoImgRef}
                src="/images/v2/logo-mark-white.png"
                alt="Coffee & Cue"
                width={28}
                height={23}
                className="w-7 h-auto object-contain"
              />
            </button>

            <div className="flex flex-col items-center gap-1.5 w-full">
              {primaryLinks.map((item) => {
                const active = activeScreen === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    aria-current={active ? 'page' : undefined}
                    onClick={() =>
                      onNavigate(item.id, item.dark ? { posDark: true } : undefined)
                    }
                    className={`group relative w-[40px] h-[40px] sm:w-[42px] sm:h-[42px] rounded-full grid place-items-center transition-colors cursor-pointer ${
                      active
                        ? 'text-[#2e1f17]'
                        : 'text-[#faecdc]/65 hover:text-white'
                    }`}
                  >
                    {active && (
                      <>
                        <motion.span
                          layoutId="admin-side-glow"
                          transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                          className="admin-side-glow absolute inset-0 rounded-full z-0"
                        />
                        <motion.span
                          layoutId="admin-side-notch"
                          transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                          aria-hidden="true"
                          className="hidden sm:block absolute -right-[15px] top-1/2 -translate-y-1/2 w-[10px] h-[20px] rounded-r-[12px] bg-[#2a1b12]"
                        />
                      </>
                    )}
                    <span className="relative z-10">{item.icon}</span>
                    <span className="pointer-events-none absolute left-[52px] top-1/2 -translate-y-1/2 -translate-x-1.5 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-200 bg-[#2e1f17] text-[#fbf1e6] text-xs font-medium px-2.5 py-1 rounded-lg whitespace-nowrap shadow-lg z-30">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex-1" />

            {/* Bottom Utility Controls */}
            <div className="flex flex-col items-center gap-1.5 pt-2">
              <button
                type="button"
                onClick={playIntro}
                aria-label="Putar ulang intro"
                className="group relative w-[40px] h-[40px] sm:w-[42px] sm:h-[42px] rounded-full grid place-items-center text-[#faecdc]/60 hover:text-white transition-colors cursor-pointer"
              >
                <RotateCcw className="w-[17px] h-[17px]" aria-hidden="true" />
                <span className="pointer-events-none absolute left-[52px] top-1/2 -translate-y-1/2 -translate-x-1.5 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200 bg-[#2e1f17] text-[#fbf1e6] text-xs font-medium px-2.5 py-1 rounded-lg whitespace-nowrap shadow-lg z-30">
                  Putar Ulang Intro
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('P1')}
                aria-label="Kembali ke beranda publik P1"
                className="group relative w-[40px] h-[40px] sm:w-[42px] sm:h-[42px] rounded-full grid place-items-center text-[#faecdc]/60 hover:text-white transition-colors cursor-pointer"
              >
                <Home className="w-[18px] h-[18px]" aria-hidden="true" />
                <span className="pointer-events-none absolute left-[52px] top-1/2 -translate-y-1/2 -translate-x-1.5 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200 bg-[#2e1f17] text-[#fbf1e6] text-xs font-medium px-2.5 py-1 rounded-lg whitespace-nowrap shadow-lg z-30">
                  Beranda Publik (P1)
                </span>
              </button>

              <div
                title={`${userName} · ${roleLabel}`}
                className="mt-1 w-9 h-9 rounded-full bg-gradient-to-br from-[#e3bd8f] to-[#a0673f] text-[#2e1f17] font-bold text-xs grid place-items-center border-2 border-[#fbf1e6]/25 select-none"
              >
                {userName
                  .split(' ')
                  .map((w) => w[0])
                  .join('')
                  .slice(0, 2)}
              </div>
            </div>
          </nav>

          {/* Main View Canvas */}
          <main className="flex-1 min-w-0 py-0.5 pr-0.5 sm:pr-1 overflow-x-clip">
            <motion.div
              key={activeScreen}
              initial={{ opacity: 0, y: 10, filter: 'blur(6px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{ duration: 0.36, ease: [0.2, 0.8, 0.2, 1] }}
            >
              {children}
            </motion.div>
          </main>
        </div>
      </div>
    </div>
  );
};
