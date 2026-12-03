import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { Pool } from 'pg';
import { AppError, isPgErrorCode } from '../db/errors';
import { AuthUser } from '../middleware/auth';

const BCRYPT_ROUNDS = 10;

export interface SignupInput {
  email: string;
  name: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function signup(pool: Pool, input: SignupInput): Promise<AuthUser> {
  const email = normalizeEmail(input.email);
  const name = input.name.trim();
  const password = input.password;

  if (!email || !email.includes('@')) {
    throw new AppError(400, 'INVALID_EMAIL', 'A valid email address is required');
  }
  if (!name) {
    throw new AppError(400, 'INVALID_NAME', 'Name is required');
  }
  if (password.length < 6) {
    throw new AppError(400, 'WEAK_PASSWORD', 'Password must be at least 6 characters');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  try {
    const result = await pool.query<AuthUser>(
      `INSERT INTO users (email, name, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, email, name`,
      [email, name, passwordHash]
    );
    return result.rows[0];
  } catch (err) {
    if (isPgErrorCode(err, '23505')) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }
    throw err;
  }
}

export async function login(pool: Pool, input: LoginInput): Promise<AuthUser> {
  const email = normalizeEmail(input.email);
  const password = input.password;

  if (!email || !password) {
    throw new AppError(400, 'MISSING_CREDENTIALS', 'Email and password are required');
  }

  const result = await pool.query<AuthUser & { password_hash: string }>(
    `SELECT id, email, name, password_hash
     FROM users
     WHERE email = $1`,
    [email]
  );

  const user = result.rows[0];
  if (!user) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (user.password_hash.startsWith('!')) {
    throw new AppError(
      401,
      'GOOGLE_ACCOUNT_ONLY',
      'This account uses Google Sign-In. Click "Continue with Google" to sign in.'
    );
  }

  const matches = await bcrypt.compare(password, user.password_hash);
  if (!matches) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  return { id: user.id, email: user.email, name: user.name };
}

export async function findOrCreateGoogleUser(
  pool: Pool,
  input: { email: string; name: string }
): Promise<AuthUser> {
  const email = normalizeEmail(input.email);
  if (!email || !email.includes('@')) {
    throw new AppError(400, 'INVALID_EMAIL', 'Google account did not provide a valid email');
  }

  const fallbackName = email.split('@')[0] || 'EVENTRA Member';
  const name = input.name.trim() || fallbackName;
  const oauthPasswordSentinel = `!google-oauth:${crypto.randomBytes(32).toString('hex')}`;

  await pool.query(
    `INSERT INTO users (email, name, password_hash)
     VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING`,
    [email, name, oauthPasswordSentinel]
  );

  const existing = await pool.query<AuthUser>(
    `SELECT id, email, name FROM users WHERE email = $1`,
    [email]
  );

  if (!existing.rows[0]) {
    throw new AppError(500, 'AUTH_FAILED', 'Unable to load Google user account');
  }

  return existing.rows[0];
}

export async function getUserById(pool: Pool, userId: string): Promise<AuthUser | null> {
  const result = await pool.query<AuthUser>(
    `SELECT id, email, name FROM users WHERE id = $1`,
    [userId]
  );
  return result.rows[0] ?? null;
}
