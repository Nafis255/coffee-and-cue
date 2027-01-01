import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  ChevronDown,
  Clock,
  CloudUpload,
  LayoutGrid,
  Lock,
  Moon,
  ReceiptText,
  RefreshCw,
  Sun,
  Timer,
  UserRound,
  Wallet,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { posAsset } from '../lib/assets.js';
import type { LocalShift, LocalUser } from '../lib/db.js';

export type PosScreen = 'K3' | 'K4' | 'K6' | 'K7' | 'K8' | 'K9';

interface PosTopBarProps {
  activeScreen: PosScreen;
  onNavigate: (screen: PosScreen) => void;
  user: LocalUser;
  shift: LocalShift;
  shiftOwnerName?: string;
  openOrdersCount: number;
  runningTablesCount: number;
  pendingSyncCount: number;
  rejectedSyncCount: number;
  isOffline: boolean;
  onToggleOffline: () => void;
  theme: 'night' | 'day';
  onToggleTheme: () => void;
  onOpenCashMovement: () => void;
  onLogout: () => void;
}

const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 460, damping: 32 };
const IS_DEMO_MODE =
  import.meta.env.VITE_DEMO_MODE === 'true' ||
  (import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== 'false');

export function PosTopBar({
  activeScreen,
  onNavigate,
  user,
  shift,
  shiftOwnerName,
  openOrdersCount,
  runningTablesCount,
  pendingSyncCount,
  rejectedSyncCount,
  isOffline,
  onToggleOffline,
  theme,
  onToggleTheme,
  onOpenCashMovement,
  onLogout,
}: PosTopBarProps) {
  const isDark = theme === 'night';
  const [exitMenuOpen, setExitMenuOpen] = useState(false);
  const exitMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exitMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (exitMenuRef.current && !exitMenuRef.current.contains(e.target as Node)) {
        setExitMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExitMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [exitMenuOpen]);

  const navTabs: Array<{
    id: PosScreen;
    label: string;
    icon: typeof LayoutGrid;
    badge?: number | string;
    alert?: boolean;
  }> = [
    { id: 'K3', label: 'Menu', icon: LayoutGrid },
    { id: 'K4', label: 'Meja Biliar', icon: Timer, badge: runningTablesCount > 0 ? runningTablesCount : undefined },
    { id: 'K7', label: 'Terbuka', icon: ReceiptText, badge: openOrdersCount },
  ];

  return (
    <header
      className={`sticky top-0 z-30 border-b backdrop-blur-md transition-colors duration-200 ${
        isDark
          ? 'bg-[#120C09]/88 border-[#D9A66C]/16 text-[#F5ECE2] shadow-[0_14px_34px_-18px_rgba(0,0,0,0.75)]'
          : 'bg-[#18100C]/95 border-[#D9A66C]/22 text-[#F5ECE2] shadow-[0_14px_34px_-18px_rgba(0,0,0,0.65)]'
      }`}
    >
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 min-h-16 py-2 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2">
        {/* Left: Brand & Always-Visible Shift Identity */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('K3')}
            className="min-h-[44px] flex items-center gap-3 pr-1 shrink-0 cursor-pointer group"
          >
            <img
              src={posAsset('/images/v2/logo-mark-white.webp')}
              alt="Logo Coffee & Cue"
              width={48}
              height={40}
              className="h-9 sm:h-10 w-auto object-contain"
            />
            <div className="hidden md:block text-left leading-tight">
              <div className="font-display text-2xl font-semibold tracking-tight text-[#F5ECE2] leading-none">
                Coffee &amp; Cue
              </div>
              <div className="flex items-center gap-1.5 text-[11px] tracking-[0.08em] uppercase text-[#C4B2A2] font-medium mt-0.5">
                <Clock className="w-3 h-3 text-[#D9A66C] shrink-0" aria-hidden="true" />
                <span>
                  Kasir · {user.name}
                  {shift.userId !== user.id
                    ? ` (Shift: ${shiftOwnerName ?? shift.userName})`
                    : ''}{' '}
                  ·{' '}
                  {new Date(shift.openedAt).toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            </div>
          </button>
        </div>

        {/* Center: Primary POS Navigation Tabs (>= 44px touch height) */}
        <nav
          aria-label="Navigasi kasir"
          className="flex items-center gap-1 bg-[#1E140F]/85 p-1 rounded-full border border-[#D9A66C]/18 shrink-0"
        >
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const active =
              activeScreen === tab.id || (tab.id === 'K3' && activeScreen === 'K6');
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onNavigate(tab.id)}
                className={`relative min-h-[44px] px-3.5 sm:px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active ? 'text-[#1A100A]' : 'text-[#C4B2A2] hover:text-[#F5ECE2]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="pos-tab-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-full bg-[#D9A66C]"
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && (typeof tab.badge === 'string' || tab.badge > 0) && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold tabular-nums ${
                        tab.alert
                          ? 'bg-rose-500 text-white'
                          : active
                            ? 'bg-ink-on-accent text-caramel-300'
                            : 'bg-caramel-400 text-ink-on-accent'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Right: Connection Status, Theme Toggle & Switch Cashier */}
        <div className="flex items-center gap-2 shrink-0">
          {IS_DEMO_MODE ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onToggleOffline}
              aria-pressed={isOffline}
              title="Toggle simulasi offline (Mode Demo)"
              className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                isOffline
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-felt-600/35 border-felt-400/40 text-felt-400 hover:bg-felt-600/50'
              }`}
            >
              {isOffline ? (
                <>
                  <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Offline</span>
                </>
              ) : (
                <>
                  <Wifi className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Online</span>
                </>
              )}
            </motion.button>
          ) : (
            <div
              role="status"
              aria-label={isOffline ? 'Status jaringan Offline' : 'Status jaringan Online'}
              className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 border ${
                isOffline
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-felt-600/35 border-felt-400/40 text-felt-400'
              }`}
            >
              {isOffline ? (
                <>
                  <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Offline</span>
                </>
              ) : (
                <>
                  <Wifi className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Online</span>
                </>
              )}
            </div>
          )}

          {(pendingSyncCount > 0 || rejectedSyncCount > 0) && (
            <button
              type="button"
              onClick={() => onNavigate('K9')}
              className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 border tabular-nums transition-colors cursor-pointer ${
                rejectedSyncCount > 0
                  ? 'bg-red-500/20 border-red-400/50 text-red-200 hover:bg-red-500/30'
                  : isOffline
                    ? 'bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/25'
                    : 'bg-caramel-400 text-ink-on-accent border-caramel-400 hover:bg-caramel-300'
              }`}
            >
              <CloudUpload className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {rejectedSyncCount > 0
                  ? `Perlu Cek (${rejectedSyncCount})`
                  : `Antrean (${pendingSyncCount})`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Ubah ke Mode Siang' : 'Ubah ke Mode Malam'}
            className="min-h-[44px] min-w-[44px] rounded-full bg-[#1E140F] border border-[#D9A66C]/22 text-[#D9A66C] hover:bg-[#2C1E16] flex items-center justify-center transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <div ref={exitMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setExitMenuOpen((v) => !v)}
              aria-expanded={exitMenuOpen}
              aria-haspopup="menu"
              title="Menu shift, kasir & sinkronisasi"
              className={`min-h-[44px] px-3.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeScreen === 'K8' || activeScreen === 'K9'
                  ? 'bg-[#D9A66C] border-[#D9A66C] text-[#1A100A]'
                  : exitMenuOpen
                    ? 'bg-[#2C1E16] border-[#D9A66C] text-[#F5ECE2]'
                    : 'bg-[#1E140F] border-[#D9A66C]/22 text-[#F5ECE2] hover:bg-[#2C1E16]'
              }`}
            >
              <UserRound
                className={`w-4 h-4 ${
                  activeScreen === 'K8' || activeScreen === 'K9' ? 'text-[#1A100A]' : 'text-[#D9A66C]'
                }`}
              />
              <span className="hidden sm:inline">{user.name.split(' ')[0]}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  activeScreen === 'K8' || activeScreen === 'K9' ? 'text-[#1A100A]' : 'text-[#C4B2A2]'
                } ${exitMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            <AnimatePresence>
              {exitMenuOpen && (
                <motion.div
                  role="menu"
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.97 }}
                  transition={{ duration: 0.14 }}
                  className="absolute right-0 mt-2 w-72 rounded-2xl border border-[#D9A66C]/25 bg-[#18100C]/98 p-2 text-[#F5ECE2] shadow-2xl backdrop-blur-xl z-50"
                >
                  <div className="px-3 py-2 border-b border-white/10">
                    <div className="text-[11px] uppercase tracking-wider text-[#C4B2A2]">
                      Kasir Aktif: <strong className="text-[#F5ECE2]">{user.name}</strong>
                    </div>
                    <div className="text-[11px] text-[#D9A66C] mt-0.5">
                      Pemegang Laci Kas: {shiftOwnerName ?? shift.userName}
                    </div>
                  </div>

                  <div className="pt-1.5 space-y-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExitMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full rounded-xl px-3 py-2.5 text-left hover:bg-white/8 transition flex items-start gap-2.5 cursor-pointer"
                    >
                      <Lock className="w-4 h-4 text-[#D9A66C] shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-semibold text-[#F5ECE2]">
                          Kunci Layar / Ganti Kasir
                        </div>
                        <div className="text-[11px] text-[#C4B2A2] leading-snug mt-0.5">
                          Laci kas &amp; shift tetap berjalan. Cocok saat meninggalkan meja kasir atau bergantian.
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExitMenuOpen(false);
                        onOpenCashMovement();
                      }}
                      className="w-full rounded-xl px-3 py-2.5 text-left hover:bg-white/8 transition flex items-start gap-2.5 cursor-pointer"
                    >
                      <ArrowLeftRight className="w-4 h-4 text-[#D9A66C] shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-semibold text-[#F5ECE2]">
                          Catat Kas Masuk / Keluar
                          {(shift.cashMovements?.length ?? 0) > 0
                            ? ` (${shift.cashMovements!.length})`
                            : ''}
                        </div>
                        <div className="text-[11px] text-[#C4B2A2] leading-snug mt-0.5">
                          Beli es batu/kurir COD atau tambah uang kembalian di tengah shift.
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExitMenuOpen(false);
                        onNavigate('K9');
                      }}
                      className="w-full rounded-xl px-3 py-2.5 text-left hover:bg-white/8 transition flex items-start gap-2.5 cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4 text-[#D9A66C] shrink-0 mt-0.5" />
                      <div className="flex-1">
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#F5ECE2]">
                          <span>Sinkronisasi Data</span>
                          {pendingSyncCount + rejectedSyncCount > 0 && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                                rejectedSyncCount > 0
                                  ? 'bg-red-500 text-white'
                                  : 'bg-[#D9A66C]/25 text-[#D9A66C]'
                              }`}
                            >
                              {pendingSyncCount + rejectedSyncCount}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#C4B2A2] leading-snug mt-0.5">
                          Cek antrean transaksi offline atau pengaturan perangkat kasir.
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExitMenuOpen(false);
                        onNavigate('K8');
                      }}
                      className="w-full rounded-xl px-3 py-2.5 text-left hover:bg-[#D9A66C]/15 transition flex items-start gap-2.5 cursor-pointer"
                    >
                      <Wallet className="w-4 h-4 text-[#D9A66C] shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-semibold text-[#D9A66C]">
                          Tutup Shift &amp; Hitung Kas
                        </div>
                        <div className="text-[11px] text-[#C4B2A2] leading-snug mt-0.5">
                          Akhiri shift sekarang, hitung uang fisik, dan serah terima laci kas.
                        </div>
                      </div>
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </header>
  );
}
