import { randomBytes, randomUUID } from 'node:crypto';
import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import {
  activityLogs,
  devices,
  menuItems,
  orderItems,
  orders,
  payments,
  playTables,
  ratePlans,
  settings,
  shifts,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { can } from '@coffee-and-cue/shared';
import { ApiError, formatErrorBody } from './errors.js';
import {
  hashSecretScrypt,
  hashToken,
  isValidReceiptToken,
  signDeviceSessionToken,
  signSessionToken,
  verifyActorProof,
  verifyDeviceSessionToken,
  verifySecretScrypt,
  verifySessionToken,
} from './crypto.js';
import {
  handleSyncPull,
  handleSyncPush,
  MVP_COMMAND_TYPES,
  type AppDb,
  type IncomingSyncCommand,
} from './sync-engine.js';
import { registerAdminStockRoutes } from './routes/admin-stock.js';
import { registerTablesRatesRoutes } from './routes/tables-rates.js';
import { registerReportsRoutes } from './routes/reports.js';
import { RealtimeEventBus } from './realtime.js';
import { APP_VERSION, logger, reportError } from './observability.js';
import type { JobQueueController } from './jobs.js';

// Precomputed dummy scrypt hash to equalize timing when email does not exist (M-07)
const DUMMY_LOGIN_SCRYPT_HASH =
  'scrypt$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000';

export interface CreateAppOptions {
  db: AppDb;
  sessionSecret?: string;
  now?: () => Date;
  realtimeBus?: RealtimeEventBus;
  jobQueue?: JobQueueController;
  demoMode?: boolean;
  appUrl?: string;
  ipRateLimitMax?: number;
  authIpRateLimitMax?: number;
  trustProxy?: boolean;
}

const syncCommandSchema = z.object({
  mutationId: z.string().uuid(),
  seq: z.number().int().positive(),
  type: z.enum(MVP_COMMAND_TYPES),
  actorUserId: z.string().uuid(),
  actorProof: z.string().min(1),
  occurredAt: z.string().datetime(),
  skewAtCreationMs: z.number().int().optional(),
  retryOf: z.string().uuid().optional(),
  approverUserId: z.string().uuid().optional(),
  approverProof: z.string().min(1).optional(),
  payload: z.record(z.string(), z.unknown()),
});

const syncPushBodySchema = z.object({
  commands: z.array(syncCommandSchema).min(1).max(100),
  pendingCount: z.number().int().min(0).optional(),
});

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

const MAX_AUTH_FAILS = 5;
const LOCKOUT_MS = 5 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 1000;
const DEFAULT_DEMO_PASSWORD = 'CoffeeCue2026!';

function extractNamedCookie(cookieHeader: string | undefined, targetName: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const [rawName, ...rest] = part.trim().split('=');
    if (rawName === targetName && rest.length > 0) {
      try {
        return decodeURIComponent(rest.join('='));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function buildAllowedOrigins(appUrl: string | undefined): Set<string> {
  const origins = new Set<string>();
  const addUrlOrigin = (raw: string | undefined) => {
    if (!raw) return;
    try {
      origins.add(new URL(raw).origin);
    } catch {
      // Ignore malformed origin
    }
  };
  addUrlOrigin(appUrl);
  if (process.env.NODE_ENV !== 'production') {
    for (const devOrigin of [
      'http://localhost:5175',
      'http://localhost:5176',
      'http://localhost:5177',
      'http://127.0.0.1:5175',
      'http://127.0.0.1:5176',
      'http://127.0.0.1:5177',
      'http://localhost:3001',
    ]) {
      origins.add(devOrigin);
    }
  }
  return origins;
}

function isHttpsRequest(c: Context, appUrl: string | undefined): boolean {
  if (c.req.header('X-Forwarded-Proto') === 'https') return true;
  if (process.env.NODE_ENV === 'production' && (appUrl ?? '').startsWith('https://')) {
    return true;
  }
  return false;
}

function setHttpOnlyCookie(
  c: Context,
  name: string,
  value: string,
  maxAgeSeconds: number,
  secure: boolean
): void {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) parts.push('Secure');
  c.header('Set-Cookie', parts.join('; '), { append: true });
}

export function createApp(options: CreateAppOptions) {
  const db = options.db;
  const sessionSecret = options.sessionSecret ?? process.env.SESSION_SECRET ?? 'dev-coffee-cue-secret';
  const getNow = options.now ?? (() => new Date());
  const realtimeBus = options.realtimeBus ?? new RealtimeEventBus();
  const jobQueue = options.jobQueue;
  const trustProxy = options.trustProxy ?? process.env.TRUST_PROXY === 'true';
  const discardChallenges = new Map<string, { deviceId: string; expiresAtMs: number }>();
  const DISCARD_CHALLENGE_TTL_MS = 2 * 60 * 1000;
  const MAX_DISCARD_CHALLENGES = 500;
  const demoMode =
    options.demoMode ??
    (process.env.DEMO_MODE !== undefined
      ? process.env.DEMO_MODE === 'true'
      : process.env.NODE_ENV !== 'production');
  const appUrl = options.appUrl ?? process.env.APP_URL;
  const allowedOrigins = buildAllowedOrigins(appUrl);
  const ipRateLimitMax = options.ipRateLimitMax ?? 600;
  const authIpRateLimitMax = options.authIpRateLimitMax ?? 60;

  const app = new Hono();

  const MAX_TRACKED_KEYS = 10_000;
  const authAttempts = new Map<string, { fails: number; lockedUntilMs: number }>();
  const ipBuckets = new Map<string, { count: number; resetAtMs: number }>();

  function pruneExpiredBuckets(nowMs: number): void {
    if (ipBuckets.size >= MAX_TRACKED_KEYS) {
      for (const [k, v] of ipBuckets) {
        if (v.resetAtMs <= nowMs) ipBuckets.delete(k);
      }
      if (ipBuckets.size >= MAX_TRACKED_KEYS) {
        const overflow = ipBuckets.size - Math.floor(MAX_TRACKED_KEYS * 0.8);
        let removed = 0;
        for (const k of ipBuckets.keys()) {
          ipBuckets.delete(k);
          removed += 1;
          if (removed >= overflow) break;
        }
      }
    }
    if (authAttempts.size >= MAX_TRACKED_KEYS) {
      for (const [k, v] of authAttempts) {
        if (v.lockedUntilMs > 0 && v.lockedUntilMs <= nowMs) authAttempts.delete(k);
      }
      if (authAttempts.size >= MAX_TRACKED_KEYS) {
        const overflow = authAttempts.size - Math.floor(MAX_TRACKED_KEYS * 0.8);
        let removed = 0;
        for (const k of authAttempts.keys()) {
          authAttempts.delete(k);
          removed += 1;
          if (removed >= overflow) break;
        }
      }
    }
  }

  function getClientIp(c: Context): string {
    if (trustProxy) {
      const fwd = c.req.header('X-Forwarded-For');
      if (fwd) {
        const parts = fwd
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean);
        const rightmost = parts[parts.length - 1];
        if (rightmost) return rightmost;
      }
      const realIp = c.req.header('X-Real-IP')?.trim();
      if (realIp) return realIp;
    }
    try {
      const info = getConnInfo(c);
      if (info?.remote?.address) {
        return info.remote.address;
      }
    } catch {
      // Non-Node / in-memory test contexts do not expose a socket
    }
    return 'local';
  }

  function enforceIpRateLimit(c: Context, bucketPrefix: string, limit: number): void {
    const nowMs = getNow().getTime();
    pruneExpiredBuckets(nowMs);
    const key = `${bucketPrefix}:${getClientIp(c)}`;
    const existing = ipBuckets.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      ipBuckets.set(key, { count: 1, resetAtMs: nowMs + RATE_WINDOW_MS });
      return;
    }
    existing.count += 1;
    if (existing.count > limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000));
      c.header('Retry-After', String(retryAfterSeconds));
      throw new ApiError(
        'RATE_LIMITED',
        429,
        'Terlalu banyak permintaan dari alamat IP ini. Silakan tunggu sebentar.',
        { retryAfterSeconds }
      );
    }
  }

  function assertNotLocked(lockKey: string, nowMs: number) {
    const rec = authAttempts.get(lockKey);
    if (rec && rec.lockedUntilMs > nowMs) {
      const retryAfterSeconds = Math.ceil((rec.lockedUntilMs - nowMs) / 1000);
      throw new ApiError(
        'RATE_LIMITED',
        429,
        `Terlalu banyak percobaan gagal. Coba lagi dalam ${Math.ceil(retryAfterSeconds / 60)} menit.`,
        { retryAfterSeconds }
      );
    }
  }

  function recordAuthFailure(lockKey: string, nowMs: number) {
    pruneExpiredBuckets(nowMs);
    const prev = authAttempts.get(lockKey);
    const activeFails = prev && prev.lockedUntilMs <= nowMs && prev.fails >= MAX_AUTH_FAILS ? 0 : (prev?.fails ?? 0);
    const fails = activeFails + 1;
    const lockedUntilMs = fails >= MAX_AUTH_FAILS ? nowMs + LOCKOUT_MS : 0;
    authAttempts.set(lockKey, { fails, lockedUntilMs });
    if (lockedUntilMs > nowMs) {
      throw new ApiError(
        'RATE_LIMITED',
        429,
        '5 kali percobaan gagal. Akun dikunci selama 5 menit.',
        { retryAfterSeconds: LOCKOUT_MS / 1000 }
      );
    }
  }

  function clearAuthFailures(lockKey: string) {
    authAttempts.delete(lockKey);
  }

  app.use(
    '*',
    cors({
      origin: (origin) => (!origin || allowedOrigins.has(origin) ? origin : ''),
      credentials: true,
      allowHeaders: [
        'Content-Type',
        'Authorization',
        'X-Device-Token',
        'X-Device-Time',
        'X-Request-Id',
      ],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    })
  );

  app.use(
    '/api/v1/auth/*',
    bodyLimit({
      maxSize: 16 * 1024,
      onError: (c) => {
        const requestId = c.req.header('X-Request-Id') ?? randomUUID();
        return c.json(
          formatErrorBody(
            new ApiError('VALIDATION_FAILED', 413, 'Ukuran payload autentikasi melebihi batas (16 KB)'),
            requestId
          ),
          413
        );
      },
    })
  );

  app.use(
    '/api/v1/*',
    bodyLimit({
      maxSize: 512 * 1024,
      onError: (c) => {
        const requestId = c.req.header('X-Request-Id') ?? randomUUID();
        return c.json(
          formatErrorBody(
            new ApiError('VALIDATION_FAILED', 413, 'Ukuran payload melebihi batas maksimum (512 KB)'),
            requestId
          ),
          413
        );
      },
    })
  );

  app.use('*', async (c, next) => {
    const path = c.req.path;
    if (path !== '/api/v1/health') {
      enforceIpRateLimit(c, 'api', ipRateLimitMax);
      if (path.startsWith('/api/v1/auth/') && path !== '/api/v1/auth/me') {
        enforceIpRateLimit(c, 'auth', authIpRateLimitMax);
      }
    }

    const method = c.req.method.toUpperCase();
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      const origin = c.req.header('Origin');
      if (origin) {
        if (!allowedOrigins.has(origin)) {
          throw new ApiError('FORBIDDEN', 403, 'Asal permintaan (Origin) tidak diizinkan');
        }
      } else {
        const secFetchSite = c.req.header('Sec-Fetch-Site')?.trim().toLowerCase();
        if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
          throw new ApiError('FORBIDDEN', 403, 'Permintaan lintas situs tidak diizinkan');
        }
        const referer = c.req.header('Referer');
        if (referer) {
          let refererOrigin: string | null = null;
          try {
            refererOrigin = new URL(referer).origin;
          } catch {
            refererOrigin = null;
          }
          if (!refererOrigin || !allowedOrigins.has(refererOrigin)) {
            throw new ApiError('FORBIDDEN', 403, 'Asal Referer permintaan tidak diizinkan');
          }
        }
      }

      if (path.startsWith('/api/')) {
        const rawContentType = c.req.header('Content-Type') ?? '';
        const mediaType = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
        if (mediaType !== 'application/json') {
          throw new ApiError(
            'VALIDATION_FAILED',
            415,
            'Header Content-Type: application/json wajib dikirim pada permintaan mutasi'
          );
        }
      }
    }
    const requestId = c.req.header('X-Request-Id') ?? randomUUID();
    const started = Date.now();
    await next();
    c.header('X-Request-Id', requestId);
    logger.info(
      {
        requestId,
        method: c.req.method,
        path,
        status: c.res.status,
        durationMs: Date.now() - started,
        hasDeviceToken: Boolean(c.req.header('X-Device-Token')),
      },
      'http_request'
    );
  });

  app.onError((err, c) => {
    const requestId = c.req.header('X-Request-Id') ?? randomUUID();
    c.header('X-Request-Id', requestId);
    if (err instanceof ApiError) {
      return c.json(formatErrorBody(err, requestId), err.httpStatus as 400);
    }
    if (err instanceof SyntaxError) {
      const apiErr = new ApiError('VALIDATION_FAILED', 400, 'Format JSON permintaan tidak valid');
      return c.json(formatErrorBody(apiErr, requestId), 400);
    }
    if (err instanceof z.ZodError) {
      const apiErr = new ApiError('VALIDATION_FAILED', 400, 'Payload permintaan tidak valid', {
        issues: err.issues.slice(0, 15).map((issue) => ({
          path: issue.path,
          message: issue.message,
        })),
        truncated: err.issues.length > 15,
      });
      return c.json(formatErrorBody(apiErr, requestId), 400);
    }
    reportError(err, {
      requestId,
      method: c.req.method,
      path: c.req.path,
    });
    const internalErr = new ApiError('INTERNAL', 500, 'Terjadi kesalahan internal server');
    return c.json(formatErrorBody(internalErr, requestId), 500);
  });

  async function authenticateSessionToken(
    c: Context,
    opts?: { allowPosPinScope?: boolean }
  ) {
    const authHeader = c.req.header('Authorization');
    const cookieToken = extractNamedCookie(c.req.header('Cookie'), 'cc_session');
    const token = authHeader?.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : cookieToken;
    if (!token) {
      throw new ApiError('UNAUTHENTICATED', 401, 'Token autentikasi diperlukan');
    }
    const session = verifySessionToken(sessionSecret, token, getNow().getTime());
    if (!session) {
      throw new ApiError('UNAUTHENTICATED', 401, 'Sesi tidak valid atau kedaluwarsa');
    }
    if (!opts?.allowPosPinScope && session.scope === 'pos_pin') {
      throw new ApiError(
        'FORBIDDEN',
        403,
        'Token PIN kasir tidak dapat digunakan untuk akses Panel Pengelola'
      );
    }
    const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (!user || !user.active) {
      throw new ApiError('USER_INACTIVE', 403, 'Pengguna tidak aktif');
    }
    if (typeof session.sv !== 'number' || session.sv !== (user.sessionVersion ?? 1)) {
      throw new ApiError('UNAUTHENTICATED', 401, 'Sesi telah dicabut. Silakan masuk kembali.');
    }
    return user;
  }

  async function requireAdminAuth(c: Context) {
    return authenticateSessionToken(c, { allowPosPinScope: false });
  }

  async function requireDeviceAuth(deviceToken: string | undefined) {
    if (!deviceToken) {
      throw new ApiError('UNAUTHENTICATED', 401, 'Header X-Device-Token wajib dikirim');
    }
    const tokenHash = hashToken(deviceToken);
    const [device] = await db
      .select()
      .from(devices)
      .where(eq(devices.tokenHash, tokenHash))
      .limit(1);
    if (!device) {
      throw new ApiError('UNAUTHENTICATED', 401, 'Perangkat tidak dikenali');
    }
    if (device.revokedAt) {
      throw new ApiError('DEVICE_REVOKED', 401, 'Akses perangkat ini telah dicabut');
    }
    return device;
  }

  async function requireDeviceOrAdminAuth(c: Context) {
    const authHeader = c.req.header('Authorization');
    const sessionCookie = extractNamedCookie(c.req.header('Cookie'), 'cc_session');
    if (authHeader?.startsWith('Bearer ') || sessionCookie) {
      const user = await authenticateSessionToken(c, { allowPosPinScope: true });
      if (!can(user.role, 'pos:operate')) {
        throw new ApiError('FORBIDDEN', 403, `Peran ${user.role} tidak memiliki izin operasional kasir`);
      }
      return { kind: 'user' as const, user };
    }
    const deviceToken = c.req.header('X-Device-Token');
    if (deviceToken) {
      const device = await requireDeviceAuth(deviceToken);
      return { kind: 'device' as const, device };
    }
    const devCookie = extractNamedCookie(c.req.header('Cookie'), 'cc_device_session');
    if (devCookie) {
      const parsed = verifyDeviceSessionToken(sessionSecret, devCookie, getNow().getTime());
      if (parsed) {
        const [device] = await db
          .select()
          .from(devices)
          .where(eq(devices.id, parsed.deviceId))
          .limit(1);
        if (device && !device.revokedAt) {
          return { kind: 'device' as const, device };
        }
      }
    }
    throw new ApiError('UNAUTHENTICATED', 401, 'Autentikasi staf atau perangkat kasir diperlukan');
  }

  function issueDeviceSessionCookie(c: Context, deviceId: string): void {
    const exp = getNow().getTime() + SESSION_TTL_MS;
    const devToken = signDeviceSessionToken(sessionSecret, { deviceId, exp });
    setHttpOnlyCookie(
      c,
      'cc_device_session',
      devToken,
      Math.floor(SESSION_TTL_MS / 1000),
      isHttpsRequest(c, appUrl)
    );
  }

  let healthCache: { checkedAtMs: number; database: 'ok' | 'degraded' } | null = null;
  const HEALTH_CACHE_TTL_MS = 3_000;

  app.get('/api/v1/health', async (c) => {
    const nowMs = Date.now();
    let database: 'ok' | 'degraded';
    if (healthCache && nowMs - healthCache.checkedAtMs < HEALTH_CACHE_TTL_MS) {
      database = healthCache.database;
    } else {
      database = 'ok';
      try {
        await db.select({ id: settings.key }).from(settings).limit(1);
      } catch {
        database = 'degraded';
      }
      healthCache = { checkedAtMs: nowMs, database };
    }

    const ok = database === 'ok';
    return c.json(
      {
        ok,
        service: 'coffee-and-cue-api',
        version: APP_VERSION,
        database,
        redis: jobQueue ? jobQueue.status() : process.env.REDIS_URL ? 'configured' : 'local_fallback',
        demoMode,
        serverTime: getNow().toISOString(),
      },
      ok ? 200 : 503
    );
  });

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

  app.post('/api/v1/sync/push', async (c) => {
    const device = await requireDeviceAuth(c.req.header('X-Device-Token'));
    issueDeviceSessionCookie(c, device.id);
    const rawDeviceTime = c.req.header('X-Device-Time');
    if (!rawDeviceTime) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Header X-Device-Time wajib dikirim');
    }
    const deviceTime = new Date(rawDeviceTime);
    if (Number.isNaN(deviceTime.getTime())) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Format X-Device-Time tidak valid');
    }

    const rawSyncBody = (await c.req.json()) as { commands?: unknown };
    if (Array.isArray(rawSyncBody?.commands) && rawSyncBody.commands.length > 100) {
      throw new ApiError(
        'VALIDATION_FAILED',
        400,
        'Maksimal 100 perintah per batch sinkronisasi'
      );
    }
    const parsed = syncPushBodySchema.parse(rawSyncBody);
    const out = await handleSyncPush(db, {
      device,
      deviceTime,
      commands: parsed.commands as IncomingSyncCommand[],
      pendingCount: parsed.pendingCount,
      now: getNow(),
    });
    const applied = out.results.filter((r) => r.status === 'applied').length;
    const rejected = out.results.filter((r) => r.status === 'rejected').length;
    if (applied > 0) {
      const hasTableCmd = parsed.commands.some(
        (cmd) => cmd.type.startsWith('table.') || cmd.type === 'order.merge'
      );
      const hasOrderCmd = parsed.commands.some((cmd) => cmd.type.startsWith('order.'));
      const hasStockCmd = parsed.commands.some(
        (cmd) => cmd.type === 'order.pay' || cmd.type === 'order.void'
      );
      if (hasTableCmd) realtimeBus.publish('table.updated', { deviceId: device.id, applied });
      if (hasOrderCmd) realtimeBus.publish('order.updated', { deviceId: device.id, applied });
      if (hasStockCmd && jobQueue) {
        void jobQueue.enqueue('stock.lowStockCheck', { deviceId: device.id });
      }
    }
    realtimeBus.publish('sync.status', { deviceId: device.id, applied, rejected });
    return c.json(out);
  });

  app.get('/api/v1/sync/pull', async (c) => {
    const device = await requireDeviceAuth(c.req.header('X-Device-Token'));
    issueDeviceSessionCookie(c, device.id);
    const rawCursor = c.req.query('cursor') ?? '0';
    const cursor = Number(rawCursor);
    if (!Number.isInteger(cursor) || cursor < 0) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Parameter cursor harus bilangan bulat >= 0');
    }
    const out = await handleSyncPull(db, cursor, 500, device.id);
    return c.json(out);
  });

  app.get('/api/v1/public/catalog', async (c) => {
    c.header('Cache-Control', 'public, max-age=15, stale-while-revalidate=45');
    const [activeMenus, activeRates, activeTables, storeSettings] = await Promise.all([
      db
        .select({
          id: menuItems.id,
          category: menuItems.category,
          name: menuItems.name,
          price: menuItems.price,
          imageUrl: menuItems.imageUrl,
        })
        .from(menuItems)
        .where(and(eq(menuItems.active, true), isNull(menuItems.deletedAt)))
        .orderBy(asc(menuItems.createdAt), asc(menuItems.name)),
      db
        .select({
          id: ratePlans.id,
          name: ratePlans.name,
          tableType: ratePlans.tableType,
          dayType: ratePlans.dayType,
          startTime: ratePlans.startTime,
          endTime: ratePlans.endTime,
          pricePerHour: ratePlans.pricePerHour,
        })
        .from(ratePlans)
        .where(isNull(ratePlans.deletedAt))
        .orderBy(asc(ratePlans.tableType), asc(ratePlans.dayType), asc(ratePlans.startTime)),
      db
        .select({
          code: playTables.code,
          type: playTables.type,
        })
        .from(playTables)
        .where(and(eq(playTables.active, true), isNull(playTables.deletedAt)))
        .orderBy(asc(playTables.code)),
      db.select().from(settings),
    ]);

    const settingsMap = new Map(storeSettings.map((s) => [s.key, s.value]));
    const regularCount = activeTables.filter((t) => t.type === 'regular').length;
    const vipTables = activeTables.filter((t) => t.type === 'vip');

    return c.json({
      outlet: {
        name:
          (settingsMap.get('outlet_name') as string | undefined) ??
          'Coffee & Cue Makassar',
        address:
          (settingsMap.get('outlet_address') as string | undefined) ??
          'Jl. Penghibur No. 48, Losari, Makassar',
        openTime: (settingsMap.get('open_time') as string | undefined) ?? '10:00',
        closeTime: (settingsMap.get('close_time') as string | undefined) ?? '02:00',
        sessionMinimumMinutes: Number(settingsMap.get('session_minimum_minutes') ?? 60) || 60,
        sessionRoundUpMinutes: Number(settingsMap.get('session_round_up_minutes') ?? 15) || 15,
      },
      menuItems: activeMenus,
      ratePlans: activeRates,
      tables: {
        totalCount: activeTables.length,
        regularCount,
        vipCount: vipTables.length,
        vipCodes: vipTables.map((t) => t.code),
      },
    });
  });

  app.get('/api/v1/public/receipts/:token', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const token = c.req.param('token');
    if (!isValidReceiptToken(token)) {
      throw new ApiError('NOT_FOUND', 404, 'Struk tidak ditemukan');
    }
    const [order] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.receiptToken, token), eq(orders.status, 'paid')))
      .limit(1);
    if (!order) {
      throw new ApiError('NOT_FOUND', 404, 'Struk tidak ditemukan');
    }

    const [items, sessions, orderPayments, storeSettings, allTables, orderShiftRows] =
      await Promise.all([
        db
          .select()
          .from(orderItems)
          .where(and(eq(orderItems.orderId, order.id), eq(orderItems.status, 'active'))),
        db.select().from(tableSessions).where(eq(tableSessions.orderId, order.id)),
        db.select().from(payments).where(eq(payments.orderId, order.id)),
        db.select().from(settings),
        db.select({ id: playTables.id, code: playTables.code }).from(playTables),
        order.shiftId
          ? db
              .select({ userId: shifts.userId })
              .from(shifts)
              .where(eq(shifts.id, order.shiftId))
              .limit(1)
          : Promise.resolve([]),
      ]);

    const settingsMap = new Map(storeSettings.map((s) => [s.key, s.value]));
    const tableCodeById = new Map(allTables.map((t) => [t.id, t.code]));
    let cashierName: string | null = null;
    const shiftUserId = orderShiftRows[0]?.userId;
    if (shiftUserId) {
      const [cashierRow] = await db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, shiftUserId))
        .limit(1);
      cashierName = cashierRow?.name ?? null;
    }

    return c.json({
      store: {
        name:
          (settingsMap.get('outlet_name') as string | undefined) ??
          (settingsMap.get('store_name') as string | undefined) ??
          'Coffee & Cue Makassar',
        address:
          (settingsMap.get('outlet_address') as string | undefined) ??
          (settingsMap.get('store_address') as string | undefined) ??
          'Jl. Penghibur No. 48, Losari, Makassar',
      },
      receipt: {
        orderId: order.id,
        receiptToken: order.receiptToken,
        type: order.type,
        dineInTable: order.dineInTable,
        cashierName,
        status: order.status,
        subtotal: order.subtotal,
        discount: order.discount,
        service: order.service,
        tax: order.tax,
        total: order.total,
        taxBreakdown: order.taxBreakdown,
        createdAt: order.createdAt.toISOString(),
        paidAt: order.paidAt ? order.paidAt.toISOString() : null,
        items: items.map((it) => ({
          id: it.id,
          name: it.nameSnapshot,
          qty: it.qty,
          unitPrice: it.unitPrice,
          lineTotal: it.qty * it.unitPrice,
        })),
        sessions: sessions.map((s) => ({
          id: s.id,
          tableId: s.tableId,
          tableCode: tableCodeById.get(s.tableId) ?? null,
          startedAt: s.startedAt.toISOString(),
          endedAt: s.endedAt ? s.endedAt.toISOString() : null,
          amount: s.amount,
          rateBreakdown: s.rateBreakdown,
        })),
        payments: orderPayments.map((pm) => ({
          method: pm.method,
          amount: pm.amount,
          tendered: pm.tendered,
        })),
      },
    });
  });

  app.get('/api/v1/tables', async (c) => {
    await requireDeviceOrAdminAuth(c);
    const [tables, activeSessions] = await Promise.all([
      db.select().from(playTables).where(and(eq(playTables.active, true), isNull(playTables.deletedAt))),
      db.select().from(tableSessions).where(isNull(tableSessions.endedAt)),
    ]);

    const activeByTable = new Map(activeSessions.map((s) => [s.tableId, s]));
    return c.json({
      serverTime: getNow().toISOString(),
      tables: tables.map((t) => {
        const active = activeByTable.get(t.id);
        return {
          id: t.id,
          code: t.code,
          type: t.type,
          status: active ? 'occupied' : 'available',
          activeSession: active
            ? {
                id: active.id,
                orderId: active.orderId,
                startedAt: active.startedAt.toISOString(),
              }
            : null,
        };
      }),
    });
  });

  registerAdminStockRoutes(app, { db, requireAdminAuth, getNow, realtimeBus });
  registerTablesRatesRoutes(app, {
    db,
    realtimeBus,
    requireAdminAuth,
    requireDeviceOrAdminAuth,
    getNow,
  });
  registerReportsRoutes(app, { db, realtimeBus, requireAdminAuth, getNow });

  return app;
}
