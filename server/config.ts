import dotenv from 'dotenv';

dotenv.config();

function parsePositiveInt(value: string | undefined, fallback: number, name: string): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid positive integer for ${name}: ${value}`);
  }
  return parsed;
}

export interface AppConfig {
  databaseUrl: string;
  jwtSecret: string;
  holdTtlSeconds: number;
  sweepIntervalMs: number;
  port: number;
  nodeEnv: string;
}

export function loadConfig(overrides?: Partial<AppConfig>): AppConfig {
  const databaseUrl = overrides?.databaseUrl ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required');
  }

  const nodeEnv = overrides?.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const jwtSecret = overrides?.jwtSecret ?? process.env.JWT_SECRET ?? (nodeEnv === 'test' ? 'test-jwt-secret' : '');
  if (!jwtSecret) {
    throw new Error('JWT_SECRET environment variable is required');
  }

  return {
    databaseUrl,
    jwtSecret,
    holdTtlSeconds: overrides?.holdTtlSeconds ?? parsePositiveInt(process.env.HOLD_TTL_SECONDS, 120, 'HOLD_TTL_SECONDS'),
    sweepIntervalMs: overrides?.sweepIntervalMs ?? parsePositiveInt(process.env.SWEEP_INTERVAL_MS, 15000, 'SWEEP_INTERVAL_MS'),
    port: overrides?.port ?? parsePositiveInt(process.env.PORT, 3000, 'PORT'),
    nodeEnv,
  };
}
