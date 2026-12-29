import { randomBytes, randomUUID } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { and, desc, eq, gte, isNull, lt, or, sql } from 'drizzle-orm';
import {
  activityLogs,
  devices,
  ingredients,
  menuItems,
  recipeLines,
  settings,
  stockMovements,
  syncMutations,
  users,
} from '@coffee-and-cue/db';
import {
  calculateMarginPercent,
  calculateRecipeHpp,
  calculateWeightedAvgCost,
  can,
  parseAndValidateEmvQris,
  type PermissionAction,
} from '@coffee-and-cue/shared';
import { ApiError } from '../errors.js';
import { hashSecretScrypt } from '../crypto.js';
import { nextMasterVersion, type AppDb } from '../sync-engine.js';
import { ALLOWED_SETTING_KEYS } from '../settings-helpers.js';
import type { RealtimeEventBus } from '../realtime.js';

export interface AdminRoutesDeps {
  db: AppDb;
  requireAdminAuth: (c: Context) => Promise<typeof users.$inferSelect>;
  getNow: () => Date;
  realtimeBus?: RealtimeEventBus;
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;

function isSafeImageUrl(raw: string): boolean {
  if (raw.startsWith('/images/') && !raw.includes('..')) {
    return true;
  }
  if (SAFE_DATA_IMAGE_RE.test(raw)) {
    return true;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const safeImageUrlSchema = z
  .string()
  .trim()
  .max(500_000)
  .refine((val) => val === '' || isSafeImageUrl(val), {
    message: 'Format URL gambar tidak diizinkan (gunakan /images/, https://, atau data JPEG/PNG/WebP)',
  })
  .nullable()
  .optional();

const createMenuSchema = z.object({
  category: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(120),
  price: z.number().int().min(0),
  taxCategory: z.enum(['fnb', 'hiburan', 'hiburan_khusus']).default('fnb'),
  imageUrl: safeImageUrlSchema,
  active: z.boolean().default(true),
});

const updateMenuSchema = createMenuSchema.partial().extend({
  version: z.number().int().positive().optional(),
});

const recipePutSchema = z.object({
  lines: z
    .array(
      z.object({
        ingredientId: z.string().uuid(),
        qty: z.number().positive(),
      })
    )
    .max(200),
});

const createIngredientSchema = z.object({
  name: z.string().trim().min(1).max(120),
  baseUnit: z.string().trim().min(1).max(20),
  avgCostPer1000: z.number().int().min(0).default(0),
  minStock: z.number().min(0).default(0),
});

const updateIngredientSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  baseUnit: z.string().trim().min(1).max(20).optional(),
  minStock: z.number().min(0).optional(),
});

const stockPurchaseSchema = z.object({
  ingredientId: z.string().uuid(),
  qty: z.number().positive(),
  totalCost: z.number().int().min(0),
  note: z.string().trim().max(240).optional(),
});

const stockWasteSchema = z.object({
  ingredientId: z.string().uuid(),
  qty: z.number().positive(),
  note: z.string().trim().min(1, 'Alasan waste wajib diisi').max(240),
});

const stockOpnameSingleSchema = z.object({
  ingredientId: z.string().uuid(),
  countedQty: z.number().min(0),
  note: z.string().trim().max(240).optional(),
});

const stockOpnameBatchSchema = z.object({
  counts: z
    .array(
      z.object({
        ingredientId: z.string().uuid(),
        physicalQty: z.number().min(0),
      })
    )
    .min(1)
    .max(500),
  note: z.string().trim().max(240).optional(),
});

const stockOpnameSchema = z.union([stockOpnameSingleSchema, stockOpnameBatchSchema]);

const createUserSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    role: z.enum(['owner', 'manager', 'cashier', 'kitchen']),
    email: z.string().email().optional(),
    password: z.string().min(8).max(128).optional(),
    pin: z.string().regex(/^\d{4,6}$/, 'PIN harus 4 sampai 6 digit angka').optional(),
  })
  .superRefine((val, ctx) => {
    if ((val.role === 'owner' || val.role === 'manager') && !val.email) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Email wajib diisi untuk peran Pemilik atau Manajer',
      });
    }
  });

const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  role: z.enum(['owner', 'manager', 'cashier', 'kitchen']).optional(),
  email: z.string().email().nullable().optional(),
  password: z.string().min(8).max(128).optional(),
  active: z.boolean().optional(),
  pin: z.string().regex(/^\d{4,6}$/).optional(),
  version: z.number().int().positive().optional(),
});

const putSettingsSchema = z.object({
  key: z.string().trim().min(1).max(80),
  value: z.unknown(),
});

async function getIngredientBalancesMap(db: AppDb): Promise<Map<string, number>> {
  const rows = await db
    .select({
      ingredientId: stockMovements.ingredientId,
      balance: sql<number>`COALESCE(SUM(${stockMovements.qty}), 0)::double precision`,
    })
    .from(stockMovements)
    .groupBy(stockMovements.ingredientId);

  return new Map(rows.map((r) => [r.ingredientId, Number(r.balance ?? 0)]));
}

async function getIngredientBalance(db: AppDb, ingredientId: string): Promise<number> {
  const [row] = await db
    .select({
      balance: sql<number>`COALESCE(SUM(${stockMovements.qty}), 0)::double precision`,
    })
    .from(stockMovements)
    .where(eq(stockMovements.ingredientId, ingredientId));
  return Number(row?.balance ?? 0);
}

export function registerAdminStockRoutes(app: Hono, deps: AdminRoutesDeps): void {
  const { db, requireAdminAuth, getNow, realtimeBus } = deps;
  const emitMasterChanged = (entity: string, entityId: string) => {
    realtimeBus?.publish('master.changed', { entity, entityId });
  };

  async function requirePermission(c: Context, perm: PermissionAction) {
    const actor = await requireAdminAuth(c);
    if (!can(actor.role, perm)) {
      throw new ApiError('FORBIDDEN', 403, `Peran ${actor.role} tidak memiliki izin ${perm}`);
    }
    return actor;
  }

  // ==================== MENU ITEMS & RECIPES ====================

  app.get('/api/v1/menu-items', async (c) => {
    await requirePermission(c, 'admin:menu_recipe');
    const [menus, allRecipes, allIngs] = await Promise.all([
      db.select().from(menuItems).where(isNull(menuItems.deletedAt)),
      db.select().from(recipeLines),
      db.select().from(ingredients),
    ]);

    const ingMap = new Map(allIngs.map((i) => [i.id, i]));
    const recipesByMenu = new Map<string, Array<{ ingredientId: string; ingredientName: string; baseUnit: string; qty: number; avgCostPer1000: number }>>();

    for (const rl of allRecipes) {
      const ing = ingMap.get(rl.ingredientId);
      if (!ing) continue;
      const list = recipesByMenu.get(rl.menuItemId) ?? [];
      list.push({
        ingredientId: rl.ingredientId,
        ingredientName: ing.name,
        baseUnit: ing.baseUnit,
        qty: rl.qty,
        avgCostPer1000: ing.avgCostPer1000,
      });
      recipesByMenu.set(rl.menuItemId, list);
    }

    return c.json({
      menuItems: menus.map((m) => {
        const lines = recipesByMenu.get(m.id) ?? [];
        const hpp = calculateRecipeHpp(lines);
        const marginPercent = Number(calculateMarginPercent(m.price, hpp).toFixed(2));
        return {
          ...m,
          hpp,
          marginPercent,
          recipeLines: lines,
        };
      }),
    });
  });

  app.post('/api/v1/menu-items', async (c) => {
    const actor = await requirePermission(c, 'admin:menu_recipe');
    const body = createMenuSchema.parse(await c.req.json());
    const id = randomUUID();
    const version = await nextMasterVersion(db);

    const [created] = await db
      .insert(menuItems)
      .values({
        id,
        category: body.category,
        name: body.name,
        price: body.price,
        taxCategory: body.taxCategory,
        imageUrl: body.imageUrl || null,
        active: body.active,
        version,
      })
      .returning();

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'menu.create',
      entity: 'menu_item',
      entityId: id,
      payload: { ...body, imageUrl: body.imageUrl ? '[image]' : null },
      createdAt: getNow(),
    });
    emitMasterChanged('menu_item', id);

    return c.json({ menuItem: { ...created, hpp: 0, marginPercent: 100 } }, 201);
  });

  app.patch('/api/v1/menu-items/:id', async (c) => {
    const actor = await requirePermission(c, 'admin:menu_recipe');
    const id = c.req.param('id');
    const body = updateMenuSchema.parse(await c.req.json());

    const [existing] = await db.select().from(menuItems).where(eq(menuItems.id, id)).limit(1);
    if (!existing || existing.deletedAt) {
      throw new ApiError('NOT_FOUND', 404, 'Menu tidak ditemukan');
    }
    if (body.version !== undefined && body.version !== existing.version) {
      throw new ApiError('VERSION_CONFLICT', 409, 'Menu telah diubah oleh sesi lain. Muat ulang terlebih dahulu.');
    }

    const { version: _clientVersion, ...fields } = body;
    const version = await nextMasterVersion(db);
    const [updated] = await db
      .update(menuItems)
      .set({
        ...fields,
        ...(fields.imageUrl !== undefined ? { imageUrl: fields.imageUrl || null } : {}),
        version,
      })
      .where(eq(menuItems.id, id))
      .returning();

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'menu.update',
      entity: 'menu_item',
      entityId: id,
      payload: { ...body, ...(body.imageUrl !== undefined ? { imageUrl: body.imageUrl ? '[image]' : null } : {}) },
      createdAt: getNow(),
    });
    emitMasterChanged('menu_item', id);

    return c.json({ menuItem: updated });
  });

  app.delete('/api/v1/menu-items/:id', async (c) => {
    const actor = await requirePermission(c, 'admin:menu_recipe');
    const id = c.req.param('id');
    const [existing] = await db.select().from(menuItems).where(eq(menuItems.id, id)).limit(1);
    if (!existing || existing.deletedAt) {
      throw new ApiError('NOT_FOUND', 404, 'Menu tidak ditemukan');
    }

    const now = getNow();
    const version = await nextMasterVersion(db);
    await db
      .update(menuItems)
      .set({ deletedAt: now, active: false, version })
      .where(eq(menuItems.id, id));

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'menu.delete',
      entity: 'menu_item',
      entityId: id,
      payload: { name: existing.name },
      createdAt: now,
    });
    emitMasterChanged('menu_item', id);

    return c.json({ id, deletedAt: now.toISOString() });
  });

  app.post('/api/v1/menu-items/:id/restore', async (c) => {
    const actor = await requirePermission(c, 'admin:menu_recipe');
    const id = c.req.param('id');
    const [existing] = await db.select().from(menuItems).where(eq(menuItems.id, id)).limit(1);
    if (!existing) {
      throw new ApiError('NOT_FOUND', 404, 'Menu tidak ditemukan');
    }

    const version = await nextMasterVersion(db);
    const [restored] = await db
      .update(menuItems)
      .set({ deletedAt: null, active: true, version })
      .where(eq(menuItems.id, id))
      .returning();

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'menu.restore',
      entity: 'menu_item',
      entityId: id,
      payload: { name: existing.name },
      createdAt: getNow(),
    });
    emitMasterChanged('menu_item', id);

    return c.json({ menuItem: restored });
  });

  app.get('/api/v1/menu-items/:id/recipe', async (c) => {
    await requirePermission(c, 'admin:menu_recipe');
    const id = c.req.param('id');
    const [menu] = await db.select().from(menuItems).where(eq(menuItems.id, id)).limit(1);
    if (!menu || menu.deletedAt) {
      throw new ApiError('NOT_FOUND', 404, 'Menu tidak ditemukan');
    }

    const lines = await db
      .select({
        id: recipeLines.id,
        ingredientId: recipeLines.ingredientId,
        qty: recipeLines.qty,
        ingredientName: ingredients.name,
        baseUnit: ingredients.baseUnit,
        avgCostPer1000: ingredients.avgCostPer1000,
      })
      .from(recipeLines)
      .innerJoin(ingredients, eq(recipeLines.ingredientId, ingredients.id))
      .where(eq(recipeLines.menuItemId, id));

    const hpp = calculateRecipeHpp(lines);
    const marginPercent = Number(calculateMarginPercent(menu.price, hpp).toFixed(2));

    return c.json({
      menuItemId: id,
      menuName: menu.name,
      price: menu.price,
      hpp,
      marginPercent,
      lines: lines.map((l) => ({
        ...l,
        lineCost: Math.round((l.qty * l.avgCostPer1000) / 1000),
      })),
    });
  });

  app.put('/api/v1/menu-items/:id/recipe', async (c) => {
    const actor = await requirePermission(c, 'admin:menu_recipe');
    const id = c.req.param('id');
    const rawRecipe = (await c.req.json()) as { lines?: unknown };
    if (Array.isArray(rawRecipe?.lines) && rawRecipe.lines.length > 200) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Maksimal 200 baris bahan per resep');
    }
    const body = recipePutSchema.parse(rawRecipe);

    const [menu] = await db.select().from(menuItems).where(eq(menuItems.id, id)).limit(1);
    if (!menu || menu.deletedAt) {
      throw new ApiError('NOT_FOUND', 404, 'Menu tidak ditemukan');
    }

    await db.transaction(async (tx) => {
      await tx.delete(recipeLines).where(eq(recipeLines.menuItemId, id));
      if (body.lines.length > 0) {
        await tx.insert(recipeLines).values(
          body.lines.map((l) => ({
            id: randomUUID(),
            menuItemId: id,
            ingredientId: l.ingredientId,
            qty: l.qty,
          }))
        );
      }
      await tx.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'recipe.update',
        entity: 'menu_item',
        entityId: id,
        payload: { lineCount: body.lines.length },
        createdAt: getNow(),
      });
    });

    const lines = await db
      .select({
        qty: recipeLines.qty,
        avgCostPer1000: ingredients.avgCostPer1000,
      })
      .from(recipeLines)
      .innerJoin(ingredients, eq(recipeLines.ingredientId, ingredients.id))
      .where(eq(recipeLines.menuItemId, id));

    const hpp = calculateRecipeHpp(lines);
    const marginPercent = Number(calculateMarginPercent(menu.price, hpp).toFixed(2));
    return c.json({ menuItemId: id, hpp, marginPercent, lineCount: body.lines.length });
  });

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

    return c.json({ ingredient: { ...created, balance: 0, isLowStock: 0 <= body.minStock } }, 201);
  });

  app.patch('/api/v1/ingredients/:id', async (c) => {
    const actor = await requirePermission(c, 'admin:stock');
    const id = c.req.param('id');
    const body = updateIngredientSchema.parse(await c.req.json());

    const [existing] = await db.select().from(ingredients).where(eq(ingredients.id, id)).limit(1);
    if (!existing || existing.deletedAt) {
      throw new ApiError('NOT_FOUND', 404, 'Bahan tidak ditemukan');
    }

    if (body.baseUnit && body.baseUnit !== existing.baseUnit) {
      const [hasMovement] = await db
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

    const [updated] = await db
      .update(ingredients)
      .set(body)
      .where(eq(ingredients.id, id))
      .returning();

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'ingredient.update',
      entity: 'ingredient',
      entityId: id,
      payload: body,
      createdAt: getNow(),
    });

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
    const cursor = c.req.query('cursor');
    const rawLimit = Number(c.req.query('limit') ?? '50');
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 50;

    const conditions = [];
    if (ingredientId) {
      conditions.push(eq(stockMovements.ingredientId, ingredientId));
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

    return c.json(outcome, 201);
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
        payload: { movementId, qty: body.qty, note: body.note },
        createdAt: now,
      });

      return {
        movementId,
        ingredientId: ing.id,
        previousBalance: currentBalance,
        newBalance: currentBalance - body.qty,
      };
    });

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

    if ('counts' in body) {
      return c.json({ adjustments: results }, 201);
    }
    return c.json(results[0]!, 201);
  });

  // ==================== USERS, SETTINGS & DEVICES ====================

  app.get('/api/v1/users', async (c) => {
    await requirePermission(c, 'admin:users_settings');
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        role: users.role,
        email: users.email,
        active: users.active,
        deactivatedAt: users.deactivatedAt,
        version: users.version,
        createdAt: users.createdAt,
      })
      .from(users);
    return c.json({ users: rows });
  });

  app.post('/api/v1/users', async (c) => {
    const actor = await requirePermission(c, 'admin:users_settings');
    const body = createUserSchema.parse(await c.req.json());
    const id = randomUUID();
    const salt = randomBytes(8).toString('hex');
    const proofKey = randomBytes(24).toString('hex');
    const pinVerifier = body.pin ? hashSecretScrypt(body.pin, salt) : null;
    const passwordHash = body.password ? hashSecretScrypt(body.password) : null;
    const version = await nextMasterVersion(db);

    const [created] = await db
      .insert(users)
      .values({
        id,
        name: body.name,
        role: body.role,
        email: body.email ?? null,
        passwordHash,
        pinProofSalt: salt,
        pinProofKey: proofKey,
        pinVerifier,
        active: true,
        version,
      })
      .returning({
        id: users.id,
        name: users.name,
        role: users.role,
        email: users.email,
        active: users.active,
        version: users.version,
      });

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'user.create',
      entity: 'user',
      entityId: id,
      payload: { name: body.name, role: body.role },
      createdAt: getNow(),
    });
    emitMasterChanged('user', id);

    return c.json({ user: created }, 201);
  });

  app.patch('/api/v1/users/:id', async (c) => {
    const actor = await requirePermission(c, 'admin:users_settings');
    const id = c.req.param('id');
    const body = updateUserSchema.parse(await c.req.json());

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(users)
        .where(eq(users.id, id))
        .for('update')
        .limit(1);
      if (!existing) {
        throw new ApiError('NOT_FOUND', 404, 'Pengguna tidak ditemukan');
      }
      if (body.version !== undefined && body.version !== existing.version) {
        throw new ApiError('VERSION_CONFLICT', 409, 'Data pengguna telah diubah sesi lain.');
      }

      if (body.active === false && existing.id === actor.id) {
        throw new ApiError('INVALID_TRANSITION', 422, 'Tidak dapat menonaktifkan akun Anda sendiri');
      }
      if (
        existing.id === actor.id &&
        existing.role === 'owner' &&
        body.role !== undefined &&
        body.role !== 'owner'
      ) {
        throw new ApiError(
          'INVALID_TRANSITION',
          422,
          'Tidak dapat menurunkan peran pemilik (owner) akun Anda sendiri'
        );
      }
      const losesOwnerPrivilege =
        existing.role === 'owner' &&
        existing.active &&
        (body.active === false || (body.role !== undefined && body.role !== 'owner'));
      if (losesOwnerPrivilege) {
        const activeOwners = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'owner'), eq(users.active, true)))
          .for('update');
        const otherActiveOwners = activeOwners.filter((o) => o.id !== existing.id);
        if (otherActiveOwners.length === 0) {
          throw new ApiError(
            'INVALID_TRANSITION',
            422,
            'Tidak dapat menonaktifkan atau menurunkan peran pemilik (owner) aktif terakhir'
          );
        }
      }

      const version = await nextMasterVersion(tx);
      const updates: Record<string, unknown> = { version };
      let bumpSessionVersion = false;
      if (body.name !== undefined) updates.name = body.name;
      if (body.role !== undefined) {
        updates.role = body.role;
        if (body.role !== existing.role) {
          bumpSessionVersion = true;
        }
      }
      if (body.email !== undefined) updates.email = body.email;
      if (body.active !== undefined) {
        updates.active = body.active;
        updates.deactivatedAt = body.active ? null : getNow();
        if (!body.active) {
          bumpSessionVersion = true;
          updates.previousPinProofKey = existing.pinProofKey;
          updates.pinProofSalt = randomBytes(8).toString('hex');
          updates.pinProofKey = randomBytes(24).toString('hex');
        } else {
          updates.previousPinProofKey = null;
        }
      }
      if (body.password !== undefined) {
        updates.passwordHash = hashSecretScrypt(body.password);
        bumpSessionVersion = true;
      }
      if (body.pin !== undefined) {
        const salt = randomBytes(8).toString('hex');
        updates.pinProofSalt = salt;
        updates.pinProofKey = randomBytes(24).toString('hex');
        updates.previousPinProofKey = null;
        updates.pinVerifier = hashSecretScrypt(body.pin, salt);
        bumpSessionVersion = true;
      }
      if (bumpSessionVersion) {
        updates.sessionVersion = (existing.sessionVersion ?? 1) + 1;
      }

      const [row] = await tx
        .update(users)
        .set(updates)
        .where(eq(users.id, id))
        .returning({
          id: users.id,
          name: users.name,
          role: users.role,
          email: users.email,
          active: users.active,
          deactivatedAt: users.deactivatedAt,
          version: users.version,
        });

      await tx.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'user.update',
        entity: 'user',
        entityId: id,
        payload: {
          name: row?.name ?? existing.name,
          ...(body.role !== undefined ? { role: body.role } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
          ...(body.pin !== undefined ? { pinReset: true } : {}),
          ...(body.password !== undefined ? { passwordReset: true } : {}),
        },
        createdAt: getNow(),
      });

      return row;
    });
    emitMasterChanged('user', id);

    return c.json({ user: updated });
  });

  app.get('/api/v1/settings', async (c) => {
    await requirePermission(c, 'admin:dashboard');
    const rows = await db.select().from(settings);
    const map: Record<string, unknown> = {};
    for (const r of rows) {
      if (ALLOWED_SETTING_KEYS.has(r.key)) {
        map[r.key] = r.value;
      }
    }
    return c.json({ settings: map });
  });

  app.put('/api/v1/settings', async (c) => {
    const actor = await requirePermission(c, 'admin:users_settings');
    const body = putSettingsSchema.parse(await c.req.json());
    if (!ALLOWED_SETTING_KEYS.has(body.key)) {
      throw new ApiError('VALIDATION_FAILED', 400, `Kunci pengaturan '${body.key}' tidak diizinkan`);
    }

    let normalizedValue: unknown = body.value;
    if (body.key === 'qris_image_url') {
      if (body.value === null || body.value === '') {
        normalizedValue = null;
      } else if (typeof body.value !== 'string') {
        throw new ApiError('VALIDATION_FAILED', 400, 'Gambar QRIS harus berupa teks URL atau data gambar.');
      } else {
        const trimmed = body.value.trim();
        if (!trimmed) {
          normalizedValue = null;
        } else if (trimmed.length > 300_000 || !isSafeImageUrl(trimmed)) {
          throw new ApiError(
            'VALIDATION_FAILED',
            400,
            'Format gambar QRIS tidak didukung atau melebihi batas ukuran (maks. 300 KB JPEG/PNG/WebP).'
          );
        } else {
          normalizedValue = trimmed;
        }
      }
    } else if (body.key === 'qris_emv_payload') {
      if (body.value === null || body.value === '') {
        normalizedValue = null;
      } else if (typeof body.value !== 'string') {
        throw new ApiError('VALIDATION_FAILED', 400, 'Kode EMVCo QRIS harus berupa teks.');
      } else {
        const trimmed = body.value.trim();
        if (!trimmed) {
          normalizedValue = null;
        } else {
          const check = parseAndValidateEmvQris(trimmed);
          if (!check.valid) {
            throw new ApiError('VALIDATION_FAILED', 400, check.error);
          }
          normalizedValue = check.normalized;
        }
      }
    } else if (body.key === 'pos_idle_lock_minutes') {
      const parsedMinutes = Number(body.value);
      if (!Number.isInteger(parsedMinutes) || parsedMinutes < 0 || parsedMinutes > 120) {
        throw new ApiError(
          'VALIDATION_FAILED',
          400,
          'Durasi kunci otomatis kasir harus berupa bilangan bulat 0 sampai 120 menit.'
        );
      }
      normalizedValue = parsedMinutes;
    }

    const version = await nextMasterVersion(db);

    const [existing] = await db.select().from(settings).where(eq(settings.key, body.key)).limit(1);
    if (existing) {
      await db
        .update(settings)
        .set({ value: normalizedValue as Record<string, unknown>, version })
        .where(eq(settings.key, body.key));
    } else {
      await db.insert(settings).values({
        key: body.key,
        value: normalizedValue as Record<string, unknown>,
        version,
      });
    }

    const loggedVal =
      body.key === 'qris_image_url' &&
      typeof normalizedValue === 'string' &&
      normalizedValue.startsWith('data:')
        ? `[data-image:${normalizedValue.length}b]`
        : normalizedValue;

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'settings.update',
      entity: 'settings',
      entityId: body.key,
      payload: { key: body.key, value: loggedVal },
      createdAt: getNow(),
    });
    emitMasterChanged('settings', body.key);

    return c.json({ key: body.key, value: normalizedValue, version });
  });

  app.get('/api/v1/devices', async (c) => {
    await requirePermission(c, 'admin:devices');
    const since24h = new Date(getNow().getTime() - 24 * 60 * 60 * 1000);
    const [rows, rejectedRows] = await Promise.all([
      db
        .select({
          id: devices.id,
          name: devices.name,
          lastSeq: devices.lastSeq,
          lastSeenAt: devices.lastSeenAt,
          pendingCount: devices.pendingCount,
          revokedAt: devices.revokedAt,
        })
        .from(devices),
      db
        .select({
          deviceId: syncMutations.deviceId,
          count: sql<number>`COUNT(*)::int`,
        })
        .from(syncMutations)
        .where(and(eq(syncMutations.status, 'rejected'), gte(syncMutations.occurredAt, since24h)))
        .groupBy(syncMutations.deviceId),
    ]);
    const rejectedMap = new Map(rejectedRows.map((r) => [r.deviceId, Number(r.count ?? 0)]));
    return c.json({
      devices: rows.map((d) => ({
        ...d,
        rejected24h: rejectedMap.get(d.id) ?? 0,
      })),
    });
  });
}
