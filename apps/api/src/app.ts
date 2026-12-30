import { Hono } from 'hono';
import { RealtimeEventBus } from './realtime.js';
import {
  buildAllowedOrigins,
  createSecurityContext,
  registerSecurityMiddleware,
  type CreateAppOptions,
} from './middleware/security.js';
import { registerAuthRoutes } from './routes/auth-routes.js';
import { registerPublicSyncRoutes } from './routes/public-sync-routes.js';
import { registerAdminStockRoutes } from './routes/admin-stock.js';
import { registerTablesRatesRoutes } from './routes/tables-rates.js';
import { registerReportsRoutes } from './routes/reports.js';

export type { CreateAppOptions };

export function createApp(options: CreateAppOptions) {
  const db = options.db;
  const sessionSecret = options.sessionSecret ?? process.env.SESSION_SECRET ?? 'dev-coffee-cue-secret';
  const getNow = options.now ?? (() => new Date());
  const realtimeBus = options.realtimeBus ?? new RealtimeEventBus();
  const jobQueue = options.jobQueue;
  const trustProxy = options.trustProxy ?? process.env.TRUST_PROXY === 'true';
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
  const sec = createSecurityContext({
    db,
    sessionSecret,
    getNow,
    trustProxy,
    demoMode,
    appUrl,
    allowedOrigins,
    ipRateLimitMax,
    authIpRateLimitMax,
  });

  registerSecurityMiddleware(app, sec);
  registerAuthRoutes(app, sec);
  registerPublicSyncRoutes(app, { sec, realtimeBus, jobQueue });
  registerAdminStockRoutes(app, {
    db,
    requireAdminAuth: sec.requireAdminAuth,
    getNow,
    realtimeBus,
  });
  registerTablesRatesRoutes(app, {
    db,
    realtimeBus,
    requireAdminAuth: sec.requireAdminAuth,
    requireDeviceOrAdminAuth: sec.requireDeviceOrAdminAuth,
    getNow,
  });
  registerReportsRoutes(app, {
    db,
    realtimeBus,
    requireAdminAuth: sec.requireAdminAuth,
    getNow,
  });

  return app;
}
