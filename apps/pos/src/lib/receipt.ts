import type { LocalOrder } from './db.js';
import { formatRp } from './sync.js';

export function printThermalReceipt(order: LocalOrder, width: '80mm' | '58mm' = '80mm'): void {
  const win = window.open('', '_blank', 'width=420,height=720');
  if (!win) return;

  const activeItems = order.items.filter((i) => i.status === 'active');
  const receiptUrl = `${window.location.origin}/r/${order.receiptToken}`;
  const paidDate = new Date(order.paidAt ?? order.createdAt).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const rowsHtml = activeItems
    .map(
      (it) => `
      <div class="row">
        <div class="name">${it.name}</div>
        <div class="meta"><span>${it.qty} x ${formatRp(it.unitPrice)}</span><span>${formatRp(it.qty * it.unitPrice)}</span></div>
      </div>`
    )
    .join('');

  const paymentsHtml = order.payments
    .map(
      (pm) =>
        `<div class="line"><span>Bayar (${pm.method.toUpperCase()})</span><span>${formatRp(pm.amount)}</span></div>`
    )
    .join('');

  win.document.write(`<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Struk ${order.receiptToken}</title>
  <style>
    @page { size: ${width} auto; margin: 4mm; }
    body {
      width: ${width};
      margin: 0 auto;
      padding: 8px;
      font-family: 'Courier New', monospace;
      font-size: ${width === '58mm' ? '11px' : '12px'};
      color: #111;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .hr { border-top: 1px dashed #333; margin: 8px 0; }
    .row { margin-bottom: 5px; }
    .meta, .line { display: flex; justify-content: space-between; gap: 8px; }
    .total { font-size: 14px; font-weight: 700; margin-top: 4px; }
    .small { font-size: 10px; color: #444; word-break: break-all; }
  </style>
</head>
<body>
  <div class="center">
    <div class="bold" style="font-size:15px;">COFFEE &amp; CUE MAKASSAR</div>
    <div>Jl. Pettarani No. 88, Makassar</div>
    <div>${paidDate}</div>
    <div>Token: ${order.receiptToken}</div>
  </div>
  <div class="hr"></div>
  <div>Tipe: ${order.type === 'dine_in' ? `Dine-In${order.dineInTable ? ` (${order.dineInTable})` : ''}` : 'Takeaway'}</div>
  <div class="hr"></div>
  ${rowsHtml}
  <div class="hr"></div>
  <div class="line"><span>Subtotal</span><span>${formatRp(order.subtotal)}</span></div>
  ${order.discount > 0 ? `<div class="line"><span>Diskon</span><span>-${formatRp(order.discount)}</span></div>` : ''}
  <div class="line"><span>Service (5%)</span><span>${formatRp(order.service)}</span></div>
  <div class="line"><span>PBJT (10%)</span><span>${formatRp(order.tax)}</span></div>
  <div class="line total"><span>TOTAL</span><span>${formatRp(order.total)}</span></div>
  <div class="hr"></div>
  ${paymentsHtml}
  <div class="hr"></div>
  <div class="center small">
    <div>Struk Digital:</div>
    <div>${receiptUrl}</div>
    <div style="margin-top:6px;">Terima kasih telah berkunjung!</div>
  </div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
  win.document.close();
}
