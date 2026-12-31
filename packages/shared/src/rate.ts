import type { DayType, TableType } from './enums.js';
import { assertNonNegativeInteger } from './money.js';

export interface RatePlan {
  id: string;
  name: string;
  tableType: TableType;
  dayType: DayType;
  /** "HH:MM" in 24h local wall clock, e.g. "10:00", "18:00", "02:00" */
  startTime: string;
  /** "HH:MM" in 24h local wall clock; times before operationalDayStartHour wrap to next day (+24h) */
  endTime: string;
  pricePerHour: number;
}

export interface RateBreakdownRow {
  ratePlanId: string;
  planName: string;
  minutes: number;
  pricePerHour: number;
  amount: number;
}

export interface SessionChargeInput {
  tableType: TableType;
  startedAt: Date;
  endedAt: Date;
  ratePlans: RatePlan[];
  /** Operational holiday dates in "YYYY-MM-DD" (local) treated as weekend */
  holidays?: string[];
  /** Local hour when operational day begins (default 6 = 06:00) */
  operationalDayStartHour?: number;
  /** Outlet UTC offset in minutes (default 480 = WITA UTC+8) */
  utcOffsetMinutes?: number;
  /** Opening wall-clock time "HH:MM" (default "10:00") */
  openTime?: string;
  /** Closing wall-clock time "HH:MM" (default "02:00") */
  closeTime?: string;
  /** Rounding multiple in minutes (default 15) */
  roundUpMinutes?: number;
  /** Minimum billable duration in minutes for non-zero sessions (default 60) */
  minimumMinutes?: number;
}

export interface SessionChargeResult {
  actualMinutes: number;
  billedMinutes: number;
  extraMinutes: number;
  operationalDate: string;
  dayType: 'weekday' | 'weekend';
  exceededClosingHours: boolean;
  rows: RateBreakdownRow[];
  totalAmount: number;
}

export function parseTimeToOpMinutes(hhmm: string, opStartHour = 6): number {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!match) {
    throw new RangeError(`INVALID_TIME_FORMAT: ${hhmm}`);
  }
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) {
    throw new RangeError(`INVALID_TIME_VALUE: ${hhmm}`);
  }
  const adjustedHour = h < opStartHour ? h + 24 : h;
  return adjustedHour * 60 + m;
}

function getOperationalDateAndMinute(
  date: Date,
  opStartHour = 6,
  utcOffsetMinutes = 480
): {
  opDate: string;
  dayOfWeek: number;
  opMinute: number;
} {
  const shifted = new Date(date.getTime() + utcOffsetMinutes * 60_000);
  const h = shifted.getUTCHours();
  const m = shifted.getUTCMinutes();

  const opDateObj = new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate())
  );
  if (h < opStartHour) {
    opDateObj.setUTCDate(opDateObj.getUTCDate() - 1);
  }

  const y = opDateObj.getUTCFullYear();
  const mo = String(opDateObj.getUTCMonth() + 1).padStart(2, '0');
  const da = String(opDateObj.getUTCDate()).padStart(2, '0');
  const opDate = `${y}-${mo}-${da}`;
  const dayOfWeek = opDateObj.getUTCDay(); // 0=Sun, 6=Sat
  const opMinute = (h < opStartHour ? h + 24 : h) * 60 + m;
  return { opDate, dayOfWeek, opMinute };
}

export function validateRatePlans(
  plans: RatePlan[],
  opStartHour = 6
): void {
  const byGroup = new Map<string, { start: number; end: number; plan: RatePlan }[]>();

  for (const plan of plans) {
    assertNonNegativeInteger(plan.pricePerHour, `ratePlan(${plan.id}).pricePerHour`);
    const start = parseTimeToOpMinutes(plan.startTime, opStartHour);
    const end = parseTimeToOpMinutes(plan.endTime, opStartHour);
    if (end <= start) {
      throw new RangeError(`INVALID_RATE_RANGE: ${plan.id} endTime must be after startTime`);
    }
    const key = `${plan.tableType}:${plan.dayType}`;
    const list = byGroup.get(key) ?? [];
    for (const existing of list) {
      if (start < existing.end && existing.start < end) {
        throw new RangeError(
          `OVERLAPPING_RATE_PLAN: ${plan.id} overlaps with ${existing.plan.id}`
        );
      }
    }
    list.push({ start, end, plan });
    byGroup.set(key, list);
  }
}

function resolvePlanForMinute(
  opMinute: number,
  tableType: TableType,
  dayType: 'weekday' | 'weekend',
  plans: RatePlan[],
  opStartHour: number
): RatePlan | undefined {
  const matching = plans.filter((p) => {
    if (p.tableType !== tableType) return false;
    if (p.dayType !== dayType && p.dayType !== 'all') return false;
    const start = parseTimeToOpMinutes(p.startTime, opStartHour);
    const end = parseTimeToOpMinutes(p.endTime, opStartHour);
    return opMinute >= start && opMinute < end;
  });

  // Specific dayType (weekday/weekend) always overrides 'all'
  const specific = matching.find((p) => p.dayType === dayType);
  return specific ?? matching.find((p) => p.dayType === 'all');
}

export interface RateCoverageGap {
  tableType: TableType;
  dayType: 'weekday' | 'weekend';
  startTime: string;
  endTime: string;
  startOpMinute: number;
  endOpMinute: number;
}

function formatOpMinuteToHhmm(opMinute: number): string {
  const wrapped = ((opMinute % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function findRateCoverageGaps(
  plans: RatePlan[],
  options?: {
    openTime?: string;
    closeTime?: string;
    operationalDayStartHour?: number;
    tableTypes?: TableType[];
  }
): RateCoverageGap[] {
  const opStartHour = options?.operationalDayStartHour ?? 6;
  const openMin = parseTimeToOpMinutes(options?.openTime ?? '10:00', opStartHour);
  const closeMin = parseTimeToOpMinutes(options?.closeTime ?? '02:00', opStartHour);
  if (closeMin <= openMin) return [];
  const tableTypes: TableType[] = options?.tableTypes ?? ['regular', 'vip'];
  const dayTypes: Array<'weekday' | 'weekend'> = ['weekday', 'weekend'];
  const gaps: RateCoverageGap[] = [];

  for (const tableType of tableTypes) {
    for (const dayType of dayTypes) {
      let gapStart: number | null = null;
      for (let m = openMin; m < closeMin; m++) {
        const covered = resolvePlanForMinute(m, tableType, dayType, plans, opStartHour);
        if (!covered && gapStart === null) {
          gapStart = m;
        } else if (covered && gapStart !== null) {
          gaps.push({
            tableType,
            dayType,
            startTime: formatOpMinuteToHhmm(gapStart),
            endTime: formatOpMinuteToHhmm(m),
            startOpMinute: gapStart,
            endOpMinute: m,
          });
          gapStart = null;
        }
      }
      if (gapStart !== null) {
        gaps.push({
          tableType,
          dayType,
          startTime: formatOpMinuteToHhmm(gapStart),
          endTime: formatOpMinuteToHhmm(closeMin),
          startOpMinute: gapStart,
          endOpMinute: closeMin,
        });
      }
    }
  }
  return gaps;
}

export function calculateSessionCharge(input: SessionChargeInput): SessionChargeResult {
  const opStartHour = input.operationalDayStartHour ?? 6;
  const utcOffsetMinutes = input.utcOffsetMinutes ?? 480;
  const roundUpMinutes = input.roundUpMinutes ?? 15;
  const minimumMinutes = input.minimumMinutes ?? 60;
  const openMin = parseTimeToOpMinutes(input.openTime ?? '10:00', opStartHour);
  const closeMin = parseTimeToOpMinutes(input.closeTime ?? '02:00', opStartHour);
  const holidays = new Set(input.holidays ?? []);

  validateRatePlans(input.ratePlans, opStartHour);

  const diffMs = input.endedAt.getTime() - input.startedAt.getTime();
  if (diffMs < 0) {
    throw new RangeError('END_BEFORE_START: endedAt cannot be before startedAt');
  }

  const startInfo = getOperationalDateAndMinute(input.startedAt, opStartHour, utcOffsetMinutes);
  if (startInfo.opMinute < openMin || startInfo.opMinute >= closeMin) {
    throw new RangeError('OUTSIDE_OPENING_HOURS: session cannot start outside opening hours');
  }

  const isWeekend =
    startInfo.dayOfWeek === 0 ||
    startInfo.dayOfWeek === 6 ||
    holidays.has(startInfo.opDate);
  const dayType: 'weekday' | 'weekend' = isWeekend ? 'weekend' : 'weekday';

  const actualMinutes = diffMs === 0 ? 0 : Math.ceil(diffMs / 60_000);
  if (actualMinutes > 24 * 60) {
    throw new RangeError(
      `SESSION_DURATION_EXCEEDS_MAX: session duration ${actualMinutes}m exceeds 1440m safety cap`
    );
  }
  if (actualMinutes === 0) {
    return {
      actualMinutes: 0,
      billedMinutes: 0,
      extraMinutes: 0,
      operationalDate: startInfo.opDate,
      dayType,
      exceededClosingHours: false,
      rows: [],
      totalAmount: 0,
    };
  }

  const roundedMinutes =
    roundUpMinutes > 1
      ? Math.ceil(actualMinutes / roundUpMinutes) * roundUpMinutes
      : actualMinutes;
  const billedMinutes = Math.max(minimumMinutes, roundedMinutes);
  const extraMinutes = billedMinutes - actualMinutes;

  const segments: { plan: RatePlan; minutes: number }[] = [];
  let lastValidPlan: RatePlan | undefined;
  let exceededClosingHours = false;

  for (let offset = 0; offset < actualMinutes; offset++) {
    const currentMin = startInfo.opMinute + offset;
    if (currentMin >= closeMin) {
      exceededClosingHours = true;
    }
    const lookupMin = currentMin >= closeMin ? closeMin - 1 : currentMin;
    const plan =
      resolvePlanForMinute(lookupMin, input.tableType, dayType, input.ratePlans, opStartHour) ??
      lastValidPlan;

    if (!plan) {
      throw new RangeError(
        `NO_RATE_PLAN_FOR_MINUTE: missing rate plan for ${input.tableType}/${dayType} at opMinute ${currentMin}`
      );
    }
    lastValidPlan = plan;

    const prev = segments[segments.length - 1];
    if (prev && prev.plan.id === plan.id) {
      prev.minutes += 1;
    } else {
      segments.push({ plan, minutes: 1 });
    }
  }

  // Extra minutes from rounding or minimum duration use the rate of the last played minute
  if (extraMinutes > 0 && lastValidPlan) {
    const prev = segments[segments.length - 1];
    if (prev && prev.plan.id === lastValidPlan.id) {
      prev.minutes += extraMinutes;
    } else {
      segments.push({ plan: lastValidPlan, minutes: extraMinutes });
    }
  }

  const rows: RateBreakdownRow[] = segments.map((seg) => ({
    ratePlanId: seg.plan.id,
    planName: seg.plan.name,
    minutes: seg.minutes,
    pricePerHour: seg.plan.pricePerHour,
    amount: Math.round((seg.minutes * seg.plan.pricePerHour) / 60),
  }));

  const totalAmount = rows.reduce((sum, r) => sum + r.amount, 0);

  return {
    actualMinutes,
    billedMinutes,
    extraMinutes,
    operationalDate: startInfo.opDate,
    dayType,
    exceededClosingHours,
    rows,
    totalAmount,
  };
}
