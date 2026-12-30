import { calculateOrderTotals } from '@coffee-and-cue/shared';
import type { LocalOrder, LocalOutletSettings, LocalTableSession } from './db.js';

export function recomputeLocalOrderTotals(
  items: LocalOrder['items'],
  sessions: LocalTableSession[],
  discount: number,
  outletSettings: LocalOutletSettings
) {
  const fnbLines = items
    .filter((it) => it.status === 'active')
    .map((it) => ({
      id: it.id,
      qty: it.qty,
      unitPrice: it.unitPrice,
      taxCategory: it.taxCategory,
      status: 'active' as const,
    }));
  const sessionLines = sessions
    .filter((s) => s.amount > 0)
    .map((s) => ({
      id: s.id,
      qty: 1,
      unitPrice: s.amount,
      taxCategory: s.taxCategory,
      status: 'active' as const,
    }));
  const allLines = [...sessionLines, ...fnbLines];
  const rawSub = allLines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  return calculateOrderTotals(allLines, Math.min(discount, rawSub), {
    serviceChargeBps: outletSettings.serviceBps,
    taxRatesBps: {
      fnb: outletSettings.taxBpsFnb,
      hiburan: outletSettings.taxBpsHiburan,
      hiburan_khusus: outletSettings.taxBpsHiburanKhusus,
    },
  });
}
