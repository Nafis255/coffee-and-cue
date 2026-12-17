import React, { useEffect, useRef } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useSpring,
  type HTMLMotionProps,
} from 'motion/react';
import { formatRp } from '../lib/engine';

// Tuned physics per Motion skill guidelines:
// - POS & Admin: snappy, zero-overshoot precision springs (180-280ms)
// - Editorial P1: warm, tactile spring with subtle poise (350-450ms)
export const SPRING_SNAPPY = {
  type: 'spring' as const,
  visualDuration: 0.24,
  bounce: 0.08,
};

export const SPRING_TACTILE = {
  type: 'spring' as const,
  visualDuration: 0.28,
  bounce: 0.14,
};

export const SPRING_EDITORIAL = {
  type: 'spring' as const,
  visualDuration: 0.45,
  bounce: 0.12,
};

export const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

/**
 * Hardware-friendly animated Rupiah counter using MotionValue + useSpring.
 * Updates DOM textContent directly inside subscription (never reads .get() in render).
 */
export const AnimatedRupiah: React.FC<{
  value: number;
  className?: string;
  prefix?: string;
}> = ({ value, className = '', prefix = '' }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const mv = useMotionValue(value);
  const spring = useSpring(mv, { stiffness: 320, damping: 32, mass: 0.6 });

  useEffect(() => {
    mv.set(value);
  }, [value, mv]);

  useEffect(() => {
    if (ref.current) {
      ref.current.textContent = `${prefix}${formatRp(Math.round(spring.get()))}`;
    }
    const unsub = spring.on('change', (latest) => {
      if (ref.current) {
        ref.current.textContent = `${prefix}${formatRp(Math.round(latest))}`;
      }
    });
    return () => unsub();
  }, [spring, prefix]);

  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      {prefix}
      {formatRp(value)}
    </span>
  );
};

/**
 * Animated percentage readout (e.g., Margin % in A4 Recipe Editor).
 */
export const AnimatedPercent: React.FC<{
  value: number;
  className?: string;
}> = ({ value, className = '' }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const mv = useMotionValue(value);
  const spring = useSpring(mv, { stiffness: 280, damping: 30, mass: 0.6 });

  useEffect(() => {
    mv.set(value);
  }, [value, mv]);

  useEffect(() => {
    if (ref.current) {
      ref.current.textContent = `${spring.get().toFixed(1).replace('.', ',')}%`;
    }
    const unsub = spring.on('change', (latest) => {
      if (ref.current) {
        ref.current.textContent = `${latest.toFixed(1).replace('.', ',')}%`;
      }
    });
    return () => unsub();
  }, [spring]);

  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      {value.toFixed(1).replace('.', ',')}%
    </span>
  );
};

/**
 * Editorial viewport reveal from an already-visible default (GPU transform only).
 */
export const Reveal: React.FC<
  HTMLMotionProps<'div'> & { delay?: number; y?: number }
> = ({ children, delay = 0, y = 10, className = '', ...rest }) => (
  <motion.div
    initial={{ opacity: 1, y }}
    whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, amount: 'some' }}
    transition={{ duration: 0.32, delay, ease: EASE_OUT_EXPO }}
    className={className}
    {...rest}
  >
    {children}
  </motion.div>
);

/**
 * Accessible animated modal overlay using AnimatePresence.
 * Implements role="dialog", aria-modal="true", Escape close, focus trap, and focus restoration.
 */
export const MotionModal: React.FC<{
  open: boolean;
  onClose: () => void;
  labelledBy?: string;
  ariaLabel?: string;
  children: React.ReactNode;
}> = ({ open, onClose, labelledBy, ariaLabel, children }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const focusFirst = () => {
      const root = dialogRef.current;
      if (!root) return;
      const focusable = root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        root.focus();
      }
    };
    const raf = requestAnimationFrame(focusFirst);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-overlay-backdrop backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            ref={dialogRef}
            key="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby={labelledBy}
            aria-label={!labelledBy ? ariaLabel : undefined}
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={SPRING_SNAPPY}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md outline-none"
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
