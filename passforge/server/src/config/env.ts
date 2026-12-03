import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DB_SCHEMA: z
    .string()
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'DB_SCHEMA must be a valid SQL identifier')
    .default('passforge'),
  JWT_SECRET: z.string().min(12, 'JWT_SECRET must be at least 12 characters'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function loadEnv(overrides?: Partial<Record<keyof EnvConfig, string | number>>): EnvConfig {
  const merged = {
    DATABASE_URL: process.env.DATABASE_URL,
    DB_SCHEMA: process.env.DB_SCHEMA ?? 'passforge',
    JWT_SECRET:
      process.env.JWT_SECRET ??
      (process.env.NODE_ENV === 'test' ? 'passforge-test-jwt-secret-key' : undefined),
    CORS_ORIGIN: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    PORT: process.env.PORT ?? 4000,
    NODE_ENV: process.env.NODE_ENV ?? 'development',
    ...overrides,
  };

  const parsed = envSchema.safeParse(merged);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}
