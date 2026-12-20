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
  active: boolean;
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
  revokedAt: string | null;
}

export interface ApiPlayTable {
  id: string;
  code: string;
  type: 'regular' | 'vip';
  active: boolean;
  status: 'available' | 'occupied';
}

export interface ApiRatePlan {
  id: string;
  name: string;
  tableType: 'regular' | 'vip';
  dayType: 'weekday' | 'weekend' | 'all';
  startTime: string;
  endTime: string;
  pricePerHour: number;
}

const TOKEN_KEY = 'cc_admin_token';
const USER_KEY = 'cc_admin_user';

export function getStoredSession(): { token: string; user: AuthUser } | null {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    if (!token || !rawUser) return null;
    return { token, user: JSON.parse(rawUser) as AuthUser };
  } catch {
    return null;
  }
}

export function saveSession(token: string, user: AuthUser): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function formatRp(amount: number): string {
  const neg = amount < 0;
  const abs = Math.abs(Math.round(amount));
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-Rp ' : 'Rp '}${formatted}`;
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(n);
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const session = getStoredSession();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (session?.token) {
    headers.Authorization = `Bearer ${session.token}`;
  }

  const res = await fetch(path, { ...init, headers });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error?.message ?? `Permintaan gagal (HTTP ${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  demoLogin: (role: 'owner' | 'manager') =>
    apiFetch<{ token: string; expiresAt: string; user: AuthUser }>('/api/v1/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ role }),
    }),

  getMenuItems: () => apiFetch<{ menuItems: ApiMenuItem[] }>('/api/v1/menu-items'),
  createMenuItem: (body: {
    category: string;
    name: string;
    price: number;
    taxCategory?: 'fnb' | 'hiburan' | 'hiburan_khusus';
    active?: boolean;
  }) =>
    apiFetch<{ menuItem: ApiMenuItem }>('/api/v1/menu-items', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateMenuItem: (
    id: string,
    body: Partial<{ category: string; name: string; price: number; active: boolean }>
  ) =>
    apiFetch<{ menuItem: ApiMenuItem }>(`/api/v1/menu-items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteMenuItem: (id: string) =>
    apiFetch<{ id: string }>(`/api/v1/menu-items/${id}`, { method: 'DELETE' }),
  restoreMenuItem: (id: string) =>
    apiFetch<{ menuItem: ApiMenuItem }>(`/api/v1/menu-items/${id}/restore`, { method: 'POST' }),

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

  getStockMovements: (ingredientId?: string, limit = 50) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (ingredientId) qs.set('ingredientId', ingredientId);
    return apiFetch<{ movements: ApiStockMovement[] }>(`/api/v1/stock/movements?${qs.toString()}`);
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

  getUsers: () => apiFetch<{ users: ApiUserRow[] }>('/api/v1/users'),
  createUser: (body: { name: string; role: 'owner' | 'manager' | 'cashier' | 'kitchen'; email?: string; pin?: string }) =>
    apiFetch<{ user: ApiUserRow }>('/api/v1/users', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateUser: (id: string, body: Partial<{ name: string; role: string; active: boolean; pin: string }>) =>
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
  createTable: (body: { code: string; type: 'regular' | 'vip' }) =>
    apiFetch<{ table: ApiPlayTable }>('/api/v1/tables', {
      method: 'POST',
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
  deleteRatePlan: (id: string) =>
    apiFetch<{ id: string }>(`/api/v1/rate-plans/${id}`, { method: 'DELETE' }),
};
