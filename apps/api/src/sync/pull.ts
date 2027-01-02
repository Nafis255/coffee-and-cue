import { and, asc, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import {
  devices,
  ingredients,
  menuItems,
  orderItems,
  orders,
  playTables,
  ratePlans,
  recipeLines,
  settings,
  shiftCashMovements,
  shifts,
  stockMovements,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { ALLOWED_SETTING_KEYS } from '../settings-helpers.js';
import type { AppDb, SyncPullOutput } from './types.js';

export async function handleSyncPull(
  db: AppDb,
  cursor: number,
  limit = 500,
  deviceId?: string
): Promise<SyncPullOutput> {
  const [menuRows, tableRows, rateRows, userRows, settingRows, activeSessions, openOrders] =
    await Promise.all([
      db
        .select()
        .from(menuItems)
        .where(gt(menuItems.version, cursor))
        .orderBy(asc(menuItems.version))
        .limit(limit),
      db
        .select()
        .from(playTables)
        .where(gt(playTables.version, cursor))
        .orderBy(asc(playTables.version))
        .limit(limit),
      db
        .select()
        .from(ratePlans)
        .where(gt(ratePlans.version, cursor))
        .orderBy(asc(ratePlans.version))
        .limit(limit),
      db
        .select({
          id: users.id,
          name: users.name,
          role: users.role,
          email: users.email,
          pinProofSalt: users.pinProofSalt,
          active: users.active,
          deactivatedAt: users.deactivatedAt,
          version: users.version,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(gt(users.version, cursor))
        .orderBy(asc(users.version))
        .limit(limit),
      db
        .select()
        .from(settings)
        .where(gt(settings.version, cursor))
        .orderBy(asc(settings.version))
        .limit(limit),
      db.select().from(tableSessions).where(isNull(tableSessions.endedAt)),
      db.select().from(orders).where(eq(orders.status, 'open')),
    ]);

  const saturatedMaxes: number[] = [];
  if (menuRows.length === limit) saturatedMaxes.push(menuRows[menuRows.length - 1]!.version);
  if (tableRows.length === limit) saturatedMaxes.push(tableRows[tableRows.length - 1]!.version);
  if (rateRows.length === limit) saturatedMaxes.push(rateRows[rateRows.length - 1]!.version);
  if (userRows.length === limit) saturatedMaxes.push(userRows[userRows.length - 1]!.version);
  if (settingRows.length === limit) {
    saturatedMaxes.push(settingRows[settingRows.length - 1]!.version);
  }

  const hasMore = saturatedMaxes.length > 0;
  let nextCursor = cursor;
  let outMenuRows = menuRows;
  let outTableRows = tableRows;
  let outRateRows = rateRows;
  let outUserRows = userRows;
  let outSettingRows = settingRows;

  if (hasMore) {
    // Use the minimum last version across all saturated tables so no table's rows
    // between pages are ever skipped when another table contains higher versions.
    const safeCutoff = Math.min(...saturatedMaxes);
    nextCursor = Math.max(cursor, safeCutoff);
    outMenuRows = menuRows.filter((r) => r.version <= safeCutoff);
    outTableRows = tableRows.filter((r) => r.version <= safeCutoff);
    outRateRows = rateRows.filter((r) => r.version <= safeCutoff);
    outUserRows = userRows.filter((r) => r.version <= safeCutoff);
    outSettingRows = settingRows.filter((r) => r.version <= safeCutoff);
  } else {
    for (const r of menuRows) if (r.version > nextCursor) nextCursor = r.version;
    for (const r of tableRows) if (r.version > nextCursor) nextCursor = r.version;
    for (const r of rateRows) if (r.version > nextCursor) nextCursor = r.version;
    for (const r of userRows) if (r.version > nextCursor) nextCursor = r.version;
    for (const r of settingRows) if (r.version > nextCursor) nextCursor = r.version;
  }

  const openOrderIds = openOrders.map((o) => o.id);
  const openOrderIdSet = new Set(openOrderIds);
  const extraSessionOrderIds = Array.from(
    new Set(activeSessions.map((s) => s.orderId).filter((id) => !openOrderIdSet.has(id)))
  );
  const allRelevantOrderIds = [...openOrderIds, ...extraSessionOrderIds];
  const [openOrderItemRows, openOrderSessionRows, extraSessionOrderRows] =
    allRelevantOrderIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(orderItems)
            .where(inArray(orderItems.orderId, allRelevantOrderIds)),
          db
            .select()
            .from(tableSessions)
            .where(inArray(tableSessions.orderId, allRelevantOrderIds))
            .orderBy(asc(tableSessions.startedAt)),
          extraSessionOrderIds.length > 0
            ? db.select().from(orders).where(inArray(orders.id, extraSessionOrderIds))
            : Promise.resolve([]),
        ])
      : [[], [], []];
  const itemsByOrderId = new Map<string, Array<typeof orderItems.$inferSelect>>();
  for (const it of openOrderItemRows) {
    const list = itemsByOrderId.get(it.orderId) ?? [];
    list.push(it);
    itemsByOrderId.set(it.orderId, list);
  }
  const sessionsByOrderId = new Map<string, Array<typeof tableSessions.$inferSelect>>();
  for (const sess of openOrderSessionRows) {
    const list = sessionsByOrderId.get(sess.orderId) ?? [];
    list.push(sess);
    sessionsByOrderId.set(sess.orderId, list);
  }

  let activeShiftPayload: SyncPullOutput['activeShift'] = null;
  let deviceLastSeq: number | undefined;
  if (deviceId) {
    const [deviceRow] = await db
      .select({ lastSeq: devices.lastSeq })
      .from(devices)
      .where(eq(devices.id, deviceId))
      .limit(1);
    if (deviceRow) {
      deviceLastSeq = deviceRow.lastSeq;
    }
    const [openShiftRow] = await db
      .select()
      .from(shifts)
      .where(and(eq(shifts.deviceId, deviceId), isNull(shifts.closedAt)))
      .orderBy(desc(shifts.openedAt))
      .limit(1);
    if (openShiftRow) {
      const [openerUser] = await db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(eq(users.id, openShiftRow.userId))
        .limit(1);
      const movementRows = await db
        .select()
        .from(shiftCashMovements)
        .where(
          and(eq(shiftCashMovements.shiftId, openShiftRow.id), isNull(shiftCashMovements.deletedAt))
        )
        .orderBy(asc(shiftCashMovements.createdAt));
      const moverIds = Array.from(new Set(movementRows.map((m) => m.userId)));
      const moverUsers =
        moverIds.length > 0
          ? await db
              .select({ id: users.id, name: users.name })
              .from(users)
              .where(inArray(users.id, moverIds))
          : [];
      const moverNameById = new Map(moverUsers.map((u) => [u.id, u.name]));

      activeShiftPayload = {
        id: openShiftRow.id,
        userId: openShiftRow.userId,
        userName: openerUser?.name ?? 'Kasir',
        openedAt:
          openShiftRow.openedAt instanceof Date
            ? openShiftRow.openedAt.toISOString()
            : String(openShiftRow.openedAt),
        openingCash: openShiftRow.openingCash,
        cashMovements: movementRows.map((m) => ({
          id: m.id,
          type: (m.type === 'out' ? 'out' : 'in') as 'in' | 'out',
          amount: m.amount,
          note: m.reason,
          userId: m.userId,
          userName: moverNameById.get(m.userId) ?? 'Kasir',
          createdAt:
            m.createdAt instanceof Date ? m.createdAt.toISOString() : String(m.createdAt),
        })),
      };
    }
  }

  // Lightweight menu stock availability summary for POS K3 non-blocking badges ('low' | 'out')
  const [activeIngredients, balanceRows, allRecipeLines] = await Promise.all([
    db
      .select({ id: ingredients.id, minStock: ingredients.minStock })
      .from(ingredients)
      .where(isNull(ingredients.deletedAt)),
    db
      .select({
        ingredientId: stockMovements.ingredientId,
        balance: sql<number>`COALESCE(SUM(${stockMovements.qty}), 0)`,
      })
      .from(stockMovements)
      .groupBy(stockMovements.ingredientId),
    db
      .select({
        menuItemId: recipeLines.menuItemId,
        ingredientId: recipeLines.ingredientId,
        qty: recipeLines.qty,
      })
      .from(recipeLines),
  ]);
  const balanceByIng = new Map<string, number>();
  for (const row of balanceRows) {
    balanceByIng.set(row.ingredientId, Number(row.balance ?? 0));
  }
  const minByIng = new Map<string, number>();
  for (const ing of activeIngredients) {
    minByIng.set(ing.id, ing.minStock);
  }
  const menuStockStatus: Record<string, 'low' | 'out'> = {};
  for (const rl of allRecipeLines) {
    if (!minByIng.has(rl.ingredientId)) continue;
    const balance = balanceByIng.get(rl.ingredientId) ?? 0;
    const minStock = minByIng.get(rl.ingredientId) ?? 0;
    if (balance < rl.qty) {
      menuStockStatus[rl.menuItemId] = 'out';
    } else if (balance <= minStock && menuStockStatus[rl.menuItemId] !== 'out') {
      menuStockStatus[rl.menuItemId] = 'low';
    }
  }

  return {
    serverTime: new Date().toISOString(),
    cursor,
    nextCursor,
    hasMore,
    ...(deviceLastSeq !== undefined ? { deviceLastSeq } : {}),
    changes: {
      menuItems: outMenuRows,
      playTables: outTableRows,
      ratePlans: outRateRows,
      users: outUserRows,
      settings: outSettingRows.filter((s) => ALLOWED_SETTING_KEYS.has(s.key)),
    },
    menuStockStatus,
    activeSessions,
    activeShift: activeShiftPayload,
    openOrders: openOrders.map((o) => ({
      ...o,
      items: itemsByOrderId.get(o.id) ?? [],
      sessions: sessionsByOrderId.get(o.id) ?? [],
    })),
    activeSessionOrders: extraSessionOrderRows.map((o) => ({
      ...o,
      items: itemsByOrderId.get(o.id) ?? [],
      sessions: sessionsByOrderId.get(o.id) ?? [],
    })),
  };
}
