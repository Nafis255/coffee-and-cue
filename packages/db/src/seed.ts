import { createHash, randomBytes, scryptSync } from 'node:crypto';
import {
  calculateOrderTotals,
  calculateRecipeHpp,
  calculateSessionCharge,
  type PaymentMethod,
  type RatePlan,
  type TaxConfig,
} from '@coffee-and-cue/shared';
import * as schema from './schema.js';

// Deterministic PRNG (Mulberry32) so seed is 100% reproducible
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function scryptSeedHash(secret: string, salt: string): string {
  const derived = scryptSync(secret, salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function detUuid(prefix: number, seq: number): string {
  const p = prefix.toString(16).padStart(8, '0');
  const s = seq.toString(16).padStart(12, '0');
  return `${p}-0000-4000-8000-${s}`;
}

async function batchInsert<T>(
  insertFn: (rows: T[]) => Promise<unknown>,
  rows: T[],
  chunkSize = 400
): Promise<void> {
  for (let i = 0; i < rows.length; i += chunkSize) {
    await insertFn(rows.slice(i, i + chunkSize));
  }
}

export interface SeedSummary {
  menuCount: number;
  ingredientCount: number;
  tableCount: number;
  ratePlanCount: number;
  userCount: number;
  shiftCount: number;
  orderCount: number;
  sessionCount: number;
  stockMovementCount: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function seedDemoDatabase(db: any, days = 90): Promise<SeedSummary> {
  const rand = mulberry32(20261129);
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;

  // 1. Settings (TDD 7.2)
  const settingsRows = [
    { key: 'outlet_name', value: 'Coffee & Cue Makassar' },
    { key: 'outlet_address', value: 'Jl. Penghibur No. 48, Losari, Makassar' },
    { key: 'service_bps', value: 500 },
    { key: 'tax_bps_fnb', value: 1000 },
    { key: 'tax_bps_hiburan', value: 1000 },
    { key: 'tax_bps_hiburan_khusus', value: 1500 },
    { key: 'day_start_hour', value: 6 },
    { key: 'utc_offset_minutes', value: 480 },
    { key: 'session_round_up_minutes', value: 15 },
    { key: 'session_minimum_minutes', value: 60 },
    { key: 'cash_variance_note_threshold', value: 10_000 },
    { key: 'cashier_max_discount_bps', value: 1000 },
    { key: 'holidays', value: ['2026-08-17', '2026-12-25'] },
    { key: 'open_time', value: '10:00' },
    { key: 'close_time', value: '02:00' },
    { key: 'receipt_width_mm', value: 80 },
  ];
  await db.insert(schema.settings).values(settingsRows);

  // 2. Users (5 users: owner, manager, 2 cashiers, 1 kitchen)
  const userIds = {
    owner: detUuid(1, 1),
    manager: detUuid(1, 2),
    cashier1: detUuid(1, 3),
    cashier2: detUuid(1, 4),
    kitchen: detUuid(1, 5),
  };
  await db.insert(schema.users).values([
    {
      id: userIds.owner,
      name: 'Andi Pratama',
      role: 'owner',
      email: 'andi@coffeecue.id',
      passwordHash: scryptSeedHash('CoffeeCue2026!', 'cc-seed-owner-pw'),
      pinProofSalt: 'cc-salt-owner',
      pinVerifier: scryptSeedHash('1122', 'cc-salt-owner'),
      pinProofKey: 'demo-owner-proof-key',
      active: true,
    },
    {
      id: userIds.manager,
      name: 'Rina Kusuma',
      role: 'manager',
      email: 'rina@coffeecue.id',
      passwordHash: scryptSeedHash('CoffeeCue2026!', 'cc-seed-manager-pw'),
      pinProofSalt: 'cc-salt-manager',
      pinVerifier: scryptSeedHash('2233', 'cc-salt-manager'),
      pinProofKey: 'demo-manajer-proof-key',
      active: true,
    },
    {
      id: userIds.cashier1,
      name: 'Sari Dewi',
      role: 'cashier',
      email: null,
      pinProofSalt: 'cc-salt-cashier1',
      pinVerifier: scryptSeedHash('3344', 'cc-salt-cashier1'),
      pinProofKey: 'demo-kasir-proof-key',
      active: true,
    },
    {
      id: userIds.cashier2,
      name: 'Fikri Nugroho',
      role: 'cashier',
      email: null,
      pinProofSalt: 'cc-salt-cashier2',
      pinVerifier: scryptSeedHash('4455', 'cc-salt-cashier2'),
      pinProofKey: 'demo-kasir2-proof-key',
      active: true,
    },
    {
      id: userIds.kitchen,
      name: 'Bagas Arya',
      role: 'kitchen',
      email: null,
      pinProofSalt: 'cc-salt-kitchen',
      pinVerifier: scryptSeedHash('5566', 'cc-salt-kitchen'),
      pinProofKey: 'demo-kitchen-proof-key',
      active: true,
    },
  ]);

  // 3. Devices (tokenHash matches raw token 'cc-demo-device-token-01')
  const deviceId = detUuid(2, 1);
  await db.insert(schema.devices).values([
    {
      id: deviceId,
      name: 'Tab Kasir #01',
      tokenHash: sha256Hex('cc-demo-device-token-01'),
      lastSeq: 0,
      createdBy: userIds.owner,
    },
  ]);

  // 4. Ingredients (19 items)
  const ingredientDefs: { name: string; unit: 'g' | 'ml' | 'pcs'; cost: number; min: number }[] = [
    { name: 'Biji Kopi Toraja Sapan', unit: 'g', cost: 280_000, min: 1500 },
    { name: 'Biji Kopi Gayo Washed', unit: 'g', cost: 240_000, min: 1000 },
    { name: 'Susu Segar Full Cream', unit: 'ml', cost: 22_000, min: 4000 },
    { name: 'Susu Oat Barista', unit: 'ml', cost: 42_000, min: 2000 },
    { name: 'Gula Aren Organik Cair', unit: 'ml', cost: 55_000, min: 1000 },
    { name: 'Bubuk Matcha Ceremonial', unit: 'g', cost: 1_250_000, min: 150 },
    { name: 'Air Tonik Premium', unit: 'ml', cost: 35_000, min: 2000 },
    { name: 'Irisan Jeruk Kering', unit: 'pcs', cost: 1_500_000, min: 30 },
    { name: 'Cokelat Couverture 70%', unit: 'g', cost: 195_000, min: 500 },
    { name: 'Sirup Hazelnut', unit: 'ml', cost: 145_000, min: 500 },
    { name: 'Teh Hitam Earl Grey', unit: 'g', cost: 210_000, min: 300 },
    { name: 'Kentang Shoestring', unit: 'g', cost: 38_000, min: 3000 },
    { name: 'Minyak Truffle & Parmesan', unit: 'g', cost: 420_000, min: 200 },
    { name: 'Dada Ayam Fillet', unit: 'g', cost: 68_000, min: 2500 },
    { name: 'Beras Pulen & Saus Kari', unit: 'g', cost: 32_000, min: 4000 },
    { name: 'Keju Mascarpone & Ladyfinger', unit: 'g', cost: 185_000, min: 600 },
    { name: 'Sosis & Chicken Wings', unit: 'g', cost: 88_000, min: 2000 },
    { name: 'Roti Brioche & Butter', unit: 'pcs', cost: 6_500_000, min: 20 },
    { name: 'Es Batu Kristal', unit: 'g', cost: 4_000, min: 5000 },
  ];

  const ingredientRows = ingredientDefs.map((ing, i) => ({
    id: detUuid(3, i + 1),
    name: ing.name,
    baseUnit: ing.unit,
    avgCostPer1000: ing.cost,
    minStock: ing.min,
  }));
  await db.insert(schema.ingredients).values(ingredientRows);
  const ingByIdx = (idx: number) => ingredientRows[idx]!;

  // 5. Menu Items (12 items) + Recipe Lines
  const menuDefs: {
    cat: string;
    name: string;
    price: number;
    imageUrl: string;
    recipe: [number, number][]; // [ingredientIdx, qty]
  }[] = [
    { cat: 'Kopi Signature', name: 'Velvet Palm Espresso Latte', price: 28_000, imageUrl: '/images/v2/hero-iced-palm-latte.webp', recipe: [[0, 18], [2, 150], [4, 25], [18, 120]] },
    { cat: 'Kopi Signature', name: 'Artisan Rosetta Caffe Latte', price: 30_000, imageUrl: '/images/v2/hero-hot-rosetta-latte.webp', recipe: [[0, 18], [2, 180]] },
    { cat: 'Kopi Signature', name: 'Cold Brew Citrus Tonic', price: 32_000, imageUrl: '/images/drink-coldbrew-tonic.webp', recipe: [[1, 20], [6, 150], [7, 2], [18, 120]] },
    { cat: 'Kopi Signature', name: 'Double Espresso Toraja', price: 22_000, imageUrl: '/images/espresso-extraction.webp', recipe: [[0, 18]] },
    { cat: 'Non-Kopi', name: 'Ceremonial Uji Matcha Oat', price: 37_000, imageUrl: '/images/v2/hero-matcha-cloud.webp', recipe: [[5, 8], [3, 180], [18, 100]] },
    { cat: 'Non-Kopi', name: 'Dark Signature Chocolate', price: 34_000, imageUrl: '/images/drink-velvet-latte.webp', recipe: [[8, 35], [2, 180], [9, 15]] },
    { cat: 'Non-Kopi', name: 'Iced Earl Grey Citrus', price: 26_000, imageUrl: '/images/drink-coldbrew-tonic.webp', recipe: [[10, 6], [7, 1], [18, 120]] },
    { cat: 'Makanan', name: 'Chicken Katsu Curry Rice', price: 48_000, imageUrl: '/images/food-truffle-platter.webp', recipe: [[13, 150], [14, 220]] },
    { cat: 'Makanan', name: 'Truffle Brioche Toast', price: 42_000, imageUrl: '/images/food-truffle-platter.webp', recipe: [[17, 2], [12, 15]] },
    { cat: 'Cemilan', name: 'Classic Espresso Tiramisu', price: 38_000, imageUrl: '/images/food-tiramisu.webp', recipe: [[15, 90], [0, 8]] },
    { cat: 'Cemilan', name: 'Truffle Parmesan Fries', price: 28_000, imageUrl: '/images/food-truffle-platter.webp', recipe: [[11, 180], [12, 12]] },
    { cat: 'Cemilan', name: 'Lounge Billiard Platter', price: 54_000, imageUrl: '/images/food-truffle-platter.webp', recipe: [[16, 220], [11, 150]] },
  ];

  const menuRows = menuDefs.map((m, i) => ({
    id: detUuid(4, i + 1),
    category: m.cat,
    name: m.name,
    price: m.price,
    taxCategory: 'fnb' as const,
    imageUrl: m.imageUrl,
    active: true,
  }));
  await db.insert(schema.menuItems).values(menuRows);

  const recipeLineRows: { id: string; menuItemId: string; ingredientId: string; qty: number }[] = [];
  const menuHppMap = new Map<string, number>();
  const menuRecipeMap = new Map<string, { ingredientId: string; qty: number }[]>();
  let rlSeq = 1;

  for (let i = 0; i < menuDefs.length; i++) {
    const def = menuDefs[i]!;
    const menuId = menuRows[i]!.id;
    const lines = def.recipe.map(([ingIdx, qty]) => {
      const ing = ingByIdx(ingIdx);
      recipeLineRows.push({
        id: detUuid(5, rlSeq++),
        menuItemId: menuId,
        ingredientId: ing.id,
        qty,
      });
      return { ingredientId: ing.id, qty, avgCostPer1000: ing.avgCostPer1000 };
    });
    menuHppMap.set(menuId, calculateRecipeHpp(lines));
    menuRecipeMap.set(menuId, lines.map((l) => ({ ingredientId: l.ingredientId, qty: l.qty })));
  }
  await db.insert(schema.recipeLines).values(recipeLineRows);

  // 6. Play Tables (8 tables: B1-B6 regular, VIP-1 & VIP-2 vip)
  const tableRows = [
    ...['B1', 'B2', 'B3', 'B4', 'B5', 'B6'].map((code, i) => ({
      id: detUuid(6, i + 1),
      code,
      type: 'regular' as const,
      taxCategory: 'hiburan' as const,
      relayId: `relay-b${i + 1}`,
      active: true,
    })),
    ...['VIP-1', 'VIP-2'].map((code, i) => ({
      id: detUuid(6, 7 + i),
      code,
      type: 'vip' as const,
      taxCategory: 'hiburan' as const,
      relayId: `relay-vip${i + 1}`,
      active: true,
    })),
  ];
  await db.insert(schema.playTables).values(tableRows);

  // 7. Rate Plans (6 plans)
  const ratePlanRows: RatePlan[] = [
    { id: detUuid(7, 1), name: 'Reguler Siang Hari Kerja', tableType: 'regular', dayType: 'weekday', startTime: '10:00', endTime: '18:00', pricePerHour: 45_000 },
    { id: detUuid(7, 2), name: 'Reguler Malam Hari Kerja', tableType: 'regular', dayType: 'weekday', startTime: '18:00', endTime: '02:00', pricePerHour: 60_000 },
    { id: detUuid(7, 3), name: 'Reguler Siang Akhir Pekan', tableType: 'regular', dayType: 'weekend', startTime: '10:00', endTime: '18:00', pricePerHour: 55_000 },
    { id: detUuid(7, 4), name: 'Reguler Malam Akhir Pekan', tableType: 'regular', dayType: 'weekend', startTime: '18:00', endTime: '02:00', pricePerHour: 65_000 },
    { id: detUuid(7, 5), name: 'VIP Hari Kerja', tableType: 'vip', dayType: 'weekday', startTime: '10:00', endTime: '02:00', pricePerHour: 85_000 },
    { id: detUuid(7, 6), name: 'VIP Akhir Pekan', tableType: 'vip', dayType: 'weekend', startTime: '10:00', endTime: '02:00', pricePerHour: 95_000 },
  ];
  await db.insert(schema.ratePlans).values(ratePlanRows);

  // 8. Generate 90 days of operational data
  const taxConfig: TaxConfig = {
    serviceChargeBps: 500,
    taxRatesBps: { fnb: 1000, hiburan: 1000, hiburan_khusus: 1500 },
  };
  const holidays = ['2026-08-17', '2026-12-25'];

  const shiftRows: (typeof schema.shifts.$inferInsert)[] = [];
  const orderRows: (typeof schema.orders.$inferInsert)[] = [];
  const orderItemRows: (typeof schema.orderItems.$inferInsert)[] = [];
  const paymentRows: (typeof schema.payments.$inferInsert)[] = [];
  const sessionRows: (typeof schema.tableSessions.$inferInsert)[] = [];
  const stockRows: (typeof schema.stockMovements.$inferInsert)[] = [];
  const logRows: (typeof schema.activityLogs.$inferInsert)[] = [];

  const runningStock = new Map<string, number>();
  let shiftSeq = 1;
  let orderSeq = 1;
  let itemSeq = 1;
  let paySeq = 1;
  let sesSeq = 1;
  let stkSeq = 1;
  let logSeq = 1;

  // End date: current operational day (06:00 WITA boundary) so demo data always lands on today
  // Dynamic operational end date anchored to WITA operational day (06:00 WITA = UTC+8 - 6h = UTC+2)
  // so demo data always lands on today regardless of host/Docker container timezone (V3-CRIT-01).
  const WITA_OFFSET_MS = 8 * 60 * 60 * 1000;
  const witaDate = (y: number, m: number, day: number, h = 0, min = 0) =>
    new Date(Date.UTC(y, m, day, h, min) - WITA_OFFSET_MS);

  const opNow = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const endDate = new Date(Date.UTC(opNow.getUTCFullYear(), opNow.getUTCMonth(), opNow.getUTCDate()));
  const startDate = new Date(endDate.getTime() - (days - 1) * 24 * 60 * 60 * 1000);

  // Initial opening stock purchase (large enough to keep balances healthy)
  const initialTime = witaDate(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate(), 8, 0);
  for (const ing of ingredientRows) {
    const qty = ing.baseUnit === 'pcs' ? 2000 : 120_000;
    runningStock.set(ing.id, qty);
    stockRows.push({
      id: detUuid(14, stkSeq++),
      ingredientId: ing.id,
      orderId: null,
      userId: userIds.manager,
      type: 'purchase',
      qty,
      unitCostPer1000: ing.avgCostPer1000,
      note: 'Pembelian stok awal outlet',
      createdAt: initialTime,
    });
  }

  const methods: PaymentMethod[] = ['cash', 'qris', 'debit', 'transfer'];
  const sessionSlots = [
    { startH: 11, startM: 0, durMin: 75 },
    { startH: 14, startM: 0, durMin: 90 },
    { startH: 16, startM: 30, durMin: 120 },
    { startH: 19, startM: 30, durMin: 105 },
    { startH: 22, startM: 0, durMin: 90 },
  ];

  for (let d = 0; d < days; d++) {
    const cur = new Date(startDate.getTime() + d * 24 * 60 * 60 * 1000);
    const cy = cur.getUTCFullYear();
    const cm = cur.getUTCMonth();
    const cd = cur.getUTCDate();
    const dow = cur.getUTCDay();
    const isWeekend = dow === 0 || dow === 6;
    const trendFactor = 0.82 + (d / Math.max(1, days - 1)) * 0.36;

    // 1 shift per day (10:00 - 02:00 next day WITA)
    const shiftId = detUuid(9, shiftSeq++);
    const cashierId = d % 2 === 0 ? userIds.cashier1 : userIds.cashier2;
    const openedAt = witaDate(cy, cm, cd, 10, 0);
    const closedAt = witaDate(cy, cm, cd + 1, 2, 10);
    let shiftCashApplied = 0;

    // A) Billiard table sessions (non-overlapping slots per table)
    for (const tb of tableRows) {
      for (const slot of sessionSlots) {
        const playProb = (isWeekend ? 0.52 : 0.34) * trendFactor;
        if (rand() > playProb) continue;

        const startedAt = witaDate(cy, cm, cd, slot.startH, slot.startM);
        const endedAt = new Date(startedAt.getTime() + slot.durMin * 60_000);
        const charge = calculateSessionCharge({
          tableType: tb.type,
          startedAt,
          endedAt,
          ratePlans: ratePlanRows,
          holidays,
        });

        const orderId = detUuid(10, orderSeq++);
        const sessionId = detUuid(13, sesSeq++);

        // 1-2 F&B items alongside table play
        const fnbCount = 1 + Math.floor(rand() * 2);
        const calcLines: { id: string; qty: number; unitPrice: number; taxCategory: 'fnb' | 'hiburan'; status: 'active' | 'void' }[] = [
          { id: sessionId, qty: 1, unitPrice: charge.totalAmount, taxCategory: 'hiburan', status: 'active' },
        ];

        for (let k = 0; k < fnbCount; k++) {
          const menu = pick(menuRows);
          const qty = 1 + Math.floor(rand() * 2);
          const oiId = detUuid(11, itemSeq++);
          const unitCost = menuHppMap.get(menu.id) ?? 0;
          orderItemRows.push({
            id: oiId,
            orderId,
            menuItemId: menu.id,
            nameSnapshot: menu.name,
            taxCategory: 'fnb',
            qty,
            unitPrice: menu.price,
            unitCost,
            status: 'active',
            voidReason: null,
          });
          calcLines.push({ id: oiId, qty, unitPrice: menu.price, taxCategory: 'fnb', status: 'active' });

          for (const rl of menuRecipeMap.get(menu.id) ?? []) {
            const deduct = -(rl.qty * qty);
            runningStock.set(rl.ingredientId, (runningStock.get(rl.ingredientId) ?? 0) + deduct);
            stockRows.push({
              id: detUuid(14, stkSeq++),
              ingredientId: rl.ingredientId,
              orderId,
              userId: cashierId,
              type: 'sale',
              qty: deduct,
              unitCostPer1000: null,
              note: null,
              createdAt: endedAt,
            });
          }
        }

        const hasDiscount = rand() < 0.08;
        const rawSub = calcLines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
        const discount = hasDiscount ? Math.min(10_000, rawSub) : 0;
        const totals = calculateOrderTotals(calcLines, discount, taxConfig);

        orderRows.push({
          id: orderId,
          shiftId,
          deviceId,
          type: 'table_play',
          dineInTable: tb.code,
          status: 'paid',
          subtotal: totals.subtotal,
          discount: totals.discount,
          discountReason: discount > 0 ? 'Promo Member Cue' : null,
          service: totals.service,
          tax: totals.tax,
          total: totals.total,
          taxBreakdown: totals.taxBreakdown,
          voidReason: null,
          voidedAt: null,
          voidedBy: null,
          receiptToken: randomBytes(18).toString('base64url'),
          createdAt: startedAt,
          paidAt: endedAt,
          syncedAt: endedAt,
        });

        sessionRows.push({
          id: sessionId,
          tableId: tb.id,
          orderId,
          taxCategory: 'hiburan',
          startedAt,
          endedAt,
          amount: charge.totalAmount,
          rateBreakdown: charge.rows,
        });

        const method = pick(methods);
        const tendered = method === 'cash' ? Math.ceil(totals.total / 50_000) * 50_000 : null;
        if (method === 'cash') shiftCashApplied += totals.total;
        paymentRows.push({
          id: detUuid(12, paySeq++),
          orderId,
          shiftId,
          method,
          amount: totals.total,
          tendered,
          reference: method === 'cash' ? null : `${method.toUpperCase()}-${paySeq}`,
          createdAt: endedAt,
        });
      }
    }

    // B) Regular Cafe Dine-in / Takeaway Orders
    const cafeOrdersToday = Math.round((isWeekend ? 26 : 16) * trendFactor);
    for (let o = 0; o < cafeOrdersToday; o++) {
      const hour = 10 + Math.floor(rand() * 14);
      const min = Math.floor(rand() * 60);
      const createdAt = witaDate(cy, cm, cd, hour, min);
      const orderId = detUuid(10, orderSeq++);
      const itemCount = 1 + Math.floor(rand() * 3);
      const calcLines: { id: string; qty: number; unitPrice: number; taxCategory: 'fnb'; status: 'active' | 'void' }[] = [];

      for (let k = 0; k < itemCount; k++) {
        const menu = pick(menuRows);
        const qty = 1 + Math.floor(rand() * 2);
        const isVoid = k > 0 && rand() < 0.04;
        const oiId = detUuid(11, itemSeq++);
        const unitCost = menuHppMap.get(menu.id) ?? 0;

        orderItemRows.push({
          id: oiId,
          orderId,
          menuItemId: menu.id,
          nameSnapshot: menu.name,
          taxCategory: 'fnb',
          qty,
          unitPrice: menu.price,
          unitCost,
          status: isVoid ? 'void' : 'active',
          voidReason: isVoid ? 'Salah input kasir' : null,
        });
        calcLines.push({
          id: oiId,
          qty,
          unitPrice: menu.price,
          taxCategory: 'fnb',
          status: isVoid ? 'void' : 'active',
        });

        if (!isVoid) {
          for (const rl of menuRecipeMap.get(menu.id) ?? []) {
            const deduct = -(rl.qty * qty);
            runningStock.set(rl.ingredientId, (runningStock.get(rl.ingredientId) ?? 0) + deduct);
            stockRows.push({
              id: detUuid(14, stkSeq++),
              ingredientId: rl.ingredientId,
              orderId,
              userId: cashierId,
              type: 'sale',
              qty: deduct,
              unitCostPer1000: null,
              note: null,
              createdAt,
            });
          }
        } else {
          logRows.push({
            id: detUuid(15, logSeq++),
            userId: cashierId,
            approverUserId: userIds.manager,
            action: 'order.item_void',
            entity: 'order_items',
            entityId: oiId,
            payload: { orderId, menu: menu.name, reason: 'Salah input kasir' },
            createdAt,
          });
        }
      }

      const totals = calculateOrderTotals(calcLines, 0, taxConfig);
      orderRows.push({
        id: orderId,
        shiftId,
        deviceId,
        type: rand() < 0.7 ? 'dine_in' : 'takeaway',
        dineInTable: rand() < 0.7 ? `M-0${1 + (o % 8)}` : null,
        status: 'paid',
        subtotal: totals.subtotal,
        discount: totals.discount,
        discountReason: null,
        service: totals.service,
        tax: totals.tax,
        total: totals.total,
        taxBreakdown: totals.taxBreakdown,
        voidReason: null,
        voidedAt: null,
        voidedBy: null,
        receiptToken: randomBytes(18).toString('base64url'),
        createdAt,
        paidAt: createdAt,
        syncedAt: createdAt,
      });

      const method = pick(methods);
      const tendered = method === 'cash' ? Math.ceil(totals.total / 50_000) * 50_000 : null;
      if (method === 'cash') shiftCashApplied += totals.total;
      paymentRows.push({
        id: detUuid(12, paySeq++),
        orderId,
        shiftId,
        method,
        amount: totals.total,
        tendered,
        reference: method === 'cash' ? null : `${method.toUpperCase()}-${paySeq}`,
        createdAt,
      });
    }

    // Weekly restock + occasional waste so final stock is always >= 0
    if (d > 0 && d % 7 === 0) {
      const restockTime = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate(), 9, 0);
      for (const ing of ingredientRows) {
        const currentBal = runningStock.get(ing.id) ?? 0;
        const target = ing.baseUnit === 'pcs' ? 1500 : 80_000;
        if (currentBal < target) {
          const buyQty = target - currentBal;
          runningStock.set(ing.id, currentBal + buyQty);
          stockRows.push({
            id: detUuid(14, stkSeq++),
            ingredientId: ing.id,
            orderId: null,
            userId: userIds.manager,
            type: 'purchase',
            qty: buyQty,
            unitCostPer1000: ing.avgCostPer1000,
            note: `Restock mingguan hari ke-${d}`,
            createdAt: restockTime,
          });
        }
      }
    }

    const openingCash = 500_000;
    const variance = d % 14 === 0 ? -5_000 : 0;
    shiftRows.push({
      id: shiftId,
      userId: cashierId,
      deviceId,
      openedAt,
      closedAt,
      openingCash,
      closingCash: openingCash + shiftCashApplied + variance,
      closeNote: variance !== 0 ? 'Selisih receh kembalian' : null,
    });
  }

  // Ensure every ingredient ends >= minStock with a final restock if needed
  for (const ing of ingredientRows) {
    const bal = runningStock.get(ing.id) ?? 0;
    if (bal < ing.minStock) {
      const topUp = ing.minStock - bal + 100;
      runningStock.set(ing.id, bal + topUp);
      stockRows.push({
        id: detUuid(14, stkSeq++),
        ingredientId: ing.id,
        orderId: null,
        userId: userIds.manager,
        type: 'purchase',
        qty: topUp,
        unitCostPer1000: ing.avgCostPer1000,
        note: 'Top-up penutup seed',
        createdAt: endDate,
      });
    }
  }

  await batchInsert((r) => db.insert(schema.shifts).values(r), shiftRows);
  await batchInsert((r) => db.insert(schema.orders).values(r), orderRows);
  await batchInsert((r) => db.insert(schema.orderItems).values(r), orderItemRows);
  await batchInsert((r) => db.insert(schema.payments).values(r), paymentRows);
  await batchInsert((r) => db.insert(schema.tableSessions).values(r), sessionRows);
  await batchInsert((r) => db.insert(schema.stockMovements).values(r), stockRows);
  await batchInsert((r) => db.insert(schema.activityLogs).values(r), logRows);

  return {
    menuCount: menuRows.length,
    ingredientCount: ingredientRows.length,
    tableCount: tableRows.length,
    ratePlanCount: ratePlanRows.length,
    userCount: 5,
    shiftCount: shiftRows.length,
    orderCount: orderRows.length,
    sessionCount: sessionRows.length,
    stockMovementCount: stockRows.length,
  };
}
