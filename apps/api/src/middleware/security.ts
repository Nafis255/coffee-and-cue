import { randomUUID } from 'node:crypto';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { devices, users } from '@coffee-and-cue/db';
import { can } from '@coffee-and-cue/shared';
import { ApiError, formatErrorBody } from '../errors.js';
import {
  hashToken,
  signDeviceSessionToken,
  verifyDeviceSessionToken,
  verifySessionToken,
} from '../crypto.js';
import type { AppDb } from '../sync-engine.js';
import { logger, reportError } from '../observability.js';
import type { RealtimeEventBus } from '../realtime.js';
import type { JobQueueController } from '../jobs.js';

// Precomputed dummy scrypt hash to equalize timing when email does not exist (M-07)
export const DUMMY_LOGIN_SCRYPT_HASH =
  'scrypt$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000';

export const MAX_AUTH_FAILS = 5;
export const LOCKOUT_MS = 5 * 60 * 1000;
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const RATE_WINDOW_MS = 60 * 1000;
export const DEFAULT_DEMO_PASSWORD = 'CoffeeCue2026!';
export const DISCARD_CHALLENGE_TTL_MS = 2 * 60 * 1000;
export const MAX_DISCARD_CHALLENGES = 500;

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

export function extractNamedCookie(cookieHeader: string | undefined, targetName: string): string | undefined {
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

export function buildAllowedOrigins(appUrl: string | undefined): Set<string> {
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

export function isHttpsRequest(c: Context, appUrl: string | undefined): boolean {
  if (c.req.header('X-Forwarded-Proto') === 'https') return true;
  if (process.env.NODE_ENV === 'production' && (appUrl ?? '').startsWith('https://')) {
    return true;
  }
  return false;
}

export function setHttpOnlyCookie(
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

export function createSecurityContext(options: {
  db: AppDb;
  sessionSecret: string;
  getNow: () => Date;
  trustProxy: boolean;
  demoMode: boolean;
  appUrl: string | undefined;
  allowedOrigins: Set<string>;
  ipRateLimitMax: number;
  authIpRateLimitMax: number;
}) {
  const {
    db,
    sessionSecret,
    getNow,
    trustProxy,
    demoMode,
    appUrl,
    allowedOrigins,
    ipRateLimitMax,
    authIpRateLimitMax,
  } = options;
  const discardChallenges = new Map<string, { deviceId: string; expiresAtMs: number }>();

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

  return {
    db,
    sessionSecret,
    getNow,
    trustProxy,
    demoMode,
    appUrl,
    allowedOrigins,
    ipRateLimitMax,
    authIpRateLimitMax,
    discardChallenges,
    pruneExpiredBuckets,
    getClientIp,
    enforceIpRateLimit,
    assertNotLocked,
    recordAuthFailure,
    clearAuthFailures,
    authenticateSessionToken,
    requireAdminAuth,
    requireDeviceAuth,
    requireDeviceOrAdminAuth,
    issueDeviceSessionCookie,
  };
}

export type SecurityContext = ReturnType<typeof createSecurityContext>;

export function registerSecurityMiddleware(app: Hono, sec: SecurityContext): void {
  const { allowedOrigins, enforceIpRateLimit, ipRateLimitMax, authIpRateLimitMax } = sec;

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
}
