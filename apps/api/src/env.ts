import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    DATABASE_URL: z.string().trim().min(1).optional(),
    REDIS_URL: z.string().trim().min(1).optional(),
    SESSION_SECRET: z.string().min(12).default('dev-coffee-cue-secret'),
    JWT_SECRET: z.string().min(12).optional(),
    APP_URL: z.string().url().default('http://localhost:5177'),
    SENTRY_DSN: z
      .string()
      .trim()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    DEMO_MODE: z.enum(['true', 'false']).optional(),
    ALLOW_PRODUCTION_DEMO: z
      .enum(['true', 'false'])
      .default('false')
      .transform((val) => val === 'true'),
    DEMO_SEED_DAYS: z.coerce.number().int().min(1).max(365).default(14),
    INITIAL_OWNER_EMAIL: z
      .string()
      .trim()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined))
      .pipe(z.string().email().optional()),
    INITIAL_OWNER_PASSWORD: z
      .string()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined))
      .pipe(z.string().min(8).max(128).optional()),
    INITIAL_OWNER_NAME: z
      .string()
      .trim()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    INITIAL_OWNER_PIN: z
      .string()
      .trim()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined))
      .pipe(z.string().regex(/^\d{4,6}$/).optional()),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
    TRUST_PROXY: z
      .enum(['true', 'false'])
      .default('false')
      .transform((val) => val === 'true'),
  })
  .superRefine((val, ctx) => {
    if (val.NODE_ENV === 'production') {
      if (!val.DATABASE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL wajib diisi di lingkungan production (TDD §10.2)',
        });
      }
      if (val.DEMO_MODE === 'true' && !val.ALLOW_PRODUCTION_DEMO) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DEMO_MODE'],
          message:
            'DEMO_MODE=true dilarang di lingkungan production kecuali ALLOW_PRODUCTION_DEMO=true diset eksplisit',
        });
      }
      const placeholderSecretPattern =
        /change-?me|dev-coffee-cue|example|placeholder|^default|^secret$/i;
      if (val.SESSION_SECRET.length < 32 || placeholderSecretPattern.test(val.SESSION_SECRET)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SESSION_SECRET'],
          message:
            'SESSION_SECRET produksi harus minimal 32 karakter acak yang aman (bukan placeholder)',
        });
      }
    }
  })
  .transform((val) => ({
    ...val,
    DEMO_MODE:
      val.DEMO_MODE !== undefined ? val.DEMO_MODE === 'true' : val.NODE_ENV !== 'production',
  }));

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Validates environment variables using Zod on startup (TDD §10.2).
 * Throws a descriptive error listing every invalid/missing variable.
 */
export function parseAppEnv(rawEnv: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Konfigurasi variabel lingkungan tidak valid:\n${details}`);
  }
  return parsed.data;
}
