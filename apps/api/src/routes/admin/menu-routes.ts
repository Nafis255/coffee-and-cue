import { randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { activityLogs, ingredients, menuItems, recipeLines } from '@coffee-and-cue/db';
import { calculateMarginPercent, calculateRecipeHpp } from '@coffee-and-cue/shared';
import { ApiError } from '../../errors.js';
import { nextMasterVersion } from '../../sync-engine.js';
import {
  createMenuSchema,
  recipePutSchema,
  updateMenuSchema,
  type AdminRouteContext,
} from './helpers.js';

export function registerAdminMenuRoutes(app: Hono, ctx: AdminRouteContext): void {
  const { db, getNow, emitMasterChanged, requirePermission } = ctx;

  // ==================== MENU ITEMS & RECIPES ====================

  app.get('/api/v1/menu-items', async (c) => {
    await requirePermission(c, 'admin:menu_recipe');
    const includeDeleted = c.req.query('includeDeleted') === 'true';
    const [menus, allRecipes, allIngs] = await Promise.all([
      includeDeleted
        ? db.select().from(menuItems)
        : db.select().from(menuItems).where(isNull(menuItems.deletedAt)),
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

    const { version: clientVersion, ...fields } = body;
    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(menuItems)
        .where(eq(menuItems.id, id))
        .for('update')
        .limit(1);
      if (!existing || existing.deletedAt) {
        throw new ApiError('NOT_FOUND', 404, 'Menu tidak ditemukan');
      }
      if (clientVersion !== undefined && clientVersion !== existing.version) {
        throw new ApiError(
          'VERSION_CONFLICT',
          409,
          'Menu telah diubah oleh sesi lain. Muat ulang terlebih dahulu.'
        );
      }

      const version = await nextMasterVersion(tx);
      const [row] = await tx
        .update(menuItems)
        .set({
          ...fields,
          ...(fields.imageUrl !== undefined ? { imageUrl: fields.imageUrl || null } : {}),
          version,
        })
        .where(and(eq(menuItems.id, id), eq(menuItems.version, existing.version)))
        .returning();
      if (!row) {
        throw new ApiError(
          'VERSION_CONFLICT',
          409,
          'Menu telah diubah oleh sesi lain. Muat ulang terlebih dahulu.'
        );
      }

      await tx.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'menu.update',
        entity: 'menu_item',
        entityId: id,
        payload: { ...body, ...(body.imageUrl !== undefined ? { imageUrl: body.imageUrl ? '[image]' : null } : {}) },
        createdAt: getNow(),
      });
      return row;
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

    const linkedLines = await db
      .select({
        lineId: recipeLines.id,
        ingredientName: ingredients.name,
        ingredientDeletedAt: ingredients.deletedAt,
      })
      .from(recipeLines)
      .innerJoin(ingredients, eq(recipeLines.ingredientId, ingredients.id))
      .where(eq(recipeLines.menuItemId, id));
    const staleLines = linkedLines.filter((l) => l.ingredientDeletedAt !== null);
    if (staleLines.length > 0) {
      await db
        .delete(recipeLines)
        .where(
          inArray(
            recipeLines.id,
            staleLines.map((l) => l.lineId)
          )
        );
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
      payload: {
        name: existing.name,
        ...(staleLines.length > 0
          ? { removedDeletedIngredients: staleLines.map((l) => l.ingredientName) }
          : {}),
      },
      createdAt: getNow(),
    });
    emitMasterChanged('menu_item', id);

    return c.json({
      menuItem: restored,
      removedDeletedIngredients: staleLines.map((l) => l.ingredientName),
    });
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
    emitMasterChanged('recipe', id);
    return c.json({ menuItemId: id, hpp, marginPercent, lineCount: body.lines.length });
  });
}
