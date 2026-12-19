import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Wifi,
  WifiOff,
  RefreshCw,
  Moon,
  Sun,
  LayoutGrid,
  Timer,
  CreditCard,
  Clock,
  CheckCircle2,
  CloudUpload,
  HelpCircle,
  X,
} from 'lucide-react';
import type { ScreenId } from '../App';
import { SPRING_SNAPPY } from './MotionPrimitives';

interface PosTopBarProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  isDark: boolean;
  onToggleDark: () => void;
  isOffline: boolean;
  onToggleOffline: () => void;
  pendingSyncCount: number;
  isSyncing: boolean;
  onSyncNow: () => void;
  activeCartCount: number;
  runningTablesCount: number;
}

export const PosTopBar: React.FC<PosTopBarProps> = ({
  activeScreen,
  onNavigate,
  isDark,
  onToggleDark,
  isOffline,
  onToggleOffline,
  pendingSyncCount,
  isSyncing,
  onSyncNow,
  activeCartCount,
  runningTablesCount,
}) => {
  const [helpOpen, setHelpOpen] = useState(false);
  const helpBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!helpOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHelpOpen(false);
        helpBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [helpOpen]);

  const navTabs: {
    id: ScreenId;
    label: string;
    icon: React.ReactNode;
    badge?: string | number;
    badgeTone?: 'cart' | 'table';
  }[] = [
    {
      id: 'K3',
      label: 'Menu',
      icon: <LayoutGrid className="w-4 h-4" aria-hidden="true" />,
      badge: activeCartCount > 0 ? activeCartCount : undefined,
      badgeTone: 'cart',
    },
    {
      id: 'K4',
      label: 'Meja Biliar',
      icon: <Timer className="w-4 h-4" aria-hidden="true" />,
      badge: `${runningTablesCount}/8`,
      badgeTone: 'table',
    },
    {
      id: 'K6',
      label: 'Bayar',
      icon: <CreditCard className="w-4 h-4" aria-hidden="true" />,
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
        {/* Left: Brand & Always-Visible Shift Identity on 10" Tablets+ */}
        <div className="flex items-center gap-3 shrink-0">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => onNavigate('P1')}
            aria-label="Kembali ke halaman utama Coffee & Cue"
            className="min-h-[44px] flex items-center gap-3 pr-1 shrink-0 cursor-pointer group"
            title="Kembali ke halaman utama"
          >
            <img
              src="/images/v2/logo-mark-white.png"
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
                <span>Kasir · Shift Sore · Sari Dewi</span>
                <span className="hidden xl:inline text-[#C4B2A2]/75">· Tab #01</span>
              </div>
            </div>
          </motion.button>
        </div>

        {/* Center: Primary POS Navigation Tabs (>= 44px touch height) */}
        <nav
          aria-label="Navigasi kasir"
          className="flex items-center gap-1 bg-[#1E140F]/85 p-1 rounded-full border border-[#D9A66C]/18 shrink-0"
        >
          {navTabs.map((tab) => {
            const active = activeScreen === tab.id;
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
                  {tab.icon}
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold tabular-nums ${
                        active
                          ? 'bg-ink-on-accent text-caramel-300'
                          : tab.badgeTone === 'cart'
                            ? 'bg-caramel-400 text-ink-on-accent'
                            : 'bg-felt-600 text-ink-primary'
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

        {/* Right: Connection Status, Sync Queue, Theme Toggle & Quick Help (>= 44px) */}
        <div className="flex items-center gap-2 shrink-0 relative">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onToggleOffline}
            aria-pressed={isOffline}
            aria-label={isOffline ? 'Mode offline aktif, ketuk untuk kembali online' : 'Status online, ketuk untuk uji mode offline'}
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

          {pendingSyncCount > 0 ? (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={isOffline || isSyncing}
              className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 border tabular-nums transition-colors ${
                isOffline
                  ? 'bg-amber-500/15 border-amber-400/35 text-amber-200 cursor-not-allowed'
                  : 'bg-caramel-400 text-ink-on-accent border-caramel-400 hover:bg-caramel-300 cursor-pointer'
              }`}
            >
              {isSyncing ? (
                <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <CloudUpload className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{isSyncing ? 'Sinkron...' : `Antrean (${pendingSyncCount})`}</span>
            </button>
          ) : (
            <div className="hidden lg:flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-full text-xs font-semibold text-felt-400 bg-felt-600/20 border border-felt-400/25">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Tersinkron</span>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleDark}
            aria-label={isDark ? 'Ganti ke tampilan Mode Siang' : 'Ganti ke tampilan Mode Malam'}
            className="min-h-[44px] min-w-[44px] px-3.5 rounded-full border border-[#D9A66C]/22 bg-[#1E140F]/80 hover:border-[#D9A66C]/50 text-[#F5ECE2] flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer"
            title={isDark ? 'Ganti ke Mode Siang' : 'Ganti ke Mode Malam'}
          >
            {isDark ? (
              <>
                <Sun className="w-4 h-4 text-[#D9A66C] shrink-0" aria-hidden="true" />
                <span className="hidden xl:inline">Mode Siang</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4 text-[#E8C79F] shrink-0" aria-hidden="true" />
                <span className="hidden xl:inline">Mode Malam</span>
              </>
            )}
          </button>

          <button
            ref={helpBtnRef}
            type="button"
            onClick={() => setHelpOpen((o) => !o)}
            aria-expanded={helpOpen}
            aria-controls="pos-quick-help"
            aria-label="Bantuan singkat aturan kasir"
            className="min-h-[44px] min-w-[44px] rounded-full border border-[#D9A66C]/22 bg-[#1E140F]/80 hover:border-[#D9A66C]/50 text-[#F5ECE2] flex items-center justify-center transition-colors cursor-pointer"
          >
            <HelpCircle className="w-4 h-4 text-[#D9A66C]" aria-hidden="true" />
          </button>

          <AnimatePresence>
            {helpOpen && (
              <>
                <div
                  aria-hidden="true"
                  onClick={() => {
                    setHelpOpen(false);
                    helpBtnRef.current?.focus();
                  }}
                  className="fixed inset-0 z-30"
                />
                <motion.div
                  id="pos-quick-help"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Panduan singkat kasir"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                  className={`absolute right-0 top-14 z-40 w-80 rounded-2xl p-4 shadow-2xl space-y-2.5 text-xs ${
                    isDark
                      ? 'surface-card text-ink-primary'
                      : 'bg-parchment-50 border border-roast-600/20 text-ink-parchment'
                  }`}
                >
                  <div
                    className={`flex items-center justify-between border-b pb-2 ${
                      isDark ? 'border-border-subtle' : 'border-roast-600/15'
                    }`}
                  >
                    <span
                      className={`font-bold text-sm ${
                        isDark ? 'text-caramel-300' : 'text-caramel-600'
                      }`}
                    >
                      Panduan Singkat Kasir
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setHelpOpen(false);
                        helpBtnRef.current?.focus();
                      }}
                      aria-label="Tutup panduan singkat"
                      className={`w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer ${
                        isDark ? 'hover:bg-white/10' : 'hover:bg-black/10'
                      }`}
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  <ul
                    className={`space-y-1.5 leading-relaxed ${
                      isDark ? 'text-ink-primary/85' : 'text-roast-700'
                    }`}
                  >
                    <li>• <strong>Draf vs. Tersimpan:</strong> Item di draf bebas diubah. Setelah disimpan, pengurangan item wajib alasan pembatalan.</li>
                    <li>• <strong>Diskon &gt;10%:</strong> Memerlukan PIN Manajer (demo: <span className="font-mono font-bold">2233</span>).</li>
                    <li>• <strong>Mode Offline:</strong> Semua pesanan tersimpan aman di perangkat ini dan tersinkron otomatis saat koneksi kembali.</li>
                    <li>• <strong>Pintasan PC:</strong> Tekan <kbd className="px-1.5 py-0.5 rounded bg-black/10 border border-current/20 font-mono">/</kbd> untuk cari menu, <kbd className="px-1.5 py-0.5 rounded bg-black/10 border border-current/20 font-mono">Ctrl+Enter</kbd> untuk bayar.</li>
                  </ul>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Offline Status Alert Banner with >= 44px Reconnect Pill */}
      <AnimatePresence>
        {isOffline && (
          <motion.div
            role="alert"
            aria-live="assertive"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="bg-amber-500/20 border-t border-amber-400/35 text-amber-100"
          >
            <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-medium">
                <WifiOff className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
                <span>
                  Mode Offline aktif: transaksi tersimpan aman di perangkat ini dan akan tersinkron
                  otomatis saat koneksi kembali.
                </span>
              </div>
              <button
                type="button"
                onClick={onToggleOffline}
                className="min-h-[44px] px-4 rounded-full bg-amber-400 text-[#1A100A] font-semibold hover:bg-amber-300 transition-colors cursor-pointer shrink-0"
              >
                Sambungkan Kembali
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
};
