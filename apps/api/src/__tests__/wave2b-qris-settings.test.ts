import { randomUUID } from 'node:crypto';
import * as schema from '@coffee-and-cue/db';
import {
  createPgliteMigrationExecutor,
  devices,
  runVersionedMigrations,
  users,
} from '@coffee-and-cue/db';
import { createDemoStaticEmvQris } from '@coffee-and-cue/shared';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { hashSecretScrypt, hashToken } from '../crypto.js';
import type { AppDb } from '../sync-engine.js';

describe('Wave 2 Batch 2B: Static & Dynamic EMVCo QRIS Settings Validation & POS Sync (V3-HIGH-08)', () => {
  it('validates qris_image_url & qris_emv_payload in PUT /api/v1/settings and delivers them to POS /sync/pull', async () => {
    const client = new PGlite();
    await runVersionedMigrations(createPgliteMigrationExecutor(client));
    const db = drizzle(client, { schema }) as unknown as AppDb;

    try {
      const ownerId = randomUUID();
      const deviceToken = 'cc_w2b_device_token_01';

      await db.insert(users).values({
        id: ownerId,
        name: 'Owner W2B',
        role: 'owner',
        email: 'owner@w2b.local',
        passwordHash: hashSecretScrypt('OwnerPass2026!'),
        active: true,
      });

      await db.insert(devices).values({
        id: randomUUID(),
        name: 'POS Bar W2B',
        tokenHash: hashToken(deviceToken),
        lastSeq: 0,
        createdBy: ownerId,
      });

      const app = createApp({
        db,
        sessionSecret: 'wave2b-qris-settings-secret-32-chars-min!',
        demoMode: false,
        now: () => new Date('2026-06-12T06:00:00.000Z'),
      });

      const loginRes = await app.request('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'owner@w2b.local', password: 'OwnerPass2026!' }),
      });
      expect(loginRes.status).toBe(200);
      const { token: ownerToken } = (await loginRes.json()) as { token: string };
      const authHeaders = {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      };

      // Reject XSS / SVG data URI in qris_image_url
      const badSvgRes = await app.request('/api/v1/settings', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          key: 'qris_image_url',
          value: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        }),
      });
      expect(badSvgRes.status).toBe(400);

      // Reject tampered CRC-16 EMVCo QRIS payload
      const validEmv = createDemoStaticEmvQris('COFFEE & CUE MAKASSAR', 'MAKASSAR');
      const tamperedEmv = `${validEmv.slice(0, -4)}0000`;
      const badEmvRes = await app.request('/api/v1/settings', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ key: 'qris_emv_payload', value: tamperedEmv }),
      });
      expect(badEmvRes.status).toBe(400);

      // Save valid PNG data URI + valid CRC-16 EMVCo QRIS payload
      const tinyPng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0ioAAAAASUVORK5CYII=';
      const okImgRes = await app.request('/api/v1/settings', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ key: 'qris_image_url', value: tinyPng }),
      });
      expect(okImgRes.status).toBe(200);

      const okEmvRes = await app.request('/api/v1/settings', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ key: 'qris_emv_payload', value: validEmv }),
      });
      expect(okEmvRes.status).toBe(200);

      // Verify POS /api/v1/sync/pull receives both qris_image_url and qris_emv_payload
      const pullRes = await app.request('/api/v1/sync/pull?cursor=0', {
        headers: { 'X-Device-Token': deviceToken },
      });
      expect(pullRes.status).toBe(200);
      const pullBody = (await pullRes.json()) as {
        changes: { settings: Array<{ key: string; value: unknown }> };
      };
      const pulledMap = new Map(pullBody.changes.settings.map((s) => [s.key, s.value]));
      expect(pulledMap.get('qris_image_url')).toBe(tinyPng);
      expect(pulledMap.get('qris_emv_payload')).toBe(validEmv);
    } finally {
      await client.close();
    }
  });
});
