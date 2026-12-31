import { describe, expect, it } from 'vitest';
import {
  calculateSessionCharge,
  findRateCoverageGaps,
  validateRatePlans,
  type RatePlan,
} from '../rate.js';

const PLANS: RatePlan[] = [
  {
    id: 'reg-wd-day',
    name: 'Reguler Siang',
    tableType: 'regular',
    dayType: 'weekday',
    startTime: '10:00',
    endTime: '17:00',
    pricePerHour: 30_000,
  },
  {
    id: 'reg-wd-night',
    name: 'Reguler Malam',
    tableType: 'regular',
    dayType: 'weekday',
    startTime: '17:00',
    endTime: '02:00',
    pricePerHour: 40_000,
  },
  {
    id: 'reg-we-all',
    name: 'Reguler Akhir Pekan',
    tableType: 'regular',
    dayType: 'weekend',
    startTime: '10:00',
    endTime: '02:00',
    pricePerHour: 50_000,
  },
  {
    id: 'vip-all',
    name: 'VIP Semua Hari',
    tableType: 'vip',
    dayType: 'all',
    startTime: '10:00',
    endTime: '02:00',
    pricePerHour: 80_000,
  },
  {
    id: 'vip-we-special',
    name: 'VIP Akhir Pekan Khusus',
    tableType: 'vip',
    dayType: 'weekend',
    startTime: '10:00',
    endTime: '02:00',
    pricePerHour: 95_000,
  },
];

// WITA (UTC+8) date helper (year, monthIndex 0-11, day, hour, min, sec) - OS-timezone independent
const dt = (y: number, mo: number, d: number, h: number, m = 0, s = 0) =>
  new Date(Date.UTC(y, mo, d, h, m, s) - 480 * 60_000);

describe('calculateSessionCharge (TDD 7.4 mandatory rate cases)', () => {
  it('1. single rate plan', () => {
    // Wed 2026-11-25 11:00 - 13:00 (120 min @ 30,000/h)
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: dt(2026, 10, 25, 11, 0),
      endedAt: dt(2026, 10, 25, 13, 0),
      ratePlans: PLANS,
    });
    expect(res.actualMinutes).toBe(120);
    expect(res.billedMinutes).toBe(120);
    expect(res.rows).toHaveLength(1);
    expect(res.totalAmount).toBe(60_000);
  });

  it('2. crosses day-to-night rate boundary (PRD 8.1 example)', () => {
    // Wed 16:00 - 18:00: 60m @ 30,000 + 60m @ 40,000 = 70,000
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: dt(2026, 10, 25, 16, 0),
      endedAt: dt(2026, 10, 25, 18, 0),
      ratePlans: PLANS,
    });
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]?.amount).toBe(30_000);
    expect(res.rows[1]?.amount).toBe(40_000);
    expect(res.totalAmount).toBe(70_000);
  });

  it('3. past midnight stays on previous operational day (Fri 23:00 - Sat 01:00 = weekday)', () => {
    // Fri 2026-11-27 23:00 -> Sat 2026-11-28 01:00
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: dt(2026, 10, 27, 23, 0),
      endedAt: dt(2026, 10, 28, 1, 0),
      ratePlans: PLANS,
    });
    expect(res.operationalDate).toBe('2026-11-27');
    expect(res.dayType).toBe('weekday');
    expect(res.totalAmount).toBe(80_000); // 2h @ 40,000 weekday night
  });

  it('4. weekend rate on Saturday/Sunday', () => {
    // Sat 2026-11-28 14:00 - 16:00
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: dt(2026, 10, 28, 14, 0),
      endedAt: dt(2026, 10, 28, 16, 0),
      ratePlans: PLANS,
    });
    expect(res.dayType).toBe('weekend');
    expect(res.totalAmount).toBe(100_000);
  });

  it('5. national holiday on a weekday uses weekend rate', () => {
    // Wed 2026-11-25 marked as holiday
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: dt(2026, 10, 25, 14, 0),
      endedAt: dt(2026, 10, 25, 16, 0),
      ratePlans: PLANS,
      holidays: ['2026-11-25'],
    });
    expect(res.dayType).toBe('weekend');
    expect(res.totalAmount).toBe(100_000);
  });

  it('6. seconds round up to full minute', () => {
    // 60m 01s -> 61 actualMinutes -> rounded up to 75m
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: dt(2026, 10, 25, 11, 0, 0),
      endedAt: dt(2026, 10, 25, 12, 0, 1),
      ratePlans: PLANS,
    });
    expect(res.actualMinutes).toBe(61);
    expect(res.billedMinutes).toBe(75);
    expect(res.totalAmount).toBe(37_500);
  });

  it('7. 15-minute rounding multiple', () => {
    // 65m -> 75m
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: dt(2026, 10, 25, 11, 0),
      endedAt: dt(2026, 10, 25, 12, 5),
      ratePlans: PLANS,
    });
    expect(res.actualMinutes).toBe(65);
    expect(res.billedMinutes).toBe(75);
    expect(res.extraMinutes).toBe(10);
  });

  it('8. minimum duration (60m) applies to short sessions', () => {
    // 25m -> minimum 60m
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: dt(2026, 10, 25, 11, 0),
      endedAt: dt(2026, 10, 25, 11, 25),
      ratePlans: PLANS,
    });
    expect(res.actualMinutes).toBe(25);
    expect(res.billedMinutes).toBe(60);
    expect(res.totalAmount).toBe(30_000);
  });

  it('9. rounding near closing time uses last played minute rate', () => {
    // Fri 01:20 (Sat wall clock) - 01:55 = 35m -> min 60m using last valid night rate (40,000)
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: dt(2026, 10, 28, 1, 20),
      endedAt: dt(2026, 10, 28, 1, 55),
      ratePlans: PLANS,
    });
    expect(res.billedMinutes).toBe(60);
    expect(res.exceededClosingHours).toBe(false);
    expect(res.totalAmount).toBe(40_000);
  });

  it('10. rounding across a rate boundary bills extra minutes at last played minute rate', () => {
    // Wed 16:00 - 17:05 (65m): 60m day (30k) + 5m night + 10m extra night = 15m night (10k)
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: dt(2026, 10, 25, 16, 0),
      endedAt: dt(2026, 10, 25, 17, 5),
      ratePlans: PLANS,
    });
    expect(res.billedMinutes).toBe(75);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]?.minutes).toBe(60);
    expect(res.rows[1]?.minutes).toBe(15);
    expect(res.totalAmount).toBe(40_000);
  });

  it('11. zero duration returns 0 minutes and Rp0', () => {
    const t = dt(2026, 10, 25, 14, 0);
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: t,
      endedAt: t,
      ratePlans: PLANS,
    });
    expect(res.actualMinutes).toBe(0);
    expect(res.billedMinutes).toBe(0);
    expect(res.totalAmount).toBe(0);
    expect(res.rows).toEqual([]);
  });

  it('12. specific dayType plan overrides "all" plan', () => {
    // VIP on Saturday uses vip-we-special (95k), on Wednesday uses vip-all (80k)
    const sat = calculateSessionCharge({
      tableType: 'vip',
      startedAt: dt(2026, 10, 28, 14, 0),
      endedAt: dt(2026, 10, 28, 15, 0),
      ratePlans: PLANS,
    });
    const wed = calculateSessionCharge({
      tableType: 'vip',
      startedAt: dt(2026, 10, 25, 14, 0),
      endedAt: dt(2026, 10, 25, 15, 0),
      ratePlans: PLANS,
    });
    expect(sat.totalAmount).toBe(95_000);
    expect(wed.totalAmount).toBe(80_000);
  });

  it('13. sum of breakdown rows always equals totalAmount', () => {
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: dt(2026, 10, 25, 16, 13),
      endedAt: dt(2026, 10, 25, 18, 22),
      ratePlans: PLANS,
    });
    const sum = res.rows.reduce((s, r) => s + r.amount, 0);
    expect(sum).toBe(res.totalAmount);
  });

  it('14. rejects starting outside opening hours', () => {
    // 08:30 is before 10:00 opening
    expect(() =>
      calculateSessionCharge({
        tableType: 'regular',
        startedAt: dt(2026, 10, 25, 8, 30),
        endedAt: dt(2026, 10, 25, 9, 30),
        ratePlans: PLANS,
      })
    ).toThrow(/OUTSIDE_OPENING_HOURS/);
  });

  it('15. minutes continuing past closing time use last valid rate and flag exceededClosingHours', () => {
    // Started Fri 01:00 (Sat wall clock), ended 02:30 (90m, 30m past 02:00 close)
    const res = calculateSessionCharge({
      tableType: 'regular',
      startedAt: dt(2026, 10, 28, 1, 0),
      endedAt: dt(2026, 10, 28, 2, 30),
      ratePlans: PLANS,
    });
    expect(res.exceededClosingHours).toBe(true);
    expect(res.billedMinutes).toBe(90);
    expect(res.totalAmount).toBe(60_000);
  });

  it('16. rejects overlapping rate plans', () => {
    const overlapping: RatePlan[] = [
      ...PLANS,
      {
        id: 'overlap',
        name: 'Overlap',
        tableType: 'regular',
        dayType: 'weekday',
        startTime: '16:00',
        endTime: '19:00',
        pricePerHour: 35_000,
      },
    ];
    expect(() => validateRatePlans(overlapping)).toThrow(/OVERLAPPING_RATE_PLAN/);
  });

  it('17. rejects endedAt before startedAt', () => {
    expect(() =>
      calculateSessionCharge({
        tableType: 'regular',
        startedAt: dt(2026, 10, 25, 15, 0),
        endedAt: dt(2026, 10, 25, 14, 0),
        ratePlans: PLANS,
      })
    ).toThrow(/END_BEFORE_START/);
  });

  it('18. findRateCoverageGaps detects uncovered operating-hour windows accurately', () => {
    expect(findRateCoverageGaps(PLANS)).toEqual([]);

    const withGap: RatePlan[] = [
      {
        id: 'reg-day',
        name: 'Siang',
        tableType: 'regular',
        dayType: 'all',
        startTime: '10:00',
        endTime: '17:00',
        pricePerHour: 45_000,
      },
      {
        id: 'reg-night',
        name: 'Malam',
        tableType: 'regular',
        dayType: 'all',
        startTime: '18:00',
        endTime: '02:00',
        pricePerHour: 60_000,
      },
    ];
    const gaps = findRateCoverageGaps(withGap, {
      openTime: '10:00',
      closeTime: '02:00',
      tableTypes: ['regular'],
    });
    expect(gaps).toHaveLength(2); // weekday + weekend
    expect(gaps[0]?.startTime).toBe('17:00');
    expect(gaps[0]?.endTime).toBe('18:00');
  });
});
