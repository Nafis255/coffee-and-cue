import { randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { and, desc, eq, isNull, lt, or } from 'drizzle-orm';
import { activityLogs, ingredients, menuItems, recipeLines, stockMovements, users } from '@coffee-and-cue/db';
import { calculateWeightedAvgCost } from '@coffee-and-cue/shared';
import { ApiError } from '../../errors.js';
import {
  createIngredientSchema,
  getIngredientBalance,
  getIngredientBalancesMap,
  stockOpnameSchema,
  stockPurchaseBatchSchema,
  stockPurchaseSchema,
  stockWasteSchema,
  updateIngredientSchema,
  type AdminRouteContext,
} from './helpers.js';

export function registerAdminStockInventoryRoutes(app: Hono, ctx: AdminRouteContext): void {
  const { db, getNow, emitMasterChanged, requirePermission } = ctx;

  // ==================== INGREDIENTS & STOCK ====================

  app.get('/api/v1/ingredients', async (c) => {
    await requirePermission(c, 'admin:stock');
    const [rows, balances] = await Promise.all([
      db.select().from(ingredients).where(isNull(ingredients.deletedAt)),
      getIngredientBalancesMap(db),
    ]);

    return c.json({
      ingredients: rows.map((ing) => {
        const balance = balances.get(ing.id) ?? 0;
        return {
          ...ing,
          balance,
          isLowStock: balance <= ing.minStock,
        };
      }),
    });
  });

  app.post('/api/v1/ingredients', async (c) => {
    const actor = await requirePermission(c, 'admin:stock');
    const body = createIngredientSchema.parse(await c.req.json());
    const id = randomUUID();

    const [created] = await db
      .insert(ingredients)
      .values({
        id,
        name: body.name,
        baseUnit: body.baseUnit,
        avgCostPer1000: body.avgCostPer1000,
        minStock: body.minStock,
      })
      .returning();

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'ingredient.create',
      entity: 'ingredient',
      entityId: id,
      payload: body,
      createdAt: getNow(),
    });
    emitMasterChanged('ingredient', id);

    return c.json({ ingredient: { ...created, balance: 0, isLowStock: 0 <= body.minStock } }, 201);
  });

  app.patch('/api/v1/ingredients/:id', async (c) => {
    const actor = await requirePermission(c, 'admin:stock');
    const id = c.req.param('id');
    const body = updateIngredientSchema.parse(await c.req.json());

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(ingredients)
        .where(eq(ingredients.id, id))
        .for('update')
        .limit(1);
      if (!existing || existing.deletedAt) {
        throw new ApiError('NOT_FOUND', 404, 'Bahan tidak ditemukan');
      }

      if (body.baseUnit && body.baseUnit !== existing.baseUnit) {
        const [hasMovement] = await tx
          .select({ id: stockMovements.id })
          .from(stockMovements)
          .where(eq(stockMovements.ingredientId, id))
          .limit(1);
        if (hasMovement) {
          throw new ApiError(
            'INVALID_TRANSITION',
            422,
            'Satuan dasar tidak dapat diubah setelah bahan memiliki pergerakan stok'
          );
        }
      }

      const [row] = await tx
        .update(ingredients)
        .set(body)
        .where(eq(ingredients.id, id))
        .returning();

      await tx.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'ingredient.update',
        entity: 'ingredient',
        entityId: id,
        payload: {
          name: row?.name ?? existing.name,
          ...body,
          ...(body.avgCostPer1000 !== undefined && body.avgCostPer1000 !== existing.avgCostPer1000
            ? { previousAvgCostPer1000: existing.avgCostPer1000 }
            : {}),
        },
        createdAt: getNow(),
      });
      return row;
    });
    emitMasterChanged('ingredient', id);

    return c.json({ ingredient: updated });
  });

  app.delete('/api/v1/ingredients/:id', async (c) => {
    const actor = await requirePermission(c, 'admin:stock');
    const id = c.req.param('id');
    const [existing] = await db.select().from(ingredients).where(eq(ingredients.id, id)).limit(1);
    if (!existing || existing.deletedAt) {
      throw new ApiError('NOT_FOUND', 404, 'Bahan tidak ditemukan');
    }

    const usedByMenus = await db
      .select({ menuId: menuItems.id, menuName: menuItems.name })
      .from(recipeLines)
      .innerJoin(menuItems, eq(recipeLines.menuItemId, menuItems.id))
      .where(and(eq(recipeLines.ingredientId, id), isNull(menuItems.deletedAt)))
      .limit(5);

    if (usedByMenus.length > 0) {
      const names = usedByMenus.map((m) => m.menuName).join(', ');
      throw new ApiError(
        'INVALID_TRANSITION',
        409,
        `Bahan tidak dapat dihapus karena masih dipakai pada resep menu aktif: ${names}`,
        { menuItems: usedByMenus }
      );
    }

    const now = getNow();
    await db.update(ingredients).set({ deletedAt: now }).where(eq(ingredients.id, id));
    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'ingredient.delete',
      entity: 'ingredient',
      entityId: id,
      payload: { name: existing.name },
      createdAt: now,
    });
    emitMasterChanged('ingredient', id);

    return c.json({ id, deletedAt: now.toISOString() });
  });

  app.get('/api/v1/stock/balances', async (c) => {
    await requirePermission(c, 'admin:stock');
    const [rows, balances] = await Promise.all([
      db.select().from(ingredients).where(isNull(ingredients.deletedAt)),
      getIngredientBalancesMap(db),
    ]);

    return c.json({
      balances: rows.map((ing) => {
        const balance = balances.get(ing.id) ?? 0;
        return {
          ingredientId: ing.id,
          name: ing.name,
          baseUnit: ing.baseUnit,
          balance,
          minStock: ing.minStock,
          avgCostPer1000: ing.avgCostPer1000,
          isLowStock: balance <= ing.minStock,
        };
      }),
    });
  });

  app.get('/api/v1/stock/movements', async (c) => {
    await requirePermission(c, 'admin:stock');
    const ingredientId = c.req.query('ingredientId');
    const typeFilter = c.req.query('type');
    const cursor = c.req.query('cursor');
    const rawLimit = Number(c.req.query('limit') ?? '50');
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 50;

    const conditions = [];
    if (ingredientId) {
      conditions.push(eq(stockMovements.ingredientId, ingredientId));
    }
    if (
      typeFilter &&
      ['purchase', 'sale', 'void_return', 'waste', 'adjustment'].includes(typeFilter)
    ) {
      conditions.push(
        eq(
          stockMovements.type,
          typeFilter as 'purchase' | 'sale' | 'void_return' | 'waste' | 'adjustment'
        )
      );
    }
    if (cursor) {
      const sepIdx = cursor.indexOf('|');
      const isoPart = sepIdx >= 0 ? cursor.slice(0, sepIdx) : cursor;
      const idPart = sepIdx >= 0 ? cursor.slice(sepIdx + 1) : null;
      const cursorDate = new Date(isoPart);
      if (
        Number.isNaN(cursorDate.getTime()) ||
        (idPart !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idPart))
      ) {
        throw new ApiError('VALIDATION_FAILED', 400, 'Cursor kartu stok tidak valid');
      }
      if (idPart) {
        conditions.push(
          or(
            lt(stockMovements.createdAt, cursorDate),
            and(eq(stockMovements.createdAt, cursorDate), lt(stockMovements.id, idPart))
          )!
        );
      } else {
        conditions.push(lt(stockMovements.createdAt, cursorDate));
      }
    }

    const baseQuery = db
      .select({
        id: stockMovements.id,
        ingredientId: stockMovements.ingredientId,
        ingredientName: ingredients.name,
        baseUnit: ingredients.baseUnit,
        orderId: stockMovements.orderId,
        userId: stockMovements.userId,
        userName: users.name,
        type: stockMovements.type,
        qty: stockMovements.qty,
        unitCostPer1000: stockMovements.unitCostPer1000,
        note: stockMovements.note,
        createdAt: stockMovements.createdAt,
      })
      .from(stockMovements)
      .innerJoin(ingredients, eq(stockMovements.ingredientId, ingredients.id))
      .leftJoin(users, eq(stockMovements.userId, users.id));

    const rawRows =
      conditions.length > 0
        ? await baseQuery
            .where(and(...conditions))
            .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
            .limit(limit + 1)
        : await baseQuery
            .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
            .limit(limit + 1);

    const hasMore = rawRows.length > limit;
    const movements = rawRows.slice(0, limit);
    const last = movements[movements.length - 1];
    const nextCursor = hasMore && last ? `${last.createdAt.toISOString()}|${last.id}` : null;

    return c.json({ movements, nextCursor, hasMore });
  });

  app.post('/api/v1/stock/purchases', async (c) => {
    const actor = await requirePermission(c, 'admin:stock');
    const body = stockPurchaseSchema.parse(await c.req.json());

    const now = getNow();
    const movementId = randomUUID();

    const outcome = await db.transaction(async (tx) => {
      const [ing] = await tx
        .select()
        .from(ingredients)
        .where(eq(ingredients.id, body.ingredientId))
        .for('update')
        .limit(1);
      if (!ing || ing.deletedAt) {
        throw new ApiError('NOT_FOUND', 404, 'Bahan tidak ditemukan');
      }

      const currentBalance = await getIngredientBalance(tx, ing.id);
      const purchaseCostPer1000 = Math.round((body.totalCost * 1000) / body.qty);
      const newAvgCostPer1000 = calculateWeightedAvgCost(
        currentBalance,
        ing.avgCostPer1000,
        body.qty,
        purchaseCostPer1000
      );

      await tx.insert(stockMovements).values({
        id: movementId,
        ingredientId: ing.id,
        userId: actor.id,
        type: 'purchase',
        qty: body.qty,
        unitCostPer1000: purchaseCostPer1000,
        note: body.note ?? 'Pembelian bahan',
        createdAt: now,
      });

      await tx
        .update(ingredients)
        .set({ avgCostPer1000: newAvgCostPer1000 })
        .where(eq(ingredients.id, ing.id));

      await tx.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'stock.purchase',
        entity: 'ingredient',
        entityId: ing.id,
        payload: {
          name: ing.name,
          movementId,
          qty: body.qty,
          totalCost: body.totalCost,
          previousAvgCostPer1000: ing.avgCostPer1000,
          newAvgCostPer1000,
        },
        createdAt: now,
      });

      return {
        movementId,
        ingredientId: ing.id,
        previousBalance: currentBalance,
        newBalance: currentBalance + body.qty,
        previousAvgCostPer1000: ing.avgCostPer1000,
        newAvgCostPer1000,
      };
    });

    emitMasterChanged('stock', outcome.ingredientId);
    return c.json(outcome, 201);
  });

  app.post('/api/v1/stock/purchases/batch', async (c) => {
    const actor = await requirePermission(c, 'admin:stock');
    const rawBody = (await c.req.json()) as { items?: unknown };
    if (Array.isArray(rawBody?.items) && rawBody.items.length > 100) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Maksimal 100 bahan per nota pembelian');
    }
    const body = stockPurchaseBatchSchema.parse(rawBody);
    const now = getNow();
    const sortedItems = [...body.items].sort((a, b) => a.ingredientId.localeCompare(b.ingredientId));

    const results = await db.transaction(async (tx) => {
      const out: Array<{
        movementId: string;
        ingredientId: string;
        ingredientName: string;
        previousBalance: number;
        newBalance: number;
        previousAvgCostPer1000: number;
        newAvgCostPer1000: number;
        totalCost: number;
      }> = [];

      for (const item of sortedItems) {
        const [ing] = await tx
          .select()
          .from(ingredients)
          .where(eq(ingredients.id, item.ingredientId))
          .for('update')
          .limit(1);
        if (!ing || ing.deletedAt) {
          throw new ApiError('NOT_FOUND', 404, 'Bahan tidak ditemukan');
        }

        const currentBalance = await getIngredientBalance(tx, ing.id);
        const purchaseCostPer1000 = Math.round((item.totalCost * 1000) / item.qty);
        const newAvgCostPer1000 = calculateWeightedAvgCost(
          currentBalance,
          ing.avgCostPer1000,
          item.qty,
          purchaseCostPer1000
        );
        const movementId = randomUUID();
        const itemNote = item.note?.trim() || body.note?.trim() || 'Pembelian bahan';

        await tx.insert(stockMovements).values({
          id: movementId,
          ingredientId: ing.id,
          userId: actor.id,
          type: 'purchase',
          qty: item.qty,
          unitCostPer1000: purchaseCostPer1000,
          note: itemNote,
          createdAt: now,
        });

        await tx
          .update(ingredients)
          .set({ avgCostPer1000: newAvgCostPer1000 })
          .where(eq(ingredients.id, ing.id));

        await tx.insert(activityLogs).values({
          id: randomUUID(),
          userId: actor.id,
          action: 'stock.purchase',
          entity: 'ingredient',
          entityId: ing.id,
          payload: {
            name: ing.name,
            movementId,
            qty: item.qty,
            totalCost: item.totalCost,
            previousAvgCostPer1000: ing.avgCostPer1000,
            newAvgCostPer1000,
            note: itemNote,
          },
          createdAt: now,
        });

        out.push({
          movementId,
          ingredientId: ing.id,
          ingredientName: ing.name,
          previousBalance: currentBalance,
          newBalance: currentBalance + item.qty,
          previousAvgCostPer1000: ing.avgCostPer1000,
          newAvgCostPer1000,
          totalCost: item.totalCost,
        });
      }
      return out;
    });

    emitMasterChanged('stock', 'batch_purchase');
    const totalInvoiceCost = results.reduce((sum, r) => sum + r.totalCost, 0);
    return c.json({ items: results, totalInvoiceCost }, 201);
  });

  app.post('/api/v1/stock/waste', async (c) => {
    const actor = await requirePermission(c, 'admin:stock');
    const body = stockWasteSchema.parse(await c.req.json());

    const now = getNow();
    const movementId = randomUUID();

    const outcome = await db.transaction(async (tx) => {
      const [ing] = await tx
        .select()
        .from(ingredients)
        .where(eq(ingredients.id, body.ingredientId))
        .for('update')
        .limit(1);
      if (!ing || ing.deletedAt) {
        throw new ApiError('NOT_FOUND', 404, 'Bahan tidak ditemukan');
      }

      const currentBalance = await getIngredientBalance(tx, ing.id);

      await tx.insert(stockMovements).values({
        id: movementId,
        ingredientId: ing.id,
        userId: actor.id,
        type: 'waste',
        qty: -body.qty,
        unitCostPer1000: ing.avgCostPer1000,
        note: body.note,
        createdAt: now,
      });

      await tx.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'stock.waste',
        entity: 'ingredient',
        entityId: ing.id,
        payload: { name: ing.name, movementId, qty: body.qty, note: body.note },
        createdAt: now,
      });

      return {
        movementId,
        ingredientId: ing.id,
        previousBalance: currentBalance,
        newBalance: currentBalance - body.qty,
      };
    });

    emitMasterChanged('stock', outcome.ingredientId);
    return c.json(outcome, 201);
  });

  app.post('/api/v1/stock/opname', async (c) => {
    const actor = await requirePermission(c, 'admin:stock');
    const rawOpname = (await c.req.json()) as { counts?: unknown };
    if (Array.isArray(rawOpname?.counts) && rawOpname.counts.length > 500) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Maksimal 500 bahan per batch stok opname');
    }
    const body = stockOpnameSchema.parse(rawOpname);
    const entries = (
      'counts' in body
        ? body.counts.map((item) => ({ ingredientId: item.ingredientId, countedQty: item.physicalQty }))
        : [{ ingredientId: body.ingredientId, countedQty: body.countedQty }]
    ).sort((a, b) => a.ingredientId.localeCompare(b.ingredientId));

    const now = getNow();

    const results = await db.transaction(async (tx) => {
      const out: Array<{
        movementId: string | null;
        ingredientId: string;
        previousBalance: number;
        countedQty: number;
        delta: number;
      }> = [];

      for (const entry of entries) {
        const [ing] = await tx
          .select()
          .from(ingredients)
          .where(eq(ingredients.id, entry.ingredientId))
          .for('update')
          .limit(1);
        if (!ing || ing.deletedAt) {
          throw new ApiError('NOT_FOUND', 404, 'Bahan tidak ditemukan');
        }
        const currentBalance = await getIngredientBalance(tx, ing.id);
        const delta = entry.countedQty - currentBalance;
        const movementId = randomUUID();

        if (delta !== 0) {
          await tx.insert(stockMovements).values({
            id: movementId,
            ingredientId: ing.id,
            userId: actor.id,
            type: 'adjustment',
            qty: delta,
            unitCostPer1000: ing.avgCostPer1000,
            note: body.note ?? 'Stok opname fisik',
            createdAt: now,
          });
        }

        const actualMovementId = delta !== 0 ? movementId : null;
        await tx.insert(activityLogs).values({
          id: randomUUID(),
          userId: actor.id,
          action: 'stock.opname',
          entity: 'ingredient',
          entityId: ing.id,
          payload: {
            name: ing.name,
            movementId: actualMovementId,
            previousBalance: currentBalance,
            countedQty: entry.countedQty,
            delta,
          },
          createdAt: now,
        });

        out.push({
          movementId: actualMovementId,
          ingredientId: ing.id,
          previousBalance: currentBalance,
          countedQty: entry.countedQty,
          delta,
        });
      }

      return out;
    });

    emitMasterChanged('stock', 'opname');
    if ('counts' in body) {
      return c.json({ adjustments: results }, 201);
    }
    return c.json(results[0]!, 201);
  });
}
