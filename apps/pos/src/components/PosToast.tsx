import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type PosToastTone = 'success' | 'warning' | 'error' | 'info';

export interface PosToastAction {
  label: string;
  onClick: () => void;
}

export interface PosToastItem {
  id: string;
  tone: PosToastTone;
  message: string;
  durationMs?: number;
  action?: PosToastAction;
}

export type PosNotifyInput = Omit<PosToastItem, 'id'>;

interface PosToastContainerProps {
  toasts: PosToastItem[];
  theme: 'night' | 'day';
  onDismiss: (id: string) => void;
}

const DEFAULT_DURATION_MS: Record<PosToastTone, number> = {
  success: 3600,
  info: 4000,
  warning: 5000,
  error: 5500,
};

function PosToastCard({
  toast,
  isNight,
  onDismiss,
}: {
  toast: PosToastItem;
  isNight: boolean;
  onDismiss: (id: string) => void;
}) {
  const durationMs = toast.durationMs ?? DEFAULT_DURATION_MS[toast.tone];
  const [progressPct, setProgressPct] = useState(100);
  const pausedRef = useRef(false);
  const remainingRef = useRef(durationMs);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    remainingRef.current = durationMs;
    setProgressPct(100);
    let lastTs = performance.now();
    let rafId = 0;
    let dismissed = false;

    const tick = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastTs));
      lastTs = now;
      if (!pausedRef.current) {
        remainingRef.current = Math.max(0, remainingRef.current - dt);
        setProgressPct((remainingRef.current / durationMs) * 100);
        if (remainingRef.current <= 0 && !dismissed) {
          dismissed = true;
          onDismissRef.current(toast.id);
          return;
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [toast.id, durationMs]);

  const palette = (() => {
    if (toast.tone === 'success') {
      return isNight
        ? {
            box: 'bg-[#10271D]/84 border-emerald-400/45 text-[#ECFDF5] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.1)]',
            icon: 'text-emerald-300',
            track: 'bg-emerald-950/50',
            bar: 'bg-emerald-400',
            btn: 'bg-emerald-400 text-[#0B1E15]',
          }
        : {
            box: 'bg-[#ECFDF5]/84 border-emerald-700/35 text-[#064E3B] shadow-[0_14px_34px_-12px_rgba(6,78,59,0.22),inset_0_1px_0_rgba(255,255,255,0.75)]',
            icon: 'text-emerald-700',
            track: 'bg-emerald-900/10',
            bar: 'bg-emerald-600',
            btn: 'bg-emerald-700 text-white',
          };
    }
    if (toast.tone === 'error') {
      return isNight
        ? {
            box: 'bg-[#2E1115]/84 border-red-400/45 text-[#FEF2F2] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.1)]',
            icon: 'text-red-300',
            track: 'bg-red-950/50',
            bar: 'bg-red-400',
            btn: 'bg-red-500 text-white',
          }
        : {
            box: 'bg-[#FEF2F2]/84 border-red-700/35 text-[#7F1D1D] shadow-[0_14px_34px_-12px_rgba(127,29,29,0.22),inset_0_1px_0_rgba(255,255,255,0.75)]',
            icon: 'text-red-700',
            track: 'bg-red-900/10',
            bar: 'bg-red-600',
            btn: 'bg-red-700 text-white',
          };
    }
    if (toast.tone === 'warning') {
      return isNight
        ? {
            box: 'bg-[#2B1D0E]/84 border-amber-400/45 text-[#FEF3C7] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.1)]',
            icon: 'text-amber-300',
            track: 'bg-amber-950/50',
            bar: 'bg-amber-400',
            btn: 'bg-amber-400 text-[#231407]',
          }
        : {
            box: 'bg-[#FFFBEB]/84 border-amber-700/40 text-[#78350F] shadow-[0_14px_34px_-12px_rgba(120,53,15,0.22),inset_0_1px_0_rgba(255,255,255,0.75)]',
            icon: 'text-amber-700',
            track: 'bg-amber-900/10',
            bar: 'bg-amber-600',
            btn: 'bg-amber-700 text-white',
          };
    }
    return isNight
      ? {
          box: 'bg-[#1D140E]/84 border-[#D9A66C]/45 text-[#F5EFE6] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.1)]',
          icon: 'text-[#D9A66C]',
          track: 'bg-white/10',
          bar: 'bg-[#D9A66C]',
          btn: 'bg-[#D9A66C] text-[#1A100A]',
        }
      : {
          box: 'bg-white/82 border-[#7A4B24]/30 text-[#1A100A] shadow-[0_14px_34px_-12px_rgba(26,16,10,0.2),inset_0_1px_0_rgba(255,255,255,0.8)]',
          icon: 'text-[#8D5B2B]',
          track: 'bg-[#1A100A]/10',
          bar: 'bg-[#8D5B2B]',
          btn: 'bg-[#1A100A] text-[#F5EFE6]',
        };
  })();

  const Icon =
    toast.tone === 'success'
      ? CheckCircle2
      : toast.tone === 'info'
        ? Info
        : AlertCircle;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 10, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 460, damping: 32 }}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') pausedRef.current = true;
      }}
      onPointerLeave={() => {
        pausedRef.current = false;
      }}
      role={toast.tone === 'error' ? 'alert' : 'status'}
      aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
      className={`pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-2xl border backdrop-blur-xl px-4 py-3 text-xs font-semibold ${palette.box}`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${palette.icon}`} />
        <div className="flex-1 min-w-0 leading-relaxed">
          <p>{toast.message}</p>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                toast.action?.onClick();
                onDismiss(toast.id);
              }}
              className={`mt-2 inline-flex rounded-full px-3 py-1 text-[11px] font-bold cursor-pointer hover:brightness-105 ${palette.btn}`}
            >
              {toast.action.label}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label="Tutup notifikasi"
          className="rounded-full p-1 opacity-70 hover:opacity-100 cursor-pointer shrink-0"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Hairline 2px smooth moving countdown indicator */}
      <div className={`absolute bottom-0 left-0 right-0 h-[2px] ${palette.track}`}>
        <div
          className={`h-full ${palette.bar}`}
          style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
        />
      </div>
    </motion.div>
  );
}

export function PosToastContainer({ toasts, theme, onDismiss }: PosToastContainerProps) {
  const isNight = theme === 'night';
  return (
    <div
      aria-label="Notifikasi kasir"
      className="pointer-events-none fixed bottom-5 right-4 sm:right-6 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5"
    >
      <AnimatePresence mode="popLayout">
        {toasts.map((toast) => (
          <PosToastCard
            key={toast.id}
            toast={toast}
            isNight={isNight}
            onDismiss={onDismiss}
          />
        ))}
      </AnimatePresence>
    </div>
  );
}
