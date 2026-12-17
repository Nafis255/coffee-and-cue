import type { UserRole } from './enums.js';

export type PermissionAction =
  | 'pos:operate'
  | 'pos:discount_over_limit'
  | 'pos:void_paid_order'
  | 'admin:dashboard'
  | 'admin:menu_recipe'
  | 'admin:stock'
  | 'admin:tables_rates'
  | 'admin:reports'
  | 'admin:activity_logs'
  | 'admin:devices'
  | 'admin:users_settings';

const ROLE_PERMISSIONS: Record<UserRole, Set<PermissionAction>> = {
  owner: new Set<PermissionAction>([
    'pos:operate',
    'pos:discount_over_limit',
    'pos:void_paid_order',
    'admin:dashboard',
    'admin:menu_recipe',
    'admin:stock',
    'admin:tables_rates',
    'admin:reports',
    'admin:activity_logs',
    'admin:devices',
    'admin:users_settings',
  ]),
  manager: new Set<PermissionAction>([
    'pos:operate',
    'pos:discount_over_limit',
    'pos:void_paid_order',
    'admin:dashboard',
    'admin:menu_recipe',
    'admin:stock',
    'admin:tables_rates',
    'admin:reports',
    'admin:activity_logs',
    'admin:devices',
  ]),
  cashier: new Set<PermissionAction>(['pos:operate']),
  kitchen: new Set<PermissionAction>([]),
};

export function can(role: UserRole, action: PermissionAction): boolean {
  return ROLE_PERMISSIONS[role].has(action);
}
