import { randomBytes } from 'node:crypto';
import pino from 'pino';

const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

export const APP_VERSION = process.env.APP_VERSION ?? '0.1.0';
const SENTRY_TIMEOUT_MS = 3_000;

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (isTest ? 'silent' : 'info'),
  base: {
    service: 'coffee-and-cue-api',
    version: APP_VERSION,
  },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["set-cookie"]',
      'req.headers["x-device-token"]',
      'res.headers["set-cookie"]',
      '*.password',
      '*.currentPassword',
      '*.newPassword',
      '*.passwordHash',
      '*.pin',
      '*.pinVerifier',
      '*.pinProofKey',
      '*.previousPinProofKey',
      '*.actorProof',
      '*.approverProof',
      '*.deviceToken',
      '*.pairingToken',
      '*.token',
      '*.sessionSecret',
    ],
    remove: true,
  },
});

export interface ErrorReportContext {
  requestId: string;
  method?: string;
  path?: string;
  deviceId?: string;
  userId?: string;
}

/**
 * Logs structured unhandled error and forwards to Sentry HTTP ingest if SENTRY_DSN is set.
 * Never throws so request error handling cannot crash.
 */
export function reportError(err: unknown, ctx: ErrorReportContext): void {
  const errorObj = err instanceof Error ? err : new Error(String(err));
  logger.error(
    {
      err: {
        name: errorObj.name,
        message: errorObj.message,
        stack: errorObj.stack,
      },
      ...ctx,
    },
    'unhandled_api_error'
  );

  const dsn = process.env.SENTRY_DSN;
  if (!dsn || isTest) return;

  try {
    const parsed = new URL(dsn);
    const publicKey = parsed.username;
    const projectId = parsed.pathname.replace(/^\//, '');
    if (!publicKey || !projectId) return;

    const envelopeUrl = `${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/`;
    const eventId = randomBytes(16).toString('hex');
    const header = JSON.stringify({ event_id: eventId, dsn });
    const itemHeader = JSON.stringify({ type: 'event' });
    const payload = JSON.stringify({
      event_id: eventId,
      level: 'error',
      platform: 'node',
      release: APP_VERSION,
      environment: process.env.DEMO_MODE === 'true' ? 'demo' : process.env.NODE_ENV ?? 'production',
      tags: {
        requestId: ctx.requestId,
        ...(ctx.deviceId ? { deviceId: ctx.deviceId } : {}),
        ...(ctx.path ? { path: ctx.path } : {}),
      },
      exception: {
        values: [{ type: errorObj.name, value: errorObj.message }],
      },
    });

    void fetch(envelopeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${publicKey}`,
      },
      body: `${header}\n${itemHeader}\n${payload}\n`,
      signal: AbortSignal.timeout(SENTRY_TIMEOUT_MS),
    }).catch(() => {
      // Never block or crash on Sentry network errors
    });
  } catch {
    // Invalid DSN ignored safely
  }
}
