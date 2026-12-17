import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  ChefHat,
  LayoutGrid,
  Timer,
  Receipt,
  Home,
  CalendarClock,
  ShieldCheck,
  Menu,
  X,
} from 'lucide-react';
import type { ScreenId } from '../App';
import { SPRING_SNAPPY } from './MotionPrimitives';

interface AdminShellProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId, opts?: { posDark?: boolean }) => void;
  roleLabel: string;
  userName: string;
  children: React.ReactNode;
}

export const AdminShell: React.FC<AdminShellProps> = ({
  activeScreen,
  onNavigate,
  roleLabel,
  userName,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const adminLinks: { id: ScreenId; label: string; icon: React.ReactNode }[] = [
    { id: 'A2', label: 'Dashboard Pemilik', icon: <BarChart3 className="w-4 h-4 shrink-0" aria-hidden="true" /> },
    { id: 'A4', label: 'Editor Resep & HPP', icon: <ChefHat className="w-4 h-4 shrink-0" aria-hidden="true" /> },
  ];

  const otherLinks: { id: ScreenId; label: string; icon: React.ReactNode; dark?: boolean }[] = [
    { id: 'K3', label: 'Kasir POS', icon: <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden="true" />, dark: true },
    { id: 'K4', label: 'Denah Meja', icon: <Timer className="w-4 h-4 shrink-0" aria-hidden="true" />, dark: true },
    { id: 'P2', label: 'Struk Digital', icon: <Receipt className="w-4 h-4 shrink-0" aria-hidden="true" /> },
    { id: 'P1', label: 'Beranda', icon: <Home className="w-4 h-4 shrink-0" aria-hidden="true" /> },
  ];

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  const handleNavClick = (screen: ScreenId, opts?: { posDark?: boolean }) => {
    onNavigate(screen, opts);
    setMobileMenuOpen(false);
  };

  const initials = userName
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2);

  const renderNavItems = (layoutPrefix: string) => (
    <>
      <div className="text-xs font-bold uppercase tracking-wider text-ink-primary/50 px-3 mb-1.5">
        Menu Pengelola
      </div>

      {adminLinks.map((item) => {
        const active = activeScreen === item.id;
        return (
          <button
            key={item.id}
            type="button"
            aria-current={active ? 'page' : undefined}
            onClick={() => handleNavClick(item.id)}
            className={`relative min-h-[44px] w-full px-3.5 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2.5 whitespace-nowrap transition-colors cursor-pointer ${
              active ? 'text-ink-on-accent' : 'text-ink-primary/80 hover:text-parchment-50 hover:bg-parchment-50/5'
            }`}
          >
            {active && (
              <motion.span
                layoutId={`${layoutPrefix}-nav-pill`}
                transition={SPRING_SNAPPY}
                className="absolute inset-0 rounded-xl bg-caramel-400"
              />
            )}
            <span className="relative z-10 flex items-center gap-2.5">
              {item.icon}
              <span>{item.label}</span>
            </span>
          </button>
        );
      })}

      <div className="text-xs font-bold uppercase tracking-wider text-ink-primary/50 px-3 mt-5 mb-1.5">
        Layar Operasional
      </div>

      {otherLinks.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => handleNavClick(item.id, item.dark ? { posDark: true } : undefined)}
          className="min-h-[44px] w-full px-3.5 py-2.5 rounded-xl text-sm font-semibold text-ink-primary/70 hover:text-parchment-50 hover:bg-parchment-50/5 flex items-center gap-2.5 whitespace-nowrap transition-colors cursor-pointer"
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </>
  );

  const renderOperationalFooter = () => (
    <div className="p-4 border-t border-border-subtle space-y-3">
      <div className="p-3.5 rounded-2xl glass-dark-subtle space-y-1">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-caramel-400">
          <CalendarClock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Hari Operasional</span>
        </div>
        <div className="text-xs font-semibold text-parchment-50">29 Nov 2026 (06.00 WITA)</div>
        <div className="text-xs text-ink-primary/60">Coffee &amp; Cue Makassar</div>
      </div>

      <div className="flex items-center gap-2.5 px-1">
        <div className="w-10 h-10 rounded-xl bg-caramel-400/20 border border-caramel-400/35 text-caramel-300 font-display font-bold text-sm flex items-center justify-center shrink-0">
          {initials}
        </div>
        <div className="min-w-0">
          <div className="text-xs font-bold truncate text-parchment-50">{userName}</div>
          <div className="text-xs text-caramel-400 flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{roleLabel}</span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-smoked-stage text-ink-primary flex flex-col lg:flex-row">
      {/* Mobile & Tablet Top Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-roast-900 border-b border-border-subtle px-4 py-2.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => handleNavClick('P1')}
          className="min-h-[44px] flex items-center gap-3 text-left group cursor-pointer"
        >
          <div className="w-10 h-10 rounded-xl bg-ink-primary p-1 flex items-center justify-center shrink-0">
            <img src="/logo.png" alt="Coffee & Cue" className="w-full h-full object-contain" />
          </div>
          <div>
            <div className="font-display font-bold text-base leading-none tracking-wide text-parchment-50 group-hover:text-caramel-400 transition-colors">
              Coffee &amp; Cue
            </div>
            <div className="text-xs text-caramel-400/90 mt-1">
              Panel Pengelola
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2.5">
          <span className="text-xs font-bold px-3 py-1.5 rounded-full bg-caramel-400 text-ink-on-accent">
            {roleLabel}
          </span>
          <button
            type="button"
            aria-label={mobileMenuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
            aria-expanded={mobileMenuOpen}
            aria-controls="admin-mobile-drawer"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl surface-card text-parchment-50 hover:border-caramel-400/50 flex items-center justify-center transition-colors cursor-pointer"
          >
            {mobileMenuOpen ? (
              <X className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Menu className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {/* Mobile & Tablet Slide-Over Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="lg:hidden fixed inset-0 z-40 flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-overlay-backdrop"
              aria-hidden="true"
            />
            <motion.aside
              id="admin-mobile-drawer"
              aria-label="Menu navigasi pengelola"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={SPRING_SNAPPY}
              className="relative z-10 w-72 max-w-[85vw] min-h-screen bg-roast-900 border-r border-border-subtle flex flex-col justify-between overflow-y-auto"
            >
              <div className="p-4 space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-bold text-base text-parchment-50">
                    Coffee &amp; Cue
                  </span>
                  <button
                    type="button"
                    aria-label="Tutup menu navigasi"
                    onClick={() => setMobileMenuOpen(false)}
                    className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl surface-card text-parchment-50 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>

                <nav aria-label="Navigasi admin" className="flex flex-col gap-1.5">
                  {renderNavItems('admin-mobile')}
                </nav>
              </div>

              {renderOperationalFooter()}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:min-h-screen bg-roast-900 border-r border-border-subtle shrink-0 flex-col justify-between">
        <div className="p-5 space-y-6">
          <button
            type="button"
            onClick={() => handleNavClick('P1')}
            className="min-h-[44px] w-full flex items-center gap-3 text-left group cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-ink-primary p-1 flex items-center justify-center shrink-0">
              <img src="/logo.png" alt="Coffee & Cue" className="w-full h-full object-contain" />
            </div>
            <div>
              <div className="font-display font-bold text-base leading-none tracking-wide text-parchment-50 group-hover:text-caramel-400 transition-colors">
                Coffee &amp; Cue
              </div>
              <div className="text-xs text-caramel-400/90 mt-1">
                Panel Pengelola
              </div>
            </div>
          </button>

          <nav aria-label="Navigasi admin" className="flex flex-col gap-1.5">
            {renderNavItems('admin-desktop')}
          </nav>
        </div>

        {renderOperationalFooter()}
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 overflow-y-auto">{children}</main>
    </div>
  );
};
