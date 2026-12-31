import { randomBytes, randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { z } from 'zod';
import { and, eq, sql } from 'drizzle-orm';
import { activityLogs, devices, users } from '@coffee-and-cue/db';
import { can } from '@coffee-and-cue/shared';
import { ApiError } from '../errors.js';
import {
  hashSecretScrypt,
  hashToken,
  signSessionToken,
  verifyActorProof,
  verifySecretScrypt,
  verifySessionToken,
} from '../crypto.js';
import {
  DEFAULT_DEMO_PASSWORD,
  DISCARD_CHALLENGE_TTL_MS,
  DUMMY_LOGIN_SCRYPT_HASH,
  extractNamedCookie,
  isHttpsRequest,
  MAX_DISCARD_CHALLENGES,
  SESSION_TTL_MS,
  setHttpOnlyCookie,
  type SecurityContext,
} from '../middleware/security.js';

const registerDeviceSchema = z.object({
  name: z.string().trim().min(2).max(80),
});

const demoAuthSchema = z.object({
  role: z.enum(['owner', 'manager', 'cashier']),
});

const pinAuthSchema = z.object({
  userId: z.string().uuid(),
  pin: z.string().regex(/^\d{4,6}$/, 'PIN harus 4 sampai 6 digit angka'),
});

const loginAuthSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(6).max(128),
  newPassword: z.string().min(8, 'Kata sandi baru minimal 8 karakter').max(128),
});

const discardDeviceSchema = z.object({
  discardedCount: z.number().int().min(0),
  approverUserId: z.string().uuid(),
  approverProof: z.string().min(1),
  nonce: z.string().min(16).max(128),
});

export function registerAuthRoutes(app: Hono, sec: SecurityContext): void {
  const {
    db,
    sessionSecret,
    getNow,
    demoMode,
    appUrl,
    discardChallenges,
    assertNotLocked,
    recordAuthFailure,
    clearAuthFailures,
    authenticateSessionToken,
    requireAdminAuth,
    requireDeviceAuth,
    issueDeviceSessionCookie,
  } = sec;

  app.post('/api/v1/auth/demo', async (c) => {
    if (!demoMode) {
      throw new ApiError('FORBIDDEN', 403, 'Login akun demo dinonaktifkan di lingkungan produksi');
    }
    const body = demoAuthSchema.parse(await c.req.json());
    const [user] = await db
      .select()
      .from(users)
      .where(and(eq(users.role, body.role), eq(users.active, true)))
      .limit(1);
    if (!user) {
      throw new ApiError('NOT_FOUND', 404, `Pengguna demo untuk peran ${body.role} tidak ditemukan`);
    }
    const exp = getNow().getTime() + SESSION_TTL_MS;
    const token = signSessionToken(sessionSecret, {
      userId: user.id,
      role: user.role,
      exp,
      sv: user.sessionVersion ?? 1,
    });
    setHttpOnlyCookie(
      c,
      'cc_session',
      token,
      Math.floor(SESSION_TTL_MS / 1000),
      isHttpsRequest(c, appUrl)
    );
    return c.json({
      token,
      expiresAt: new Date(exp).toISOString(),
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        email: user.email,
      },
    });
  });

  app.get('/api/v1/auth/me', async (c) => {
    const user = await requireAdminAuth(c);
    return c.json({
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        email: user.email,
      },
    });
  });

  app.post('/api/v1/auth/login', async (c) => {
    const body = loginAuthSchema.parse(await c.req.json());
    const emailNorm = body.email.trim().toLowerCase();
    const nowMs = getNow().getTime();
    const lockKey = `login:${emailNorm}`;
    assertNotLocked(lockKey, nowMs);

    const [user] = await db
      .select()
      .from(users)
      .where(sql`LOWER(${users.email}) = ${emailNorm}`)
      .limit(1);

    let passwordValid = false;
    let shouldUpgradeHash = false;

    if (user?.passwordHash) {
      const check = verifySecretScrypt(body.password, user.passwordHash, 'cc-admin-pass');
      passwordValid = check.valid;
      shouldUpgradeHash = check.needsUpgrade;
    } else {
      // Always execute an equivalent scrypt derivation to prevent timing/status email enumeration
      verifySecretScrypt(body.password, DUMMY_LOGIN_SCRYPT_HASH, 'cc-admin-pass');
      if (user && demoMode && body.password === DEFAULT_DEMO_PASSWORD) {
        passwordValid = true;
        shouldUpgradeHash = true;
      }
    }

    if (!user || !passwordValid) {
      recordAuthFailure(lockKey, nowMs);
      throw new ApiError('UNAUTHENTICATED', 401, 'Email atau kata sandi tidak valid');
    }
    if (!user.active) {
      throw new ApiError('USER_INACTIVE', 403, 'Akun pengguna tidak aktif');
    }
    if (!can(user.role, 'admin:dashboard')) {
      throw new ApiError('FORBIDDEN', 403, 'Peran ini tidak memiliki akses ke panel pengelola');
    }

    if (shouldUpgradeHash) {
      await db
        .update(users)
        .set({ passwordHash: hashSecretScrypt(body.password) })
        .where(eq(users.id, user.id));
    }

    clearAuthFailures(lockKey);
    const exp = nowMs + SESSION_TTL_MS;
    const token = signSessionToken(sessionSecret, {
      userId: user.id,
      role: user.role,
      exp,
      sv: user.sessionVersion ?? 1,
    });
    setHttpOnlyCookie(
      c,
      'cc_session',
      token,
      Math.floor(SESSION_TTL_MS / 1000),
      isHttpsRequest(c, appUrl)
    );
    return c.json({
      token,
      expiresAt: new Date(exp).toISOString(),
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        email: user.email,
      },
    });
  });

  app.post('/api/v1/auth/change-password', async (c) => {
    const actor = await requireAdminAuth(c);
    const body = changePasswordSchema.parse(await c.req.json());

    let currentValid = false;
    if (actor.passwordHash) {
      currentValid = verifySecretScrypt(
        body.currentPassword,
        actor.passwordHash,
        'cc-admin-pass'
      ).valid;
    } else if (demoMode && body.currentPassword === DEFAULT_DEMO_PASSWORD) {
      currentValid = true;
    }

    if (!currentValid) {
      throw new ApiError('UNAUTHENTICATED', 401, 'Kata sandi saat ini tidak sesuai');
    }

    const nextSessionVersion = (actor.sessionVersion ?? 1) + 1;
    await db
      .update(users)
      .set({
        passwordHash: hashSecretScrypt(body.newPassword),
        sessionVersion: nextSessionVersion,
      })
      .where(eq(users.id, actor.id));

    const refreshedExp = getNow().getTime() + SESSION_TTL_MS;
    const refreshedToken = signSessionToken(sessionSecret, {
      userId: actor.id,
      role: actor.role,
      exp: refreshedExp,
      sv: nextSessionVersion,
    });
    setHttpOnlyCookie(
      c,
      'cc_session',
      refreshedToken,
      Math.floor(SESSION_TTL_MS / 1000),
      isHttpsRequest(c, appUrl)
    );

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'user.change_password',
      entity: 'user',
      entityId: actor.id,
      payload: { name: actor.name },
      createdAt: getNow(),
    });

    return c.json({ ok: true });
  });

  app.post('/api/v1/auth/logout', async (c) => {
    const authHeader = c.req.header('Authorization');
    const cookieToken = extractNamedCookie(c.req.header('Cookie'), 'cc_session');
    const token = authHeader?.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : cookieToken;
    if (token) {
      const session = verifySessionToken(sessionSecret, token, getNow().getTime());
      if (session && session.scope !== 'pos_pin' && typeof session.sv === 'number') {
        const [u] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
        if (u && u.active && session.sv === (u.sessionVersion ?? 1)) {
          await db
            .update(users)
            .set({ sessionVersion: (u.sessionVersion ?? 1) + 1 })
            .where(eq(users.id, u.id));
        }
      }
    }
    setHttpOnlyCookie(c, 'cc_session', '', 0, isHttpsRequest(c, appUrl));
    return c.body(null, 204);
  });

  app.post('/api/v1/auth/pin', async (c) => {
    const device = await requireDeviceAuth(c.req.header('X-Device-Token'));
    const body = pinAuthSchema.parse(await c.req.json());
    const globalLockKey = `pin:${body.userId}`;
    const deviceLockKey = `pin:${body.userId}:${device.id}`;
    const nowMs = getNow().getTime();
    assertNotLocked(globalLockKey, nowMs);
    assertNotLocked(deviceLockKey, nowMs);

    const recordPinFailure = () => {
      recordAuthFailure(globalLockKey, nowMs);
      recordAuthFailure(deviceLockKey, nowMs);
    };

    const [user] = await db.select().from(users).where(eq(users.id, body.userId)).limit(1);
    if (!user) {
      recordPinFailure();
      throw new ApiError('UNAUTHENTICATED', 401, 'Pengguna atau PIN tidak valid');
    }
    if (!user.active) {
      throw new ApiError('USER_INACTIVE', 403, 'Akun pengguna tidak aktif');
    }
    if (!user.pinVerifier) {
      recordPinFailure();
      throw new ApiError('UNAUTHENTICATED', 401, 'Akun ini belum memiliki PIN kasir');
    }
    const pinCheck = verifySecretScrypt(body.pin, user.pinVerifier, user.pinProofSalt);
    if (!pinCheck.valid) {
      recordPinFailure();
      throw new ApiError('UNAUTHENTICATED', 401, 'PIN tidak valid');
    }
    if (pinCheck.needsUpgrade) {
      const salt = user.pinProofSalt ?? randomBytes(8).toString('hex');
      await db
        .update(users)
        .set({
          pinProofSalt: salt,
          pinVerifier: hashSecretScrypt(body.pin, salt),
        })
        .where(eq(users.id, user.id));
    }
    clearAuthFailures(globalLockKey);
    clearAuthFailures(deviceLockKey);

    issueDeviceSessionCookie(c, device.id);

    const exp = nowMs + SESSION_TTL_MS;
    const token = signSessionToken(sessionSecret, {
      userId: user.id,
      role: user.role,
      exp,
      sv: user.sessionVersion ?? 1,
      scope: 'pos_pin',
    });
    return c.json({
      token,
      expiresAt: new Date(exp).toISOString(),
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        pinProofKey: user.pinProofKey,
        pinProofSalt: user.pinProofSalt,
      },
    });
  });

  app.post('/api/v1/auth/devices', async (c) => {
    const actor = await requireAdminAuth(c);
    if (!can(actor.role, 'admin:devices')) {
      throw new ApiError('FORBIDDEN', 403, 'Tidak memiliki izin mendaftarkan perangkat');
    }
    const body = registerDeviceSchema.parse(await c.req.json());
    const deviceId = randomUUID();
    const rawToken = `cc_dev_${randomBytes(24).toString('hex')}`;
    const tokenHash = hashToken(rawToken);

    await db.insert(devices).values({
      id: deviceId,
      name: body.name,
      tokenHash,
      lastSeq: 0,
      createdBy: actor.id,
    });

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'device.register',
      entity: 'device',
      entityId: deviceId,
      payload: { deviceName: body.name },
      createdAt: getNow(),
    });

    return c.json(
      {
        device: {
          id: deviceId,
          name: body.name,
          lastSeq: 0,
        },
        deviceToken: rawToken,
      },
      201
    );
  });

  app.delete('/api/v1/auth/devices/:id', async (c) => {
    const actor = await requireAdminAuth(c);
    if (!can(actor.role, 'admin:devices')) {
      throw new ApiError('FORBIDDEN', 403, 'Tidak memiliki izin mencabut perangkat');
    }
    const deviceId = c.req.param('id');
    const [existing] = await db.select().from(devices).where(eq(devices.id, deviceId)).limit(1);
    if (!existing) {
      throw new ApiError('NOT_FOUND', 404, 'Perangkat tidak ditemukan');
    }
    const revokedAt = getNow();
    await db.update(devices).set({ revokedAt }).where(eq(devices.id, deviceId));
    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'device.revoke',
      entity: 'device',
      entityId: deviceId,
      payload: { name: existing.name },
      createdAt: revokedAt,
    });
    return c.json({ id: deviceId, revokedAt: revokedAt.toISOString() });
  });

  app.post('/api/v1/auth/devices/current/discard-challenge', async (c) => {
    const device = await requireDeviceAuth(c.req.header('X-Device-Token'));
    const nowMs = getNow().getTime();
    for (const [key, entry] of discardChallenges.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        discardChallenges.delete(key);
      }
    }
    if (discardChallenges.size >= MAX_DISCARD_CHALLENGES) {
      const oldestKey = discardChallenges.keys().next().value;
      if (oldestKey) discardChallenges.delete(oldestKey);
    }
    const nonce = randomBytes(16).toString('hex');
    const expiresAtMs = nowMs + DISCARD_CHALLENGE_TTL_MS;
    discardChallenges.set(nonce, { deviceId: device.id, expiresAtMs });
    return c.json({
      deviceId: device.id,
      nonce,
      expiresAt: new Date(expiresAtMs).toISOString(),
    });
  });

  app.post('/api/v1/auth/devices/:id/discard', async (c) => {
    const device = await requireDeviceAuth(c.req.header('X-Device-Token'));
    const deviceId = c.req.param('id');
    if (device.id !== deviceId) {
      throw new ApiError('FORBIDDEN', 403, 'Token perangkat tidak cocok dengan ID perangkat');
    }
    const body = discardDeviceSchema.parse(await c.req.json());
    const nowMs = getNow().getTime();
    const challenge = discardChallenges.get(body.nonce);
    discardChallenges.delete(body.nonce);
    if (!challenge || challenge.deviceId !== device.id || challenge.expiresAtMs <= nowMs) {
      throw new ApiError(
        'FORBIDDEN',
        403,
        'Tantangan nonce paksa keluar tidak valid atau sudah kedaluwarsa'
      );
    }

    const [approver] = await db
      .select()
      .from(users)
      .where(eq(users.id, body.approverUserId))
      .limit(1);

    const proofValid =
      approver &&
      approver.active &&
      can(approver.role, 'admin:devices') &&
      verifyActorProof(approver.pinProofKey, body.approverProof, {
        mutationId: device.id,
        seq: body.discardedCount,
        type: 'device.discard',
        actorUserId: approver.id,
        payload: { deviceId: device.id, nonce: body.nonce },
      });

    if (!proofValid) {
      throw new ApiError('FORBIDDEN', 403, 'Persetujuan manajer/pemilik untuk paksa keluar tidak valid');
    }

    const revokedAt = getNow();
    await db.update(devices).set({ revokedAt, pendingCount: 0 }).where(eq(devices.id, device.id));
    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: approver.id,
      approverUserId: approver.id,
      action: 'device.discard',
      entity: 'device',
      entityId: device.id,
      payload: { deviceName: device.name, discardedCount: body.discardedCount },
      createdAt: revokedAt,
    });

    return c.json({
      id: device.id,
      discardedCount: body.discardedCount,
      revokedAt: revokedAt.toISOString(),
    });
  });
}
