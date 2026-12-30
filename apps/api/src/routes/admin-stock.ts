import type { Hono } from 'hono';
import { createAdminRouteContext, type AdminRoutesDeps } from './admin/helpers.js';
import { registerAdminMenuRoutes } from './admin/menu-routes.js';
import { registerAdminStockInventoryRoutes } from './admin/stock-routes.js';
import { registerAdminUsersSettingsRoutes } from './admin/users-settings-routes.js';

export type { AdminRoutesDeps };

export function registerAdminStockRoutes(app: Hono, deps: AdminRoutesDeps): void {
  const ctx = createAdminRouteContext(deps);
  registerAdminMenuRoutes(app, ctx);
  registerAdminStockInventoryRoutes(app, ctx);
  registerAdminUsersSettingsRoutes(app, ctx);
}
