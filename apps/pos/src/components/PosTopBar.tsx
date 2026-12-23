import { motion } from 'motion/react';
import {
  Clock,
  CloudUpload,
  LayoutGrid,
  LogOut,
  Moon,
  ReceiptText,
  RefreshCw,
  Sun,
  Timer,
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
  onLogout: () => void;
}

const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 460, damping: 32 };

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
  onLogout,
}: PosTopBarProps) {
  const isDark = theme === 'night';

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
    { id: 'K8', label: 'Tutup Shift', icon: Wallet },
    {
      id: 'K9',
      label: 'Sinkronisasi',
      icon: RefreshCw,
      badge: pendingSyncCount + rejectedSyncCount,
      alert: rejectedSyncCount > 0,
    },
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
              src={posAsset('/images/v2/logo-mark-white.png')}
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
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onToggleOffline}
            aria-pressed={isOffline}
            title="Toggle simulasi offline"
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

          {pendingSyncCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('K9')}
              className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold hidden xl:flex items-center gap-1.5 border tabular-nums transition-colors cursor-pointer ${
                isOffline
                  ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                  : 'bg-caramel-400 text-ink-on-accent border-caramel-400 hover:bg-caramel-300'
              }`}
            >
              <CloudUpload className="w-4 h-4" aria-hidden="true" />
              <span>Antrean ({pendingSyncCount})</span>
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

          <button
            type="button"
            onClick={onLogout}
            title="Ganti Kasir (K1)"
            className="min-h-[44px] px-3.5 rounded-full bg-[#1E140F] border border-[#D9A66C]/22 text-[#F5ECE2] hover:bg-[#2C1E16] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 text-[#D9A66C]" />
            <span className="hidden sm:inline">Ganti Kasir</span>
          </button>
        </div>
      </div>
    </header>
  );
}
