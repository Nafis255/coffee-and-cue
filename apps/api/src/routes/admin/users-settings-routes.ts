import { randomBytes, randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { and, eq, gte, sql } from 'drizzle-orm';
import { activityLogs, devices, settings, syncMutations, users } from '@coffee-and-cue/db';
import { parseAndValidateEmvQris } from '@coffee-and-cue/shared';
import { ApiError } from '../../errors.js';
import { hashSecretScrypt } from '../../crypto.js';
import { nextMasterVersion } from '../../sync-engine.js';
import { ALLOWED_SETTING_KEYS } from '../../settings-helpers.js';
import {
  createUserSchema,
  isSafeImageUrl,
  putSettingsSchema,
  updateUserSchema,
  type AdminRouteContext,
} from './helpers.js';

export function registerAdminUsersSettingsRoutes(app: Hono, ctx: AdminRouteContext): void {
  const { db, getNow, emitMasterChanged, requirePermission } = ctx;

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
