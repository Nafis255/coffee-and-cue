import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { signActorProofBrowser } from '../crypto.js';
import { formatRp } from '../sync.js';

describe('@coffee-and-cue/pos crypto & formatting', () => {
  it('signActorProofBrowser matches Node HMAC-SHA256 hex digest used by apps/api', async () => {
    const key = 'demo-kasir-proof-key';
    const params = {
      mutationId: '11111111-1111-4111-8111-111111111111',
      seq: 7,
      type: 'order.create',
      actorUserId: '22222222-2222-4222-8222-222222222222',
    };
    const expected = createHmac('sha256', key)
      .update(`${params.mutationId}:${params.seq}:${params.type}:${params.actorUserId}`)
      .digest('hex');

    const actual = await signActorProofBrowser(key, params);
    expect(actual).toBe(expected);
  });

  it('formatRp formats Rupiah integers cleanly', () => {
    expect(formatRp(28000)).toBe('Rp 28.000');
    expect(formatRp(0)).toBe('Rp 0');
    expect(formatRp(-15000)).toBe('-Rp 15.000');
  });
});
