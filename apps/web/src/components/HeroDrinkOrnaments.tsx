import React from 'react';
import { AnimatePresence, motion } from 'motion/react';

export type OrnamentTheme = 'coffee' | 'matcha' | 'citrus';

interface HeroDrinkOrnamentsProps {
  theme: OrnamentTheme;
  drinkKey: string;
}

const EASE_OUT = [0.16, 1, 0.3, 1] as const;
const EASE_EXIT = [0.22, 1, 0.36, 1] as const;

type OrnamentKind = 'bean' | 'leaf' | 'citrus';

interface OrnamentPlacement {
  pos: string;
  size: string;
  rotate: number;
  blurPx: number;
  opacity: number;
  kind: OrnamentKind;
}

const ORNAMENT_ASSETS: Record<OrnamentKind, { src: string; toneFilter: string }> = {
  bean: {
    src: '/images/v2/ornament-coffee-bean.webp',
    toneFilter: 'brightness(0.74) contrast(1.08) saturate(0.92)',
  },
  leaf: {
    src: '/images/v2/ornament-matcha-leaf.webp',
    toneFilter: 'brightness(0.58) contrast(1.1) saturate(0.78)',
  },
  citrus: {
    src: '/images/v2/ornament-citrus-slice.webp',
    toneFilter: 'brightness(0.68) contrast(1.1) saturate(0.84)',
  },
};

const PLACEMENTS: Record<OrnamentTheme, OrnamentPlacement[]> = {
  coffee: [
    { pos: 'top-[22%] -left-4 sm:left-0', size: 'w-12 sm:w-16', rotate: -14, blurPx: 2.0, opacity: 0.78, kind: 'bean' },
    { pos: 'top-14 left-[50%]', size: 'w-7 sm:w-8', rotate: 34, blurPx: 0.5, opacity: 0.72, kind: 'bean' },
    { pos: 'top-14 right-3 sm:right-6', size: 'w-11 sm:w-14', rotate: 42, blurPx: 2.0, opacity: 0.74, kind: 'bean' },
    { pos: 'top-[33%] left-[34%] hidden lg:block', size: 'w-7', rotate: -22, blurPx: 0, opacity: 0.84, kind: 'bean' },
    { pos: 'top-[32%] right-[30%] hidden lg:block', size: 'w-8', rotate: 76, blurPx: 0, opacity: 0.86, kind: 'bean' },
    { pos: 'bottom-4 left-[12%] sm:left-[14%]', size: 'w-11 sm:w-14', rotate: 16, blurPx: 2.4, opacity: 0.64, kind: 'bean' },
  ],
  matcha: [
    { pos: 'top-[22%] -left-4 sm:left-0', size: 'w-14 sm:w-20', rotate: -26, blurPx: 2.0, opacity: 0.78, kind: 'leaf' },
    { pos: 'top-14 left-[50%]', size: 'w-8 sm:w-10', rotate: 24, blurPx: 0.5, opacity: 0.74, kind: 'leaf' },
    { pos: 'top-14 right-3 sm:right-6', size: 'w-14 sm:w-18', rotate: 52, blurPx: 2.0, opacity: 0.75, kind: 'leaf' },
    { pos: 'top-[33%] left-[34%] hidden lg:block', size: 'w-9', rotate: -40, blurPx: 0, opacity: 0.84, kind: 'leaf' },
    { pos: 'top-[32%] right-[30%] hidden lg:block', size: 'w-10', rotate: 64, blurPx: 0, opacity: 0.86, kind: 'leaf' },
    { pos: 'bottom-4 left-[12%] sm:left-[14%]', size: 'w-14 sm:w-16', rotate: 18, blurPx: 2.4, opacity: 0.66, kind: 'leaf' },
  ],
  citrus: [
    { pos: 'top-[22%] -left-4 sm:left-0', size: 'w-14 sm:w-20', rotate: -14, blurPx: 2.0, opacity: 0.74, kind: 'citrus' },
    { pos: 'top-14 left-[50%]', size: 'w-7 sm:w-8', rotate: 38, blurPx: 0.5, opacity: 0.74, kind: 'bean' },
    { pos: 'top-14 right-3 sm:right-6', size: 'w-14 sm:w-18', rotate: 28, blurPx: 2.0, opacity: 0.76, kind: 'citrus' },
    { pos: 'top-[33%] left-[34%] hidden lg:block', size: 'w-7', rotate: -22, blurPx: 0, opacity: 0.84, kind: 'bean' },
    { pos: 'top-[32%] right-[30%] hidden lg:block', size: 'w-11', rotate: 15, blurPx: 0, opacity: 0.84, kind: 'citrus' },
    { pos: 'bottom-4 left-[12%] sm:left-[14%]', size: 'w-11 sm:w-14', rotate: 24, blurPx: 2.4, opacity: 0.64, kind: 'bean' },
  ],
};

export const HeroDrinkOrnaments: React.FC<HeroDrinkOrnamentsProps> = ({ theme, drinkKey }) => {
  const items = PLACEMENTS[theme];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 overflow-hidden z-[5]"
    >
      <AnimatePresence initial={false}>
        <motion.div
          key={drinkKey}
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 1 }}
          transition={{ duration: 0.55 }}
          className="absolute inset-0"
        >
          {items.map((item, idx) => {
            const asset = ORNAMENT_ASSETS[item.kind];
            const blurPart = item.blurPx > 0 ? `blur(${item.blurPx}px) ` : '';
            const extraSpin = drinkKey === 'drink-rosetta' ? 28 : 0;
            return (
              <motion.div
                key={`${drinkKey}-${idx}`}
                initial={{ opacity: 0, y: -28, scale: 0.86, rotate: item.rotate + extraSpin - 12 }}
                animate={{
                  opacity: item.opacity,
                  y: 0,
                  scale: 1,
                  rotate: item.rotate + extraSpin,
                  transition: {
                    duration: 0.76,
                    delay: 0.04 + idx * 0.03,
                    ease: EASE_OUT,
                  },
                }}
                exit={{
                  opacity: 0,
                  y: 34,
                  scale: 0.88,
                  rotate: item.rotate + extraSpin + 12,
                  transition: {
                    duration: 0.48,
                    delay: idx * 0.015,
                    ease: EASE_EXIT,
                  },
                }}
                className={`absolute ${item.pos} ${item.size} will-change-transform`}
              >
                <img
                  src={asset.src}
                  alt=""
                  width={120}
                  height={120}
                  loading="eager"
                  decoding="async"
                  style={{
                    filter: `${blurPart}${asset.toneFilter}`,
                  }}
                  className="w-full h-auto object-contain"
                />
              </motion.div>
            );
          })}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
