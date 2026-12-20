import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface BilliardTableTopDownProps {
  felt?: string;
  wood?: string;
  isRunning?: boolean;
  isWarning?: boolean;
  showCue?: boolean;
  seed?: number;
  overlay?: React.ReactNode;
  className?: string;
  ariaLabel?: string;
}

const BALL_COLORS: Record<number, string> = {
  1: '#f3c21b',
  2: '#1c46b0',
  3: '#d02a26',
  4: '#4f2283',
  5: '#ef7115',
  6: '#137a45',
  7: '#7c1c22',
  8: '#0b0b0b',
};

const RACK_ROWS = [
  [1],
  [9, 2],
  [10, 8, 3],
  [11, 7, 14, 4],
  [5, 13, 15, 6, 12],
];

const CUSHIONS: { style: React.CSSProperties; side: 't' | 'b' | 'l' | 'r' }[] = [
  {
    side: 't',
    style: {
      position: 'absolute',
      left: 76,
      top: 32,
      width: 402,
      height: 18,
      clipPath: 'polygon(0 0, 100% 0, calc(100% - 6px) 100%, 20px 100%)',
    },
  },
  {
    side: 't',
    style: {
      position: 'absolute',
      left: 522,
      top: 32,
      width: 402,
      height: 18,
      clipPath: 'polygon(0 0, 100% 0, calc(100% - 20px) 100%, 6px 100%)',
    },
  },
  {
    side: 'b',
    style: {
      position: 'absolute',
      left: 76,
      top: 490,
      width: 402,
      height: 18,
      clipPath: 'polygon(20px 0, calc(100% - 6px) 0, 100% 100%, 0 100%)',
    },
  },
  {
    side: 'b',
    style: {
      position: 'absolute',
      left: 522,
      top: 490,
      width: 402,
      height: 18,
      clipPath: 'polygon(6px 0, calc(100% - 20px) 0, 100% 100%, 0 100%)',
    },
  },
  {
    side: 'l',
    style: {
      position: 'absolute',
      left: 32,
      top: 76,
      width: 18,
      height: 388,
      clipPath: 'polygon(0 0, 100% 20px, 100% calc(100% - 20px), 0 100%)',
    },
  },
  {
    side: 'r',
    style: {
      position: 'absolute',
      left: 950,
      top: 76,
      width: 18,
      height: 388,
      clipPath: 'polygon(0 20px, 100% 0, 100% 100%, 0 calc(100% - 20px))',
    },
  },
];

const POCKETS: [number, number, number, number][] = [
  [38, 38, 50, 66],
  [962, 38, 50, 66],
  [38, 502, 50, 66],
  [962, 502, 50, 66],
  [500, 27, 44, 58],
  [500, 513, 44, 58],
];

const DIAMONDS: { left: number; top: number }[] = [
  ...[112.5, 225, 337.5, 562.5, 675, 787.5].flatMap((d) => [
    { left: 50 + d - 4, top: 12 },
    { left: 50 + d - 4, top: 520 },
  ]),
  ...[110, 220, 330].flatMap((d) => [
    { left: 12, top: 50 + d - 4 },
    { left: 980, top: 50 + d - 4 },
  ]),
];

// Deterministic mid-game ball scatter presets so running tables feel alive
const MIDGAME_COORDS: [number, number, number][] = [
  [0, 260, 235],
  [1, 610, 145],
  [2, 742, 310],
  [3, 520, 355],
  [4, 815, 195],
  [5, 415, 130],
  [7, 680, 235],
  [8, 560, 215],
  [9, 340, 340],
  [11, 785, 375],
  [13, 470, 260],
  [15, 645, 370],
];

export const BilliardTableTopDown: React.FC<BilliardTableTopDownProps> = ({
  felt = '#17734a',
  wood = '#4e2a17',
  isRunning = false,
  isWarning = false,
  showCue = false,
  seed = 0,
  overlay,
  className = '',
  ariaLabel = 'Visualisasi meja biliar 9 feet tampak atas',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState<number>(0.35);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setScale(w / 1000);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const balls = useMemo(() => {
    const D = 20;
    const mk = (n: number, cx: number, cy: number) => {
      const color = n === 0 ? '#f6f2e6' : BALL_COLORS[n > 8 ? n - 8 : n];
      const bg =
        n > 8 ? `linear-gradient(90deg, #f6f2e6 0 25%, ${color} 25% 75%, #f6f2e6 75%)` : color;
      const rot = (n * 47 + seed * 29) % 180;
      return { n, cx, cy, D, bg, rot };
    };

    if (isRunning) {
      return MIDGAME_COORDS.map(([n, x, y], idx) => {
        const dx = ((seed * 37 + idx * 19) % 70) - 35;
        const dy = ((seed * 53 + idx * 23) % 60) - 30;
        const clampedX = Math.max(70, Math.min(865, x + dx));
        const clampedY = Math.max(65, Math.min(410, y + dy));
        return mk(n, clampedX, clampedY);
      });
    }

    const racked: ReturnType<typeof mk>[] = [];
    RACK_ROWS.forEach((row, k) => {
      row.forEach((n, i) => {
        racked.push(mk(n, 18 + 675 + k * D * 0.87, 18 + 220 + (i - k / 2) * (D + 0.4)));
      });
    });
    racked.push(mk(0, 18 + 200, 18 + 250));
    return racked;
  }, [isRunning, seed]);

  const lampColor = isWarning
    ? 'rgba(255, 206, 120, 0.24)'
    : isRunning
      ? 'rgba(255, 250, 225, 0.22)'
      : 'rgba(255, 250, 225, 0.05)';

  const lamp = (x: string) =>
    `radial-gradient(ellipse 26% 62% at ${x} 50%, ${lampColor}, rgba(255,250,225,0) 72%)`;

  const cushionBg = (side: 't' | 'b' | 'l' | 'r') => {
    const angle = { t: 180, b: 0, l: 90, r: 270 }[side];
    return `linear-gradient(${angle}deg, rgba(0,0,0,0.42), rgba(0,0,0,0.12) 55%, rgba(255,255,255,0.12) 86%, rgba(0,0,0,0.22)), ${felt}`;
  };

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      className={`relative w-full aspect-[1000/540] select-none ${className}`}
    >
      <div
        style={{
          width: 1000,
          height: 540,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          position: 'absolute',
          top: 0,
          left: 0,
          borderRadius: 30,
          background: `repeating-linear-gradient(180deg, rgba(0,0,0,0.10) 0 1px, rgba(0,0,0,0) 1px 4px, rgba(255,255,255,0.04) 4px 5px, rgba(0,0,0,0) 5px 9px), repeating-linear-gradient(90deg, rgba(0,0,0,0.05) 0 2px, rgba(0,0,0,0) 2px 37px, rgba(255,255,255,0.03) 37px 40px, rgba(0,0,0,0) 40px 83px), linear-gradient(180deg, rgba(255,255,255,0.14), rgba(0,0,0,0.18)), ${wood}`,
          boxShadow:
            '0 28px 56px rgba(0,0,0,0.55), 0 8px 18px rgba(0,0,0,0.45), inset 0 0 0 2px rgba(0,0,0,0.4), inset 0 3px 2px rgba(255,255,255,0.18), inset 0 -4px 4px rgba(0,0,0,0.4)',
        }}
      >
        {/* Felt Playing Bed */}
        <div
          style={{
            position: 'absolute',
            left: 32,
            top: 32,
            width: 936,
            height: 476,
            overflow: 'hidden',
            background: `${lamp('20%')}, ${lamp('50%')}, ${lamp('80%')}, radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0) 52%, rgba(0,0,0,${isRunning ? '0.32' : '0.52'})), repeating-linear-gradient(90deg, rgba(255,255,255,0.018) 0 1px, rgba(0,0,0,0) 1px 3px), repeating-linear-gradient(0deg, rgba(0,0,0,0.025) 0 1px, rgba(0,0,0,0) 1px 2px), ${felt}`,
            boxShadow: '0 0 0 2px rgba(0,0,0,0.55)',
            transition: 'background 300ms ease',
          }}
        >
          {/* Head Spot */}
          <div
            style={{
              position: 'absolute',
              left: 240,
              top: 235,
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: '#f4f1e8',
              boxShadow: '0 0 0 1px rgba(0,0,0,0.25)',
            }}
          />

          {/* Billiard Balls */}
          {balls.map((b) => (
            <div
              key={b.n}
              style={{
                position: 'absolute',
                left: b.cx - b.D / 2,
                top: b.cy - b.D / 2,
                width: b.D,
                height: b.D,
                borderRadius: '50%',
                overflow: 'hidden',
                boxShadow: '2px 3px 4px rgba(0,0,0,0.55), 0 0 1px rgba(0,0,0,0.7)',
                transition: 'left 450ms cubic-bezier(0.22,1,0.36,1), top 450ms cubic-bezier(0.22,1,0.36,1)',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: '50%',
                  background: b.bg,
                  transform: `rotate(${b.rot}deg)`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {b.n !== 0 && (
                  <div
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: '50%',
                      background: '#f7f4ea',
                      color: '#151515',
                      font: '700 6px/9px sans-serif',
                      textAlign: 'center',
                      transform: `rotate(${-b.rot + 90}deg)`,
                    }}
                  >
                    {b.n}
                  </div>
                )}
              </div>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: '50%',
                  background:
                    'radial-gradient(circle at 33% 28%, rgba(255,255,255,0.9) 0 7%, rgba(255,255,255,0.28) 15%, rgba(255,255,255,0) 32%), radial-gradient(circle at 42% 40%, rgba(0,0,0,0) 48%, rgba(0,0,0,0.5) 100%)',
                }}
              />
            </div>
          ))}
        </div>

        {/* Rubber Cushions */}
        {CUSHIONS.map((c, idx) => (
          <div
            key={idx}
            style={{
              ...c.style,
              background: cushionBg(c.side),
            }}
          />
        ))}

        {/* 6 Leather-Framed Pockets */}
        {POCKETS.map(([x, y, hole, cap], idx) => (
          <div
            key={idx}
            style={{
              position: 'absolute',
              left: x - cap / 2,
              top: y - cap / 2,
              width: cap,
              height: cap,
              borderRadius: '50%',
              background: 'radial-gradient(circle at 38% 30%, #5a3a25, #2b1a10 60%, #160d07)',
              boxShadow: '0 3px 6px rgba(0,0,0,0.6), inset 0 1px 1px rgba(255,255,255,0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div
              style={{
                width: hole,
                height: hole,
                borderRadius: '50%',
                background: 'radial-gradient(circle at 50% 42%, #000 50%, #141414 78%, #262626)',
                boxShadow: 'inset 0 4px 8px rgba(0,0,0,0.9)',
              }}
            />
          </div>
        ))}

        {/* 18 Mother-of-Pearl Diamond Inlays */}
        {DIAMONDS.map((d, idx) => (
          <div
            key={idx}
            style={{
              position: 'absolute',
              left: d.left,
              top: d.top,
              width: 8,
              height: 8,
              background: 'linear-gradient(135deg, #fffaf0, #d9d0bd 55%, #b9ae98)',
              transform: 'rotate(45deg)',
              boxShadow: '0 0 0 1px rgba(0,0,0,0.25)',
            }}
          />
        ))}

        {/* Blue Chalk Cube on Rail */}
        <div
          style={{
            position: 'absolute',
            left: 150,
            top: 9,
            width: 13,
            height: 13,
            borderRadius: 2,
            background: 'linear-gradient(135deg, #4b8ad6, #1f4f94)',
            boxShadow: '1px 2px 3px rgba(0,0,0,0.6)',
            transform: 'rotate(14deg)',
          }}
        />

        {/* Tapered Maple Cue Stick (for large showcase view) */}
        {showCue && (
          <div
            style={{
              position: 'absolute',
              left: -82,
              top: 295,
              width: 320,
              height: 12,
              transformOrigin: '100% 50%',
              transform: 'rotate(-3.6deg)',
              filter: 'drop-shadow(3px 5px 4px rgba(0,0,0,0.6))',
            }}
          >
            <div
              style={{
                width: '100%',
                height: '100%',
                clipPath: 'polygon(0 0, 100% 3.5px, 100% 8.5px, 0 100%)',
                background:
                  'linear-gradient(180deg, rgba(255,255,255,0.38) 0 18%, rgba(255,255,255,0) 45%, rgba(0,0,0,0.3)), repeating-linear-gradient(90deg, rgba(255,255,255,0.05) 0 1px, rgba(0,0,0,0) 1px 3px), linear-gradient(90deg, #0d0d0d 0 3%, #b9b9b9 3% 3.6%, #1d1d1d 3.6% 22%, #c9c9c9 22% 23%, #4a2210 23% 31%, #e6dcc6 31% 33%, #4a2210 33% 40%, #d8d3c6 40% 41.5%, #e2c793 41.5% 96.5%, #f6f3ea 96.5% 98.6%, #2d5d9e 98.6%)',
              }}
            />
          </div>
        )}
      </div>

      {/* High-contrast live overlay for POS timer & status */}
      {overlay && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none p-2">
          {overlay}
        </div>
      )}
    </div>
  );
};
