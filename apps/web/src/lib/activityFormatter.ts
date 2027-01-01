import { formatOrderCode } from '@coffee-and-cue/shared';
import { formatNumber, formatRp, type ApiActivityLog } from './api.js';

const ACTION_LABELS: Record<string, string> = {
  'order.void': 'Pembatalan Pesanan',
  'order.item_void': 'Pembatalan Item Pesanan',
  'order.split': 'Pisah Tagihan Pesanan',
  'order.merge': 'Gabung Tagihan Pesanan',
  'order.discount': 'Pemberian Diskon',
  'order.discount_approved': 'Persetujuan Diskon',
  discount: 'Pemberian Diskon',
  'receipt.reprint': 'Cetak Ulang Struk',
  'table.create': 'Tambah Meja Biliar',
  'table.update': 'Ubah Data Meja',
  'table.delete': 'Hapus Meja Biliar',
  'table.start': 'Mulai Sesi Meja',
  'table.move': 'Pindah Meja Biliar',
  'table.end': 'Selesai Sesi Meja',
  'table.extend': 'Perpanjang Sesi Meja',
  'rate_plan.create': 'Tambah Paket Tarif',
  'rate_plan.update': 'Ubah Paket Tarif',
  'rate_plan.delete': 'Hapus Paket Tarif',
  'menu.create': 'Tambah Menu Baru',
  'menu.update': 'Ubah Data Menu',
  'menu.delete': 'Hapus Menu',
  'menu.restore': 'Pulihkan Menu',
  'recipe.update': 'Ubah Resep & HPP',
  'ingredient.create': 'Tambah Bahan Baku',
  'ingredient.update': 'Ubah Bahan Baku',
  'ingredient.delete': 'Hapus Bahan Baku',
  'stock.purchase': 'Pembelian Stok Bahan',
  'stock.waste': 'Catat Bahan Rusak / Terbuang',
  'stock.opname': 'Stok Opname',
  'shift.open': 'Buka Shift Kasir',
  'shift.cash_movement': 'Catat Kas Masuk / Keluar',
  'shift.cash_movement_deleted': 'Hapus Catatan Kas Shift',
  'shift.close': 'Tutup Shift Kasir',
  'user.create': 'Tambah Akun Staf',
  'user.update': 'Ubah Akun / PIN Staf',
  'user.change_password': 'Ubah Kata Sandi Akun',
  'settings.update': 'Ubah Pengaturan Outlet',
  'device.register': 'Daftar Perangkat Kasir',
  'device.revoke': 'Cabut Akses Perangkat',
  'device.discard': 'Buang Antrean Perangkat',
  'sync.price_mismatch': 'Penyesuaian Harga Sinkronisasi',
  'sync.clock_anomaly': 'Selisih Jam Perangkat Kasir',
};

const ENTITY_LABELS: Record<string, string> = {
  order: 'Pesanan',
  orders: 'Pesanan',
  order_item: 'Item Pesanan',
  order_items: 'Item Pesanan',
  menu_item: 'Menu',
  menu_items: 'Menu',
  recipe: 'Resep',
  recipes: 'Resep',
  ingredient: 'Bahan Baku',
  ingredients: 'Bahan Baku',
  stock_movement: 'Pergerakan Stok',
  stock_movements: 'Pergerakan Stok',
  play_table: 'Meja Biliar',
  play_tables: 'Meja Biliar',
  table: 'Meja Biliar',
  table_session: 'Sesi Meja',
  table_sessions: 'Sesi Meja',
  rate_plan: 'Paket Tarif',
  rate_plans: 'Paket Tarif',
  shift: 'Shift Kasir',
  shifts: 'Shift Kasir',
  user: 'Akun Staf',
  users: 'Akun Staf',
  setting: 'Pengaturan',
  settings: 'Pengaturan',
  device: 'Perangkat Kasir',
  devices: 'Perangkat Kasir',
};

const SETTING_KEY_LABELS: Record<string, string> = {
  outlet_name: 'Nama Outlet',
  outlet_address: 'Alamat Outlet',
  outlet_phone: 'Telepon Outlet',
  service_bps: 'Biaya Layanan (%)',
  tax_bps_fnb: 'Pajak PBJT F&B (%)',
  tax_bps_hiburan: 'Pajak PBJT Hiburan (%)',
  tax_bps_hiburan_khusus: 'Pajak PBJT Hiburan Khusus (%)',
  cashier_max_discount_bps: 'Batas Diskon Kasir (%)',
  cash_variance_note_threshold: 'Batas Catatan Selisih Kas',
  open_time: 'Jam Buka',
  close_time: 'Jam Tutup',
  day_start_hour: 'Batas Jam Hari Operasional',
  utc_offset_minutes: 'Zona Waktu Outlet',
  session_minimum_minutes: 'Durasi Minimum Meja (Menit)',
  session_round_up_minutes: 'Pembulatan Menit Meja',
  session_min_minutes: 'Durasi Minimum Meja',
  session_rounding_minutes: 'Pembulatan Menit Meja',
  holidays: 'Daftar Hari Libur',
  receipt_width_mm: 'Lebar Kertas Struk',
  pos_idle_lock_minutes: 'Kunci Otomatis Kasir (Menit)',
  qris_image_url: 'Gambar QRIS Outlet',
  qris_emv_payload: 'Kode QRIS Dinamis',
};

const BPS_SETTING_KEYS = new Set([
  'service_bps',
  'service_charge_bps',
  'tax_bps_fnb',
  'tax_bps_hiburan',
  'tax_bps_hiburan_khusus',
  'cashier_max_discount_bps',
]);

const PAYLOAD_KEY_LABELS: Record<string, string> = {
  reason: 'Alasan',
  note: 'Catatan',
  name: 'Nama',
  code: 'Kode',
  orderCode: 'Kode Pesanan',
  itemName: 'Nama Item',
  tableCode: 'Kode Meja',
  fromTableCode: 'Dari Meja',
  toTableCode: 'Ke Meja',
  deviceName: 'Perangkat',
  qty: 'Jumlah',
  quantity: 'Jumlah',
  diff: 'Selisih',
  delta: 'Selisih',
  variance: 'Selisih',
  previousBalance: 'Stok Sebelumnya',
  countedQty: 'Stok Fisik',
  totalCost: 'Total Biaya',
  total: 'Total',
  subtotal: 'Subtotal',
  discount: 'Diskon',
  amount: 'Nominal',
  previousAmount: 'Nominal Sebelumnya',
  openingCash: 'Modal Awal Kasir',
  closingCash: 'Kas Hitungan Akhir',
  leftInDrawer: 'Modal Ditinggal di Laci',
  cashDrop: 'Setoran Brankas',
  price: 'Harga',
  pricePerHour: 'Tarif/Jam',
  previousAvgCostPer1000: 'Modal Lama',
  newAvgCostPer1000: 'Modal Baru',
  avgCostPer1000: 'Modal Satuan',
  clientPrice: 'Harga di Kasir',
  commandPrice: 'Harga di Kasir',
  serverPrice: 'Harga Resmi',
  currentPrice: 'Harga Resmi',
  enforcedPrice: 'Harga Diterapkan',
  role: 'Peran',
  active: 'Status',
  category: 'Kategori',
  tableType: 'Tipe Meja',
  dayType: 'Jenis Hari',
  startTime: 'Jam Mulai',
  endTime: 'Jam Selesai',
  stockRestored: 'Stok Dikembalikan',
  wasPaid: 'Sudah Dibayar',
  closedSessions: 'Sesi Meja Ditutup',
  pinReset: 'Reset PIN',
  passwordReset: 'Reset Kata Sandi',
  lineCount: 'Jumlah Bahan Resep',
  prepaid: 'Paket Prabayar',
  addMinutes: 'Tambahan Menit',
  billedMinutes: 'Durasi Ditagih (Menit)',
  skewMinutes: 'Selisih Jam (Menit)',
  skewSeconds: 'Selisih Jam (Detik)',
  skewUsedMs: 'Selisih Jam',
  itemCount: 'Jumlah Item',
  itemsCount: 'Jumlah Item',
  count: 'Jumlah',
  key: 'Pengaturan',
  value: 'Nilai Baru',
  ingredientName: 'Bahan',
  menuName: 'Menu',
  purchaseUnit: 'Satuan Beli',
  discardedCount: 'Antrean Dibuang',
  plannedMinutes: 'Paket Durasi (Menit)',
  minutes: 'Durasi (Menit)',
  discountAmount: 'Potongan Diskon',
  discountPct: 'Diskon (%)',
  method: 'Metode Bayar',
  movementType: 'Jenis Kas',
  taxCategory: 'Kategori Pajak',
  baseUnit: 'Satuan',
  minStock: 'Stok Minimum',
};

const CURRENCY_KEYS = new Set([
  'totalCost',
  'total',
  'subtotal',
  'discount',
  'amount',
  'previousAmount',
  'openingCash',
  'closingCash',
  'leftInDrawer',
  'cashDrop',
  'price',
  'pricePerHour',
  'previousAvgCostPer1000',
  'newAvgCostPer1000',
  'avgCostPer1000',
  'clientPrice',
  'commandPrice',
  'serverPrice',
  'currentPrice',
  'enforcedPrice',
  'discountAmount',
]);

const ROLE_LABELS: Record<string, string> = {
  owner: 'Pemilik',
  manager: 'Manajer',
  cashier: 'Kasir',
  kitchen: 'Dapur',
};

const ENUM_VALUE_LABELS: Record<string, string> = {
  regular: 'Reguler',
  vip: 'VIP',
  weekday: 'Hari Kerja',
  weekend: 'Akhir Pekan',
  all: 'Semua Hari',
  fnb: 'PBJT Makanan & Minuman',
  hiburan: 'PBJT Hiburan',
  hiburan_khusus: 'PBJT Hiburan Khusus',
  cash: 'Tunai',
  qris: 'QRIS',
  debit: 'Kartu Debit',
  transfer: 'Transfer Bank',
};

function humanizeSlug(raw: string): string {
  return raw
    .replace(/[._-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function isDestructiveActivity(action: string): boolean {
  return (
    action.includes('void') ||
    action.includes('delete') ||
    action.includes('revoke') ||
    action.includes('discard') ||
    action.includes('anomaly') ||
    action.includes('mismatch')
  );
}

export function formatActivityAction(action: string): string {
  return ACTION_LABELS[action] ?? humanizeSlug(action);
}

export function formatActivityEntity(entity: string, entityId: string): string {
  const label = ENTITY_LABELS[entity] ?? humanizeSlug(entity);
  if (!entityId) return label;
  if (entity === 'setting' || entity === 'settings') {
    const settingName = SETTING_KEY_LABELS[entityId] ?? humanizeSlug(entityId);
    return `${label}: ${settingName}`;
  }
  const cleanId =
    entity === 'order'
      ? `#${formatOrderCode(entityId)}`
      : entityId.length > 10
        ? `#${entityId.slice(0, 8).toUpperCase()}`
        : entityId.toUpperCase();
  return `${label} ${cleanId}`;
}

function formatPayloadValue(
  key: string,
  value: unknown,
  parentPayload?: Record<string, unknown>
): string | null {
  if (value === null || value === undefined || value === '') return null;
  const settingKey = typeof parentPayload?.key === 'string' ? parentPayload.key : null;

  if (key === 'value' && settingKey) {
    if (BPS_SETTING_KEYS.has(settingKey) && typeof value === 'number') {
      const pct = value / 100;
      return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
    }
    if (settingKey === 'cash_variance_note_threshold' && typeof value === 'number') {
      return formatRp(value);
    }
    if (settingKey === 'receipt_width_mm' && typeof value === 'number') {
      return `${value} mm`;
    }
    if (settingKey === 'qris_image_url') {
      return 'Gambar QRIS diperbarui';
    }
    if (settingKey === 'qris_emv_payload') {
      return 'Kode QRIS dinamis diperbarui';
    }
  }

  if (typeof value === 'boolean') {
    if (key === 'active') return value ? 'Aktif' : 'Nonaktif';
    return value ? 'Ya' : 'Tidak';
  }
  if (typeof value === 'number') {
    if (CURRENCY_KEYS.has(key)) return formatRp(value);
    if (key === 'skewMinutes') return `${formatNumber(value)} menit`;
    if (key === 'skewSeconds') return `${formatNumber(value)} detik`;
    if (key === 'skewUsedMs') return `${Math.round(value / 1000)} detik`;
    return formatNumber(value);
  }
  if (typeof value === 'string') {
    if (value.startsWith('[data-image:')) return 'Gambar diperbarui';
    if (value.startsWith('[qris-emv:')) return 'Kode QRIS diperbarui';
    if (key === 'key') return SETTING_KEY_LABELS[value] ?? humanizeSlug(value);
    if (key === 'role') return ROLE_LABELS[value] ?? humanizeSlug(value);
    if (ENUM_VALUE_LABELS[value]) return ENUM_VALUE_LABELS[value];
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return 'Kosong';
    if (value.every((item) => typeof item === 'string' || typeof item === 'number')) {
      return value.slice(0, 4).join(', ') + (value.length > 4 ? ` (+${value.length - 4} lainnya)` : '');
    }
    return `${value.length} item`;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.name === 'string') return obj.name;
    if (typeof obj.code === 'string') return obj.code;
    const entries = Object.entries(obj).filter(([, v]) => v !== null && v !== undefined && v !== '');
    if (entries.length === 0) return null;
    return entries
      .slice(0, 3)
      .map(([k, v]) => {
        const subLabel = PAYLOAD_KEY_LABELS[k] ?? humanizeSlug(k);
        const subVal =
          typeof v === 'object' && v !== null
            ? Array.isArray(v)
              ? `${v.length} item`
              : 'Diperbarui'
            : String(v);
        return `${subLabel}: ${subVal}`;
      })
      .join(' · ');
  }
  return String(value);
}

export interface FormattedActivityDetail {
  key: string;
  label: string;
  value: string;
}

const IGNORED_PAYLOAD_KEYS = new Set([
  'id',
  'orderId',
  'shiftId',
  'deviceId',
  'userId',
  'approverId',
  'ingredientId',
  'menuItemId',
  'tableId',
  'sessionId',
  'movementId',
  'sourceOrderId',
  'newOrderId',
  'targetOrderId',
  'fromTableId',
  'toTableId',
  'fromSessionId',
  'toSessionId',
  'mutationId',
  'imageUrl',
  'relayId',
  'source',
  'rawOccurredAt',
  'correctedAt',
  'clampedTo',
]);

export function formatActivityDetails(
  payload: Record<string, unknown> | null | undefined
): FormattedActivityDetail[] {
  if (!payload) return [];
  const items: FormattedActivityDetail[] = [];
  for (const [k, rawVal] of Object.entries(payload)) {
    if (IGNORED_PAYLOAD_KEYS.has(k)) continue;
    const formatted = formatPayloadValue(k, rawVal, payload);
    if (!formatted) continue;
    items.push({
      key: k,
      label: PAYLOAD_KEY_LABELS[k] ?? humanizeSlug(k),
      value: formatted,
    });
  }
  return items;
}

export function formatActivitySummary(log: ApiActivityLog): string {
  const actionLabel = formatActivityAction(log.action);
  const p = log.payload ?? {};
  const subject =
    typeof p.name === 'string' && p.name
      ? p.name
      : typeof p.itemName === 'string' && p.itemName
        ? p.itemName
        : typeof p.fromTableCode === 'string' && typeof p.toTableCode === 'string'
          ? `Meja ${p.fromTableCode} -> ${p.toTableCode}`
          : typeof p.tableCode === 'string' && p.tableCode
            ? `Meja ${p.tableCode}`
            : typeof p.deviceName === 'string' && p.deviceName
              ? p.deviceName
              : typeof p.code === 'string' && p.code
                ? `Meja ${p.code}`
                : typeof p.orderCode === 'string' && p.orderCode
                  ? `#${p.orderCode}`
          : log.entity === 'setting' || log.entity === 'settings'
            ? SETTING_KEY_LABELS[log.entityId] ?? humanizeSlug(log.entityId)
            : log.entityId
              ? `#${log.entity === 'order' ? formatOrderCode(log.entityId) : log.entityId.slice(0, 8).toUpperCase()}`
              : '';
  const extra =
    typeof p.reason === 'string' && p.reason
      ? ` (${p.reason})`
      : typeof p.note === 'string' && p.note
        ? ` · ${p.note}`
        : '';
  return `${actionLabel}${subject ? ` ${subject}` : ''}${extra}`;
}
