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
  appBaseUrl?: string;
  googleClientId?: string;
  googleClientSecret?: string;
  googleCallbackUrl?: string;
  emailProvider?: 'resend' | 'smtp';
  resendApiKey?: string;
  smtpHost?: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser?: string;
  smtpPass?: string;
  emailFrom?: string;
}

function optionalString(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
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

  const resendApiKey = overrides?.resendApiKey ?? optionalString(process.env.RESEND_API_KEY);
  const smtpHost = overrides?.smtpHost ?? optionalString(process.env.SMTP_HOST);
  const smtpPort = overrides?.smtpPort ?? parsePositiveInt(process.env.SMTP_PORT, 587, 'SMTP_PORT');
  const smtpSecure =
    overrides?.smtpSecure ??
    (process.env.SMTP_SECURE ? process.env.SMTP_SECURE.trim().toLowerCase() === 'true' : smtpPort === 465);
  const smtpUser = overrides?.smtpUser ?? optionalString(process.env.SMTP_USER);
  const smtpPass = overrides?.smtpPass ?? optionalString(process.env.SMTP_PASS);
  const explicitProvider = optionalString(process.env.EMAIL_PROVIDER)?.toLowerCase();
  const emailProvider =
    overrides?.emailProvider ??
    (explicitProvider === 'resend' || explicitProvider === 'smtp'
      ? explicitProvider
      : resendApiKey
      ? 'resend'
      : smtpHost
      ? 'smtp'
      : undefined);

  return {
    databaseUrl,
    jwtSecret,
    holdTtlSeconds: overrides?.holdTtlSeconds ?? parsePositiveInt(process.env.HOLD_TTL_SECONDS, 120, 'HOLD_TTL_SECONDS'),
    sweepIntervalMs: overrides?.sweepIntervalMs ?? parsePositiveInt(process.env.SWEEP_INTERVAL_MS, 15000, 'SWEEP_INTERVAL_MS'),
    port: overrides?.port ?? parsePositiveInt(process.env.PORT, 3000, 'PORT'),
    nodeEnv,
    appBaseUrl: overrides?.appBaseUrl ?? optionalString(process.env.APP_BASE_URL),
    googleClientId: overrides?.googleClientId ?? optionalString(process.env.GOOGLE_CLIENT_ID),
    googleClientSecret: overrides?.googleClientSecret ?? optionalString(process.env.GOOGLE_CLIENT_SECRET),
    googleCallbackUrl: overrides?.googleCallbackUrl ?? optionalString(process.env.GOOGLE_CALLBACK_URL),
    emailProvider,
    resendApiKey,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    emailFrom: overrides?.emailFrom ?? optionalString(process.env.EMAIL_FROM) ?? smtpUser,
  };
}
