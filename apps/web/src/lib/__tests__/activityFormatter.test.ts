import { describe, expect, it } from 'vitest';
import {
  formatActivityAction,
  formatActivityEntity,
  formatActivitySummary,
  isDestructiveActivity,
} from '../activityFormatter.js';
import { formatRp, type ApiActivityLog } from '../api.js';

function makeLog(overrides: Partial<ApiActivityLog> = {}): ApiActivityLog {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    userId: '00000001-0000-4000-8000-000000000001',
    userName: 'Andi Pratama',
    userRole: 'owner',
    approverUserId: null,
    approverName: null,
    action: 'order.void',
    entity: 'order',
    entityId: '12345678-0000-4000-8000-000000000099',
    payload: { reason: 'Pelanggan batal' },
    createdAt: '2026-12-28T02:00:00.000Z',
    ...overrides,
  };
}

describe('Admin Activity Formatter & Currency Helper', () => {
  it('translates technical action and entity codes into friendly Indonesian labels', () => {
    expect(formatActivityAction('order.void')).toBe('Pembatalan Pesanan');
    expect(formatActivityAction('stock.purchase')).toBe('Pembelian Stok Bahan');
    expect(formatActivityAction('user.update')).toBe('Ubah Akun / PIN Staf');
    expect(formatActivityEntity('play_table', 'abcdef12-0000-4000-8000-000000000001')).toContain(
      'Meja Biliar'
    );
  });

  it('flags destructive/sensitive actions accurately', () => {
    expect(isDestructiveActivity('order.void')).toBe(true);
    expect(isDestructiveActivity('device.revoke')).toBe(true);
    expect(isDestructiveActivity('menu.create')).toBe(false);
  });

  it('produces readable Indonesian summary strings and Rupiah formatting', () => {
    const summary = formatActivitySummary(
      makeLog({
        action: 'stock.purchase',
        entity: 'ingredient',
        payload: { qty: 1000, totalCost: 220_000 },
      })
    );
    expect(summary).toContain('Pembelian Stok Bahan');
    expect(formatRp(220_000)).toContain('220.000');
  });
});
