import type { Context } from 'hono';
import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import { stockMovements, type users } from '@coffee-and-cue/db';
import { can, type PermissionAction } from '@coffee-and-cue/shared';
import { ApiError } from '../../errors.js';
import type { AppDb } from '../../sync-engine.js';
import type { RealtimeEventBus } from '../../realtime.js';

export interface AdminRoutesDeps {
  db: AppDb;
  requireAdminAuth: (c: Context) => Promise<typeof users.$inferSelect>;
  getNow: () => Date;
  realtimeBus?: RealtimeEventBus;
}

export interface AdminRouteContext {
  db: AppDb;
  getNow: () => Date;
  emitMasterChanged: (entity: string, entityId: string) => void;
  requirePermission: (c: Context, perm: PermissionAction) => Promise<typeof users.$inferSelect>;
}

export function createAdminRouteContext(deps: AdminRoutesDeps): AdminRouteContext {
  const { db, requireAdminAuth, getNow, realtimeBus } = deps;
  return {
    db,
    getNow,
    emitMasterChanged: (entity: string, entityId: string) => {
      realtimeBus?.publish('master.changed', { entity, entityId });
    },
    requirePermission: async (c: Context, perm: PermissionAction) => {
      const actor = await requireAdminAuth(c);
      if (!can(actor.role, perm)) {
        throw new ApiError('FORBIDDEN', 403, `Peran ${actor.role} tidak memiliki izin ${perm}`);
      }
      return actor;
    },
  };
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;

export function isSafeImageUrl(raw: string): boolean {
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

export const createMenuSchema = z.object({
  category: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(120),
  price: z.number().int().min(0),
  taxCategory: z.enum(['fnb', 'hiburan', 'hiburan_khusus']).default('fnb'),
  imageUrl: safeImageUrlSchema,
  active: z.boolean().default(true),
});

export const updateMenuSchema = createMenuSchema.partial().extend({
  version: z.number().int().positive().optional(),
});

export const recipePutSchema = z.object({
  lines: z
    .array(
      z.object({
        ingredientId: z.string().uuid(),
        qty: z.number().positive(),
      })
    )
    .max(200),
});

export const createIngredientSchema = z.object({
  name: z.string().trim().min(1).max(120),
  baseUnit: z.string().trim().min(1).max(20),
  avgCostPer1000: z.number().int().min(0).default(0),
  minStock: z.number().min(0).default(0),
});

export const updateIngredientSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  baseUnit: z.string().trim().min(1).max(20).optional(),
  avgCostPer1000: z.number().int().min(0).optional(),
  minStock: z.number().min(0).optional(),
});

export const stockPurchaseSchema = z.object({
  ingredientId: z.string().uuid(),
  qty: z.number().positive(),
  totalCost: z.number().int().min(0),
  note: z.string().trim().max(240).optional(),
});

export const stockPurchaseBatchSchema = z.object({
  items: z.array(stockPurchaseSchema).min(1).max(100),
  note: z.string().trim().max(240).optional(),
});

export const stockWasteSchema = z.object({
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

export const stockOpnameSchema = z.union([stockOpnameSingleSchema, stockOpnameBatchSchema]);

export const createUserSchema = z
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

export const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  role: z.enum(['owner', 'manager', 'cashier', 'kitchen']).optional(),
  email: z.string().email().nullable().optional(),
  password: z.string().min(8).max(128).optional(),
  active: z.boolean().optional(),
  pin: z.string().regex(/^\d{4,6}$/).optional(),
  version: z.number().int().positive().optional(),
});

export const putSettingsSchema = z.object({
  key: z.string().trim().min(1).max(80),
  value: z.unknown(),
});

export const putSettingsBulkSchema = z.object({
  entries: z.array(putSettingsSchema).min(1).max(40),
});

export async function getIngredientBalancesMap(db: AppDb): Promise<Map<string, number>> {
  const rows = await db
    .select({
      ingredientId: stockMovements.ingredientId,
      balance: sql<number>`COALESCE(SUM(${stockMovements.qty}), 0)::double precision`,
    })
    .from(stockMovements)
    .groupBy(stockMovements.ingredientId);

  return new Map(rows.map((r) => [r.ingredientId, Number(r.balance ?? 0)]));
}

export async function getIngredientBalance(db: AppDb, ingredientId: string): Promise<number> {
  const [row] = await db
    .select({
      balance: sql<number>`COALESCE(SUM(${stockMovements.qty}), 0)::double precision`,
    })
    .from(stockMovements)
    .where(eq(stockMovements.ingredientId, ingredientId));
  return Number(row?.balance ?? 0);
}
