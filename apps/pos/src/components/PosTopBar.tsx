import {
  Cloud,
  CloudOff,
  LogOut,
  Moon,
  ReceiptText,
  RefreshCw,
  ShoppingBag,
  Sun,
  Wallet,
} from 'lucide-react';
import type { LocalShift, LocalUser } from '../lib/db.js';

export type PosScreen = 'K3' | 'K6' | 'K7' | 'K8' | 'K9';

interface PosTopBarProps {
  activeScreen: PosScreen;
  onNavigate: (screen: PosScreen) => void;
  user: LocalUser;
  shift: LocalShift;
  openOrdersCount: number;
  pendingSyncCount: number;
  rejectedSyncCount: number;
  isOffline: boolean;
  onToggleOffline: () => void;
  theme: 'night' | 'day';
  onToggleTheme: () => void;
  onLogout: () => void;
}

export function PosTopBar({
  activeScreen,
  onNavigate,
  user,
  shift,
  openOrdersCount,
  pendingSyncCount,
  rejectedSyncCount,
  isOffline,
  onToggleOffline,
  theme,
  onToggleTheme,
  onLogout,
}: PosTopBarProps) {
  const isNight = theme === 'night';
  const navItems: Array<{ id: PosScreen; label: string; badge?: number; alert?: boolean; icon: typeof ShoppingBag }> = [
    { id: 'K3', label: 'Kasir', icon: ShoppingBag },
    { id: 'K7', label: 'Terbuka', badge: openOrdersCount, icon: ReceiptText },
    { id: 'K8', label: 'Tutup Shift', icon: Wallet },
    {
      id: 'K9',
      label: 'Sinkronisasi',
      badge: pendingSyncCount + rejectedSyncCount,
      alert: rejectedSyncCount > 0,
      icon: RefreshCw,
    },
  ];

  return (
    <header
      className={`sticky top-0 z-30 border-b px-4 py-3 backdrop-blur-xl transition-colors ${
        isNight
          ? 'border-[#D9A66C]/15 bg-[#120C09]/85 text-[#F5EFE6]'
          : 'border-[#1A100A]/10 bg-[#EFE5D8]/85 text-[#1A100A]'
      }`}
    >
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <img
            src={isNight ? '/images/logo-mark-white.png' : '/images/logo-mark-black.png'}
            alt="Coffee & Cue"
            className="h-9 w-auto object-contain"
          />
          <div>
            <div className="font-display text-xl font-semibold leading-none tracking-tight">
              Coffee &amp; Cue
            </div>
            <div className={`mt-0.5 text-xs ${isNight ? 'text-[#C8B8A6]' : 'text-[#5C4A3B]'}`}>
              {user.name} · Shift {new Date(shift.openedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
            </div>
          </div>
        </div>

        <nav className="flex items-center gap-1.5" aria-label="Navigasi Kasir">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeScreen === item.id || (item.id === 'K3' && activeScreen === 'K6');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-[#D9A66C] text-[#1A100A] shadow-sm'
                    : isNight
                      ? 'bg-white/5 text-[#E5D7C6] hover:bg-white/10'
                      : 'bg-[#1A100A]/5 text-[#3B2A1E] hover:bg-[#1A100A]/10'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      item.alert
                        ? 'bg-red-500 text-white'
                        : active
                          ? 'bg-[#1A100A]/15 text-[#1A100A]'
                          : 'bg-[#D9A66C]/25 text-[#D9A66C]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleOffline}
            title="Toggle simulasi offline untuk menguji antrean lokal"
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              isOffline
                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
            }`}
          >
            {isOffline ? <CloudOff className="h-3.5 w-3.5" /> : <Cloud className="h-3.5 w-3.5" />}
            <span>{isOffline ? 'Offline' : 'Online'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Ubah tema siang/malam"
            className={`rounded-full p-2 transition cursor-pointer ${
              isNight ? 'bg-white/5 hover:bg-white/10 text-[#D9A66C]' : 'bg-[#1A100A]/5 hover:bg-[#1A100A]/10 text-[#1A100A]'
            }`}
          >
            {isNight ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onLogout}
            title="Ganti Kasir (K1)"
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              isNight ? 'bg-white/5 hover:bg-white/10 text-[#E5D7C6]' : 'bg-[#1A100A]/5 hover:bg-[#1A100A]/10 text-[#1A100A]'
            }`}
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Ganti Kasir</span>
          </button>
        </div>
      </div>
    </header>
  );
}
