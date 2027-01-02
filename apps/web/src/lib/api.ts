import { formatRp } from '@coffee-and-cue/shared';

export interface AuthUser {
  id: string;
  name: string;
  role: 'owner' | 'manager' | 'cashier' | 'kitchen';
  email: string | null;
}

export interface ApiRecipeLine {
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  qty: number;
  avgCostPer1000: number;
}

export interface ApiMenuItem {
  id: string;
  category: string;
  name: string;
  price: number;
  taxCategory: 'fnb' | 'hiburan' | 'hiburan_khusus';
  imageUrl?: string | null;
  active: boolean;
  deletedAt?: string | null;
  version: number;
  hpp: number;
  marginPercent: number;
  recipeLines: ApiRecipeLine[];
}

export interface ApiIngredient {
  id: string;
  name: string;
  baseUnit: string;
  avgCostPer1000: number;
  minStock: number;
  balance: number;
  isLowStock: boolean;
}

export interface ApiStockMovement {
  id: string;
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  orderId: string | null;
  userId: string;
  userName?: string | null;
  type: 'purchase' | 'sale' | 'void_return' | 'waste' | 'adjustment';
  qty: number;
  unitCostPer1000: number | null;
  note: string | null;
  createdAt: string;
}

export interface ApiUserRow {
  id: string;
  name: string;
  role: 'owner' | 'manager' | 'cashier' | 'kitchen';
  email: string | null;
  active: boolean;
  deactivatedAt: string | null;
  version: number;
  createdAt: string;
}

export interface ApiDeviceRow {
  id: string;
  name: string;
  lastSeq: number;
  lastSeenAt: string | null;
  pendingCount: number;
  rejected24h?: number;
  revokedAt: string | null;
}

export interface ApiPlayTable {
  id: string;
  code: string;
  type: 'regular' | 'vip';
  taxCategory?: 'hiburan' | 'hiburan_khusus';
  relayId?: string | null;
  active: boolean;
  version?: number;
  status: 'available' | 'occupied';
  activeSession?: {
    id: string;
    orderId: string;
    startedAt: string;
    plannedMinutes?: number | null;
  } | null;
}

export interface ApiReportSummary {
  period: { from: string; to: string; spanDays: number };
  revenue: number;
  subtotal: number;
  discount: number;
  service: number;
  tax: number;
  orderCount: number;
  avgOrderValue: number;
  fnbRevenue: number;
  tableRevenue: number;
  totalHpp: number;
  grossProfit: number;
  grossMarginPct: number;
  voidCount: number;
  voidAmount: number;
  paymentBreakdown: Array<{ method: string; count: number; amount: number }>;
  live: {
    activeTableCount: number;
    totalTableCount: number;
    lowStockCount: number;
  };
  previousPeriod: {
    from: string;
    to: string;
    revenue: number;
    orderCount: number;
    avgOrderValue: number;
    fnbRevenue: number;
    tableRevenue: number;
  };
  comparison: {
    revenueDeltaPct: number | null;
    orderCountDeltaPct: number | null;
    avgOrderValueDeltaPct: number | null;
  };
}

export interface ApiSalesTrendPoint {
  bucket: string;
  revenue: number;
  fnbRevenue: number;
  tableRevenue: number;
  orderCount: number;
  discount: number;
  tax: number;
}

export interface ApiMenuReportRow {
  menuItemId: string;
  name: string;
  category: string;
  qty: number;
  revenue: number;
  hpp: number;
  profit: number;
  marginPct: number;
}

export interface ApiTableReportRow {
  tableId: string;
  code: string;
  type: string;
  sessionCount: number;
  totalMinutes: number;
  revenue: number;
  occupancyPct: number;
}

export interface ApiTableHeatmapCell {
  dayOfWeek: number;
  hour: number;
  sessionCount: number;
  occupiedMinutes: number;
}

export interface ApiShiftSummary {
  id: string;
  userId: string;
  cashierName: string;
  deviceId: string;
  deviceName: string;
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  closingCash: number | null;
  leftInDrawer?: number | null;
  cashDrop?: number | null;
  closeNote: string | null;
}

export interface ApiShiftCashMovement {
  id: string;
  type: 'in' | 'out';
  amount: number;
  reason: string;
  userName: string;
  createdAt: string;
}

export interface ApiShiftReportDetail {
  shift: ApiShiftSummary;
  orderCount: number;
  openCount: number;
  voidCount: number;
  totalSales: number;
  cashSales: number;
  cashInTotal?: number;
  cashOutTotal?: number;
  cashMovements?: ApiShiftCashMovement[];
  expectedCash: number;
  actualCash: number | null;
  cashVariance: number | null;
  paymentsByMethod: Array<{ method: string; count: number; amount: number }>;
}

export interface ApiMonthlyTaxRow {
  month: number;
  label: string;
  orderCount: number;
  grossRevenue: number;
  discount: number;
  netBase: number;
  service: number;
  pbjtFnb: number;
  pbjtHiburan: number;
  pbjtHiburanKhusus: number;
  totalTax: number;
  totalRevenue: number;
}

export interface ApiOrderSummary {
  id: string;
  orderCode: string;
  shiftId: string;
  cashierName: string;
  deviceName: string;
  type: 'dine_in' | 'takeaway' | 'table_play';
  dineInTable: string | null;
  status: 'open' | 'paid' | 'void';
  subtotal: number;
  discount: number;
  discountReason: string | null;
  service: number;
  tax: number;
  total: number;
  voidReason: string | null;
  voidedAt: string | null;
  voidedByName: string | null;
  receiptToken: string;
  createdAt: string;
  paidAt: string | null;
  itemCount: number;
  itemNames: string[];
  paymentMethods: string[];
}

export interface ApiOrderDetail extends Omit<ApiOrderSummary, 'itemCount' | 'itemNames' | 'paymentMethods'> {
  taxBreakdown: Array<{
    category: string;
    subtotal: number;
    base: number;
    service: number;
    taxRateBps: number;
    tax: number;
    total: number;
  }>;
  items: Array<{
    id: string;
    menuItemId: string;
    name: string;
    taxCategory: string;
    qty: number;
    unitPrice: number;
    unitCost: number;
    status: string;
    voidReason: string | null;
  }>;
  sessions: Array<{
    id: string;
    tableId: string;
    tableCode: string;
    startedAt: string;
    endedAt: string | null;
    amount: number;
    rateBreakdown: unknown;
  }>;
  payments: Array<{
    id: string;
    method: string;
    amount: number;
    tendered: number | null;
    reference: string | null;
    createdAt: string;
  }>;
}

export interface ApiActivityLog {
  id: string;
  userId: string;
  userName: string;
  userRole: string | null;
  approverUserId: string | null;
  approverName: string | null;
  action: string;
  entity: string;
  entityId: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ApiRatePlan {
  id: string;
  name: string;
  tableType: 'regular' | 'vip';
  dayType: 'weekday' | 'weekend' | 'all';
  startTime: string;
  endTime: string;
  pricePerHour: number;
  version?: number;
}

const LEGACY_TOKEN_KEY = 'cc_admin_token';
const USER_KEY = 'cc_admin_user';

export function getStoredSession(): { user: AuthUser } | null {
  try {
    // Proactively purge any legacy bearer token previously stored in localStorage
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    if (!rawUser) return null;
    return { user: JSON.parse(rawUser) as AuthUser };
  } catch {
    return null;
  }
}

export function saveSession(user: AuthUser): void {
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession(): void {
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export { formatRp };

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(n);
}

export function unitCostDisplayLabel(baseUnit?: string | null): string {
  if (baseUnit === 'g') return 'kg';
  if (baseUnit === 'ml') return 'liter';
  if (baseUnit === 'pcs') return 'pcs';
  return `1.000 ${baseUnit || 'unit'}`;
}

export function toDisplayUnitCost(avgCostPer1000: number, baseUnit?: string | null): number {
  if (baseUnit === 'pcs') return Math.round(avgCostPer1000 / 1000);
  return Math.round(avgCostPer1000);
}

export function fromDisplayUnitCost(displayCost: number, baseUnit?: string | null): number {
  const safe = Math.max(0, Number.isFinite(displayCost) ? displayCost : 0);
  if (baseUnit === 'pcs') return Math.round(safe * 1000);
  return Math.round(safe);
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };

  const res = await fetch(path, { ...init, headers, credentials: 'include' });
  if (res.status === 204) {
    return undefined as T;
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 409 && data?.error?.code === 'VERSION_CONFLICT') {
      throw new Error(
        'Data ini baru saja diubah di perangkat atau tab lain. Muat ulang data terlebih dahulu sebelum menyimpan perubahan Anda.'
      );
    }
    let msg: string = data?.error?.message ?? `Permintaan gagal (HTTP ${res.status})`;
    const issues = data?.error?.details?.issues;
    if (Array.isArray(issues) && issues.length > 0 && msg === 'Payload permintaan tidak valid') {
      const first = issues[0] as { path?: Array<string | number>; message?: string };
      const field = Array.isArray(first.path) && first.path.length > 0 ? `${first.path.join('.')}: ` : '';
      if (first.message) {
        msg = `Data tidak valid (${field}${first.message})`;
      }
    }
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  getMe: () => apiFetch<{ user: AuthUser }>('/api/v1/auth/me'),
  demoLogin: (role: 'owner' | 'manager') =>
    apiFetch<{ token: string; expiresAt: string; user: AuthUser }>('/api/v1/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ role }),
    }),
  passwordLogin: (email: string, password: string) =>
    apiFetch<{ token: string; expiresAt: string; user: AuthUser }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiFetch<{ ok: boolean }>('/api/v1/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  logout: () => apiFetch<void>('/api/v1/auth/logout', { method: 'POST' }),

  getMenuItems: (includeDeleted = false) =>
    apiFetch<{ menuItems: ApiMenuItem[] }>(
      `/api/v1/menu-items${includeDeleted ? '?includeDeleted=true' : ''}`
    ),
  createMenuItem: (body: {
    category: string;
    name: string;
    price: number;
    taxCategory?: 'fnb' | 'hiburan' | 'hiburan_khusus';
    imageUrl?: string | null;
    active?: boolean;
  }) =>
    apiFetch<{ menuItem: ApiMenuItem }>('/api/v1/menu-items', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateMenuItem: (
    id: string,
    body: Partial<{
      category: string;
      name: string;
      price: number;
      taxCategory: 'fnb' | 'hiburan' | 'hiburan_khusus';
      imageUrl: string | null;
      active: boolean;
      version: number;
    }>
  ) =>
    apiFetch<{ menuItem: ApiMenuItem }>(`/api/v1/menu-items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteMenuItem: (id: string) =>
    apiFetch<{ id: string }>(`/api/v1/menu-items/${id}`, { method: 'DELETE' }),
  restoreMenuItem: (id: string) =>
    apiFetch<{ menuItem: ApiMenuItem; removedDeletedIngredients?: string[] }>(
      `/api/v1/menu-items/${id}/restore`,
      { method: 'POST', body: '{}' }
    ),

  putMenuRecipe: (id: string, lines: Array<{ ingredientId: string; qty: number }>) =>
    apiFetch<{ menuItemId: string; hpp: number; marginPercent: number }>(
      `/api/v1/menu-items/${id}/recipe`,
      {
        method: 'PUT',
        body: JSON.stringify({ lines }),
      }
    ),

  getIngredients: () => apiFetch<{ ingredients: ApiIngredient[] }>('/api/v1/ingredients'),
  createIngredient: (body: {
    name: string;
    baseUnit: string;
    avgCostPer1000: number;
    minStock: number;
  }) =>
    apiFetch<{ ingredient: ApiIngredient }>('/api/v1/ingredients', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateIngredient: (
    id: string,
    body: Partial<{ name: string; baseUnit: string; minStock: number; avgCostPer1000: number }>
  ) =>
    apiFetch<{ ingredient: ApiIngredient }>(`/api/v1/ingredients/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteIngredient: (id: string) =>
    apiFetch<{ id: string; deletedAt: string }>(`/api/v1/ingredients/${id}`, {
      method: 'DELETE',
    }),

  getStockMovements: (
    ingredientId?: string,
    limit = 50,
    cursor?: string,
    type?: 'purchase' | 'sale' | 'void_return' | 'waste' | 'adjustment'
  ) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (ingredientId) qs.set('ingredientId', ingredientId);
    if (cursor) qs.set('cursor', cursor);
    if (type) qs.set('type', type);
    return apiFetch<{
      movements: ApiStockMovement[];
      nextCursor?: string | null;
      hasMore?: boolean;
    }>(`/api/v1/stock/movements?${qs.toString()}`);
  },
  createPurchase: (body: {
    ingredientId: string;
    qty: number;
    totalCost: number;
    note?: string;
  }) =>
    apiFetch<{
      movementId: string;
      newBalance: number;
      previousAvgCostPer1000: number;
      newAvgCostPer1000: number;
    }>('/api/v1/stock/purchases', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createBatchPurchase: (body: {
    items: Array<{
      ingredientId: string;
      qty: number;
      totalCost: number;
      note?: string;
    }>;
    note?: string;
  }) =>
    apiFetch<{
      items: Array<{
        movementId: string;
        ingredientId: string;
        ingredientName: string;
        previousBalance: number;
        newBalance: number;
        previousAvgCostPer1000: number;
        newAvgCostPer1000: number;
        totalCost: number;
      }>;
      totalInvoiceCost: number;
    }>('/api/v1/stock/purchases/batch', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createWaste: (body: { ingredientId: string; qty: number; note: string }) =>
    apiFetch<{ movementId: string; newBalance: number }>('/api/v1/stock/waste', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createOpname: (body: { ingredientId: string; countedQty: number; note?: string }) =>
    apiFetch<{ movementId: string; previousBalance: number; countedQty: number; delta: number }>(
      '/api/v1/stock/opname',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  createBatchOpname: (body: {
    counts: Array<{ ingredientId: string; physicalQty: number }>;
    note?: string;
  }) =>
    apiFetch<{
      adjustments: Array<{
        movementId: string;
        ingredientId: string;
        previousBalance: number;
        countedQty: number;
        delta: number;
      }>;
    }>('/api/v1/stock/opname', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getUsers: () => apiFetch<{ users: ApiUserRow[] }>('/api/v1/users'),
  createUser: (body: {
    name: string;
    role: 'owner' | 'manager' | 'cashier' | 'kitchen';
    email?: string;
    password?: string;
    pin?: string;
  }) =>
    apiFetch<{ user: ApiUserRow }>('/api/v1/users', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateUser: (
    id: string,
    body: Partial<{
      name: string;
      role: string;
      email: string | null;
      password: string;
      active: boolean;
      pin: string;
      version: number;
    }>
  ) =>
    apiFetch<{ user: ApiUserRow }>(`/api/v1/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  getSettings: () => apiFetch<{ settings: Record<string, unknown> }>('/api/v1/settings'),
  putSetting: (key: string, value: unknown) =>
    apiFetch<{ key: string; value: unknown; version: number }>('/api/v1/settings', {
      method: 'PUT',
      body: JSON.stringify({ key, value }),
    }),
  putSettingsBulk: (entries: Array<{ key: string; value: unknown }>) =>
    apiFetch<{ updatedCount: number; updatedKeys: string[]; version: number | null }>(
      '/api/v1/settings/bulk',
      {
        method: 'PUT',
        body: JSON.stringify({ entries }),
      }
    ),

  getDevices: () => apiFetch<{ devices: ApiDeviceRow[] }>('/api/v1/devices'),
  registerDevice: (name: string) =>
    apiFetch<{ device: { id: string; name: string }; deviceToken: string }>('/api/v1/auth/devices', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  revokeDevice: (id: string) =>
    apiFetch<{ id: string; revokedAt: string }>(`/api/v1/auth/devices/${id}`, {
      method: 'DELETE',
    }),

  getLiveTables: () => apiFetch<{ tables: ApiPlayTable[] }>('/api/v1/tables/live'),
  createTable: (body: {
    code: string;
    type: 'regular' | 'vip';
    taxCategory?: 'hiburan' | 'hiburan_khusus';
    relayId?: string | null;
    active?: boolean;
  }) =>
    apiFetch<{ table: ApiPlayTable }>('/api/v1/tables', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateTable: (
    id: string,
    body: Partial<{
      code: string;
      type: 'regular' | 'vip';
      taxCategory: 'hiburan' | 'hiburan_khusus';
      relayId: string | null;
      active: boolean;
      version: number;
    }>
  ) =>
    apiFetch<{ table: ApiPlayTable }>(`/api/v1/tables/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteTable: (id: string) => apiFetch<{ id: string }>(`/api/v1/tables/${id}`, { method: 'DELETE' }),

  getRatePlans: () => apiFetch<{ ratePlans: ApiRatePlan[] }>('/api/v1/rate-plans'),
  createRatePlan: (body: {
    name: string;
    tableType: 'regular' | 'vip';
    dayType: 'weekday' | 'weekend' | 'all';
    startTime: string;
    endTime: string;
    pricePerHour: number;
  }) =>
    apiFetch<{ ratePlan: ApiRatePlan }>('/api/v1/rate-plans', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateRatePlan: (
    id: string,
    body: Partial<{
      name: string;
      tableType: 'regular' | 'vip';
      dayType: 'weekday' | 'weekend' | 'all';
      startTime: string;
      endTime: string;
      pricePerHour: number;
      version: number;
    }>
  ) =>
    apiFetch<{ ratePlan: ApiRatePlan }>(`/api/v1/rate-plans/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteRatePlan: (id: string) =>
    apiFetch<{ id: string }>(`/api/v1/rate-plans/${id}`, { method: 'DELETE' }),

  getReportSummary: (from?: string, to?: string) => {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    return apiFetch<ApiReportSummary>(`/api/v1/reports/summary${qs.toString() ? `?${qs}` : ''}`);
  },
  getReportSalesTrend: (from?: string, to?: string, granularity: 'day' | 'week' | 'month' = 'day') => {
    const qs = new URLSearchParams({ granularity });
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    return apiFetch<{
      period: { from: string; to: string };
      granularity: string;
      series: ApiSalesTrendPoint[];
      orderHeatmap?: Array<{ dayOfWeek: number; hour: number; orderCount: number; revenue: number }>;
    }>(`/api/v1/reports/sales-trend?${qs}`);
  },
  getReportMenu: (from?: string, to?: string) => {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    return apiFetch<{
      period: { from: string; to: string };
      items: ApiMenuReportRow[];
      totals: { qty: number; revenue: number; hpp: number; profit: number; marginPct: number };
    }>(`/api/v1/reports/menu${qs.toString() ? `?${qs}` : ''}`);
  },
  getReportTables: (from?: string, to?: string) => {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    return apiFetch<{
      period: { from: string; to: string };
      operatingHoursPerDay: number;
      tables: ApiTableReportRow[];
      heatmap: ApiTableHeatmapCell[];
    }>(`/api/v1/reports/tables${qs.toString() ? `?${qs}` : ''}`);
  },
  getReportShifts: (params?: number | { limit?: number; from?: string; to?: string }) => {
    const qs = new URLSearchParams();
    if (typeof params === 'number') {
      qs.set('limit', String(params));
    } else {
      qs.set('limit', String(params?.limit ?? 50));
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
    }
    return apiFetch<{ shifts: ApiShiftSummary[] }>(`/api/v1/reports/shifts?${qs.toString()}`);
  },
  getReportShiftDetail: (id: string) =>
    apiFetch<ApiShiftReportDetail>(`/api/v1/reports/shifts/${id}`),
  getReportMonthlyTax: (year: number) =>
    apiFetch<{
      year: number;
      months: ApiMonthlyTaxRow[];
      annualTotals: Omit<ApiMonthlyTaxRow, 'month' | 'label'>;
    }>(`/api/v1/reports/monthly-tax?year=${year}`),

  getOrders: (
    params?: {
      status?: string;
      type?: string;
      search?: string;
      from?: string;
      to?: string;
      limit?: number;
      cursor?: string;
    },
    signal?: AbortSignal
  ) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.type) qs.set('type', params.type);
    if (params?.search) qs.set('search', params.search);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.cursor) qs.set('cursor', params.cursor);
    return apiFetch<{
      orders: ApiOrderSummary[];
      nextCursor?: string | null;
      hasMore?: boolean;
    }>(`/api/v1/orders${qs.toString() ? `?${qs}` : ''}`, signal ? { signal } : undefined);
  },
  getOrderDetail: (id: string, signal?: AbortSignal) =>
    apiFetch<{ order: ApiOrderDetail }>(
      `/api/v1/orders/${id}`,
      signal ? { signal } : undefined
    ),
  voidOrder: (id: string, reason: string) =>
    apiFetch<{ order: { id: string; status: string; voidReason: string; stockRestored: boolean } }>(
      `/api/v1/orders/${id}/void`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ),

  getActivityLogs: (params?: {
    userId?: string;
    action?: string;
    entity?: string;
    from?: string;
    to?: string;
    limit?: number;
    cursor?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.userId) qs.set('userId', params.userId);
    if (params?.action) qs.set('action', params.action);
    if (params?.entity) qs.set('entity', params.entity);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.cursor) qs.set('cursor', params.cursor);
    return apiFetch<{ logs: ApiActivityLog[]; nextCursor: string | null }>(
      `/api/v1/activity-logs${qs.toString() ? `?${qs}` : ''}`
    );
  },

  downloadCsv: async (pathWithQuery: string, filename: string) => {
    const res = await fetch(pathWithQuery, {
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error('Gagal mengunduh berkas CSV');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
