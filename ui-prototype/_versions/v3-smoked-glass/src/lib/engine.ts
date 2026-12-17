// Core shared business logic — mirrors PRD Section 8 & TDD Section 7.3–7.4
// All money in integer Rupiah, percentages in basis points (100 bps = 1%)

export type TaxCategory = 'fnb' | 'hiburan' | 'hiburan_khusus';
export type TableType = 'regular' | 'vip';
export type DayType = 'weekday' | 'weekend' | 'all';
export type BaseUnit = 'g' | 'ml' | 'pcs';
export type PaymentMethod = 'cash' | 'qris' | 'transfer' | 'debit';

export interface OutletSettings {
  outletName: string;
  outletAddress: string;
  outletPhone: string;
  serviceBps: number; // 500 = 5%
  taxBps: Record<TaxCategory, number>; // fnb: 1000 (10%), hiburan: 1000 (10%)
  sessionRoundUpMinutes: number; // 15
  sessionMinimumMinutes: number; // 60
  cashierMaxDiscountBps: number; // 1000 = 10%
  openTime: string; // "10:00"
  closeTime: string; // "02:00"
  dayStartHour: number; // 6 (06:00 WITA)
}

export interface RatePlan {
  id: string;
  name: string;
  tableType: TableType;
  dayType: DayType;
  startHour: number; // 0..23
  endHour: number; // 0..24 (can wrap past midnight e.g. 2 means 26 in operational day)
  pricePerHour: number;
}

export interface RateBreakdownRow {
  planName: string;
  startLabel: string;
  endLabel: string;
  minutes: number;
  pricePerHour: number;
  amount: number;
}

export interface SessionChargeResult {
  actualMinutes: number;
  billedMinutes: number;
  rows: RateBreakdownRow[];
  totalAmount: number;
}

export interface OrderLineInput {
  id: string;
  name: string;
  qty: number;
  unitPrice: number;
  taxCategory: TaxCategory;
  status: 'active' | 'void';
  voidReason?: string;
  isTableSession?: boolean;
  rateBreakdown?: RateBreakdownRow[];
}

export interface TaxCategoryBreakdown {
  category: TaxCategory;
  label: string;
  subtotal: number;
  allocatedDiscount: number;
  base: number;
  service: number;
  taxRateBps: number;
  tax: number;
  total: number;
}

export interface OrderTotals {
  subtotal: number;
  discount: number;
  service: number;
  tax: number;
  total: number;
  taxBreakdown: TaxCategoryBreakdown[];
}

export function formatRp(amount: number): string {
  const neg = amount < 0;
  const formatted = Math.abs(Math.round(amount))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}Rp${formatted}`;
}

export function formatNumber(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function formatMinutesText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} mnt`;
  if (m === 0) return `${h} jam`;
  return `${h} jam ${m} mnt`;
}

/**
 * Operational day minute index: 06:00 = 0, 17:00 = 660, 02:00 next day = 1200.
 */
function toOperationalMinute(hour: number, minute: number, dayStartHour = 6): number {
  const h = hour < dayStartHour ? hour + 24 : hour;
  return (h - dayStartHour) * 60 + minute;
}

function formatOpMinute(opMinute: number, dayStartHour = 6): string {
  const totalMin = (opMinute + dayStartHour * 60) % (24 * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
}

/**
 * PRD 8.1: Calculate billiard table session charge per minute across rate plan boundaries,
 * rounding up to 15-min increments with 60-min minimum. Extra minutes charged at last active minute's rate.
 */
export function calculateSessionCharge(params: {
  tableType: TableType;
  dayType: 'weekday' | 'weekend';
  startHour: number;
  startMinute: number;
  actualMinutes: number;
  ratePlans: RatePlan[];
  roundUpMinutes?: number;
  minimumMinutes?: number;
}): SessionChargeResult {
  const {
    tableType,
    dayType,
    startHour,
    startMinute,
    actualMinutes,
    ratePlans,
    roundUpMinutes = 15,
    minimumMinutes = 60,
  } = params;

  const safeActual = Math.max(1, Math.ceil(actualMinutes));
  const rounded = Math.ceil(safeActual / roundUpMinutes) * roundUpMinutes;
  const billedMinutes = Math.max(minimumMinutes, rounded);

  const candidates = ratePlans.filter(
    (p) => p.tableType === tableType && (p.dayType === dayType || p.dayType === 'all')
  );

  const findPlanForOpMinute = (opMin: number): RatePlan => {
    // Prefer specific dayType over 'all'
    const matching = candidates.filter((p) => {
      const s = toOperationalMinute(p.startHour, 0);
      const e = toOperationalMinute(p.endHour, 0);
      return opMin >= s && opMin < e;
    });
    const specific = matching.find((p) => p.dayType === dayType);
    if (specific) return specific;
    if (matching.length > 0) return matching[0];
    // Fallback to last rate plan (for minutes past close time per PRD 8.1 #8)
    return candidates[candidates.length - 1] ?? ratePlans[0];
  };

  const startOp = toOperationalMinute(startHour, startMinute);
  const minutePlans: { opMin: number; plan: RatePlan }[] = [];

  for (let i = 0; i < safeActual; i++) {
    const cur = startOp + i;
    minutePlans.push({ opMin: cur, plan: findPlanForOpMinute(cur) });
  }

  // Extra rounding/minimum minutes billed at the rate of the last played minute
  const lastPlan = minutePlans[minutePlans.length - 1].plan;
  for (let i = safeActual; i < billedMinutes; i++) {
    minutePlans.push({ opMin: startOp + i, plan: lastPlan });
  }

  // Group contiguous minutes with the same plan
  const rows: RateBreakdownRow[] = [];
  for (const entry of minutePlans) {
    const prev = rows[rows.length - 1];
    if (prev && prev.planName === entry.plan.name && prev.pricePerHour === entry.plan.pricePerHour) {
      prev.minutes += 1;
      prev.endLabel = formatOpMinute(entry.opMin + 1);
    } else {
      rows.push({
        planName: entry.plan.name,
        startLabel: formatOpMinute(entry.opMin),
        endLabel: formatOpMinute(entry.opMin + 1),
        minutes: 1,
        pricePerHour: entry.plan.pricePerHour,
        amount: 0,
      });
    }
  }

  let totalAmount = 0;
  for (const row of rows) {
    row.amount = Math.round((row.minutes * row.pricePerHour) / 60);
    totalAmount += row.amount;
  }

  return {
    actualMinutes: safeActual,
    billedMinutes,
    rows,
    totalAmount,
  };
}

const TAX_CATEGORY_LABELS: Record<TaxCategory, string> = {
  fnb: 'PBJT Makanan & Minuman',
  hiburan: 'PBJT Jasa Hiburan (Biliar)',
  hiburan_khusus: 'PBJT Hiburan Khusus',
};

/**
 * PRD 8.2 & TDD 7.4: Multi-tax-category order total calculation
 * with largest-remainder proportional discount allocation.
 */
export function calculateOrderTotals(
  lines: OrderLineInput[],
  discountAmount: number,
  settings: OutletSettings
): OrderTotals {
  const activeLines = lines.filter((l) => l.status === 'active');

  const categorySubtotals = new Map<TaxCategory, number>();
  for (const line of activeLines) {
    const lineTotal = line.qty * line.unitPrice;
    categorySubtotals.set(
      line.taxCategory,
      (categorySubtotals.get(line.taxCategory) ?? 0) + lineTotal
    );
  }

  const subtotal = Array.from(categorySubtotals.values()).reduce((a, b) => a + b, 0);
  const clampedDiscount = Math.max(0, Math.min(Math.round(discountAmount), subtotal));

  // Largest-remainder discount allocation across tax categories
  const entries = Array.from(categorySubtotals.entries());
  const allocations = entries.map(([category, catSub]) => {
    const exact = subtotal > 0 ? (clampedDiscount * catSub) / subtotal : 0;
    const floor = Math.floor(exact);
    return { category, catSub, floor, remainder: exact - floor };
  });

  let remaining = clampedDiscount - allocations.reduce((s, a) => s + a.floor, 0);
  allocations
    .slice()
    .sort((a, b) => b.remainder - a.remainder)
    .forEach((a) => {
      if (remaining > 0) {
        a.floor += 1;
        remaining -= 1;
      }
    });

  let totalService = 0;
  let totalTax = 0;
  const taxBreakdown: TaxCategoryBreakdown[] = allocations.map(({ category, catSub, floor }) => {
    const base = catSub - floor;
    const service = Math.round((base * settings.serviceBps) / 10000);
    const taxRateBps = settings.taxBps[category] ?? 1000;
    const tax = Math.round(((base + service) * taxRateBps) / 10000);
    totalService += service;
    totalTax += tax;
    return {
      category,
      label: TAX_CATEGORY_LABELS[category],
      subtotal: catSub,
      allocatedDiscount: floor,
      base,
      service,
      taxRateBps,
      tax,
      total: base + service + tax,
    };
  });

  const total = subtotal - clampedDiscount + totalService + totalTax;

  return {
    subtotal,
    discount: clampedDiscount,
    service: totalService,
    tax: totalTax,
    total,
    taxBreakdown,
  };
}

/**
 * PRD 8.3: Calculate portion HPP (cost of goods sold) from recipe lines.
 * Ingredient cost is stored per 1,000 base units (g/ml/pcs) as integer Rupiah.
 */
export function calculateRecipeHpp(
  lines: { qty: number; avgCostPer1000: number }[]
): number {
  const exact = lines.reduce((sum, l) => sum + (l.qty * l.avgCostPer1000) / 1000, 0);
  return Math.round(exact);
}

export function calculateMarginPercent(price: number, hpp: number): number {
  if (price <= 0) return 0;
  return ((price - hpp) / price) * 100;
}
