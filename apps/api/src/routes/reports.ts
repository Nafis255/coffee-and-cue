import type { Hono } from 'hono';
import {
  createReportsRouteContext,
  csvEscape,
  getOperationalDayKey,
  type ReportsDeps,
} from './reports/helpers.js';
import { registerReportsAnalyticsRoutes } from './reports/analytics-routes.js';
import { registerReportsShiftsTaxRoutes } from './reports/shifts-tax-routes.js';
import { registerReportsOrdersAuditRoutes } from './reports/orders-audit-routes.js';

export { csvEscape, getOperationalDayKey, type ReportsDeps };

export function registerReportsRoutes(app: Hono, deps: ReportsDeps) {
  const ctx = createReportsRouteContext(deps);
  registerReportsAnalyticsRoutes(app, ctx);
  registerReportsShiftsTaxRoutes(app, ctx);
  registerReportsOrdersAuditRoutes(app, ctx);
}
