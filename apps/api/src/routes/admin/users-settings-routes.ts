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
  putSettingsBulkSchema,
  putSettingsSchema,
  updateUserSchema,
  type AdminRouteContext,
} from './helpers.js';

const HHMM_SETTING_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_SETTING_RE = /^\d{4}-\d{2}-\d{2}$/;

function validateAndNormalizeSetting(key: string, value: unknown): unknown {
  if (!ALLOWED_SETTING_KEYS.has(key)) {
    throw new ApiError('VALIDATION_FAILED', 400, `Kunci pengaturan '${key}' tidak diizinkan`);
  }

  if (key === 'qris_image_url') {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value !== 'string') {
      throw new ApiError('VALIDATION_FAILED', 400, 'Gambar QRIS harus berupa teks URL atau data gambar.');
    }
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (trimmed.length > 300_000 || !isSafeImageUrl(trimmed)) {
      throw new ApiError(
        'VALIDATION_FAILED',
        400,
        'Format gambar QRIS tidak didukung atau melebihi batas ukuran (maks. 300 KB JPEG/PNG/WebP).'
      );
    }
    return trimmed;
  }

  if (key === 'qris_emv_payload') {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value !== 'string') {
      throw new ApiError('VALIDATION_FAILED', 400, 'Kode EMVCo QRIS harus berupa teks.');
    }
    const trimmed = value.trim();
    if (!trimmed) return '';
    const check = parseAndValidateEmvQris(trimmed);
    if (!check.valid) {
      throw new ApiError('VALIDATION_FAILED', 400, check.error);
    }
    return check.normalized;
  }

  if (key === 'pos_idle_lock_minutes') {
    const parsedMinutes = Number(value);
    if (!Number.isInteger(parsedMinutes) || parsedMinutes < 0 || parsedMinutes > 120) {
      throw new ApiError(
        'VALIDATION_FAILED',
        400,
        'Durasi kunci otomatis kasir harus berupa bilangan bulat 0 sampai 120 menit.'
      );
    }
    return parsedMinutes;
  }

  if (key === 'open_time' || key === 'close_time') {
    if (typeof value !== 'string' || !HHMM_SETTING_RE.test(value.trim())) {
      throw new ApiError(
        'VALIDATION_FAILED',
        400,
        `Format jam '${key}' harus HH:MM (contoh 10:00 atau 02:00).`
      );
    }
    return value.trim();
  }

  if (key === 'day_start_hour') {
    const hr = Number(value);
    if (!Number.isInteger(hr) || hr < 0 || hr > 23) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Batas jam hari operasional harus 0 sampai 23.');
    }
    return hr;
  }

  if (key === 'utc_offset_minutes') {
    const off = Number(value);
    if (!Number.isInteger(off) || off < -720 || off > 840) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Offset zona waktu (menit) tidak valid.');
    }
    return off;
  }

  if (
    key === 'service_bps' ||
    key === 'service_charge_bps' ||
    key === 'tax_bps_fnb' ||
    key === 'tax_bps_hiburan' ||
    key === 'tax_bps_hiburan_khusus' ||
    key === 'cashier_max_discount_bps'
  ) {
    const bps = Number(value);
    if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) {
      throw new ApiError('VALIDATION_FAILED', 400, `Nilai '${key}' harus bilangan bulat 0 sampai 10000 (0%-100%).`);
    }
    return bps;
  }

  if (key === 'cash_variance_note_threshold') {
    const thr = Number(value);
    if (!Number.isInteger(thr) || thr < 0 || thr > 100_000_000) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Ambang batas selisih kas tidak valid.');
    }
    return thr;
  }

  if (key === 'session_minimum_minutes' || key === 'session_min_minutes' || key === 'minimum_minutes') {
    const mins = Number(value);
    if (!Number.isInteger(mins) || mins < 1 || mins > 1440) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Durasi minimum sesi harus 1 sampai 1440 menit.');
    }
    return mins;
  }

  if (key === 'session_round_up_minutes' || key === 'session_rounding_minutes' || key === 'rounding_minutes') {
    const mins = Number(value);
    if (!Number.isInteger(mins) || mins < 1 || mins > 120) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Kelipatan pembulatan sesi harus 1 sampai 120 menit.');
    }
    return mins;
  }

  if (key === 'receipt_width_mm') {
    const w = Number(value);
    if (w !== 58 && w !== 80) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Lebar kertas struk harus 58 atau 80 mm.');
    }
    return w;
  }

  if (key === 'holidays') {
    if (!Array.isArray(value) || value.length > 200) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Daftar hari libur harus berupa array tanggal YYYY-MM-DD.');
    }
    const clean = value.map((item) => {
      if (typeof item !== 'string' || !DATE_SETTING_RE.test(item.trim())) {
        throw new ApiError('VALIDATION_FAILED', 400, 'Format tanggal hari libur harus YYYY-MM-DD.');
      }
      return item.trim();
    });
    return Array.from(new Set(clean)).sort();
  }

  if (key === 'outlet_name' || key === 'store_name') {
    if (typeof value !== 'string' || value.trim().length < 2 || value.trim().length > 120) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Nama outlet minimal 2 karakter dan maksimal 120 karakter.');
    }
    return value.trim();
  }

  if (key === 'outlet_address' || key === 'store_address' || key === 'outlet_phone') {
    if (value === null || value === undefined) return '';
    if (typeof value !== 'string' || value.trim().length > 240) {
      throw new ApiError('VALIDATION_FAILED', 400, `Nilai '${key}' harus berupa teks maksimal 240 karakter.`);
    }
    return value.trim();
  }

  if (value === null || value === undefined) {
    throw new ApiError('VALIDATION_FAILED', 400, `Nilai pengaturan '${key}' tidak boleh kosong.`);
  }

  return value;
}

function formatSettingLogValue(key: string, value: unknown): unknown {
  if (key === 'qris_image_url' && typeof value === 'string' && value.startsWith('data:')) {
    return `[data-image:${value.length}b]`;
  }
  if (key === 'qris_emv_payload' && typeof value === 'string' && value.length > 24) {
    return `[qris-emv:${value.length}c]`;
  }
  return value;
}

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
    const normalizedValue = validateAndNormalizeSetting(body.key, body.value);

    const version = await db.transaction(async (tx) => {
      const nextVer = await nextMasterVersion(tx);
      await tx
        .insert(settings)
        .values({
          key: body.key,
          value: normalizedValue as Record<string, unknown>,
          version: nextVer,
        })
        .onConflictDoUpdate({
          target: settings.key,
          set: {
            value: normalizedValue as Record<string, unknown>,
            version: nextVer,
          },
        });

      await tx.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'settings.update',
        entity: 'settings',
        entityId: body.key,
        payload: { key: body.key, value: formatSettingLogValue(body.key, normalizedValue) },
        createdAt: getNow(),
      });
      return nextVer;
    });
    emitMasterChanged('settings', body.key);

    return c.json({ key: body.key, value: normalizedValue, version });
  });

  app.put('/api/v1/settings/bulk', async (c) => {
    const actor = await requirePermission(c, 'admin:users_settings');
    const body = putSettingsBulkSchema.parse(await c.req.json());

    // Validate every entry up front before touching the database; deduplicate by key (last wins)
    const deduped = new Map<string, unknown>();
    for (const entry of body.entries) {
      deduped.set(entry.key, validateAndNormalizeSetting(entry.key, entry.value));
    }
    const normalizedEntries = Array.from(deduped.entries()).map(([key, value]) => ({ key, value }));

    const existingRows = await db.select().from(settings);
    const existingMap = new Map(existingRows.map((r) => [r.key, r.value]));

    const optionalEmptyKeys = new Set([
      'outlet_phone',
      'qris_image_url',
      'qris_emv_payload',
      'holidays',
    ]);
    const changedEntries = normalizedEntries.filter(({ key, value }) => {
      if (!existingMap.has(key)) {
        if (
          optionalEmptyKeys.has(key) &&
          (value === '' || (Array.isArray(value) && value.length === 0))
        ) {
          return false;
        }
        return true;
      }
      return JSON.stringify(existingMap.get(key)) !== JSON.stringify(value);
    });

    if (changedEntries.length === 0) {
      return c.json({ updatedCount: 0, updatedKeys: [], version: null });
    }

    const now = getNow();
    const version = await nextMasterVersion(db);

    await db.transaction(async (tx) => {
      for (const { key, value } of changedEntries) {
        await tx
          .insert(settings)
          .values({
            key,
            value: value as Record<string, unknown>,
            version,
          })
          .onConflictDoUpdate({
            target: settings.key,
            set: {
              value: value as Record<string, unknown>,
              version,
            },
          });
        await tx.insert(activityLogs).values({
          id: randomUUID(),
          userId: actor.id,
          action: 'settings.update',
          entity: 'settings',
          entityId: key,
          payload: { key, value: formatSettingLogValue(key, value) },
          createdAt: now,
        });
      }
    });

    emitMasterChanged('settings', changedEntries.map((e) => e.key).join(','));
    return c.json({
      updatedCount: changedEntries.length,
      updatedKeys: changedEntries.map((e) => e.key),
      version,
    });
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
