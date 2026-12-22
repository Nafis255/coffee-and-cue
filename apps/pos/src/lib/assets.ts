/**
 * Prefixes public asset paths with Vite BASE_URL so POS works both at `/`
 * (local dev `:5176`) and `/pos/` (production reverse proxy behind Caddy).
 */
export function posAsset(path: string): string {
  if (/^(https?:|data:|blob:)/.test(path)) return path;
  const base = import.meta.env.BASE_URL || '/';
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = path.replace(/^\.?\//, '');
  return `${cleanBase}${cleanPath}`;
}
