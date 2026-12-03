import bcrypt from 'bcryptjs';
import { Pool } from 'pg';
import { AuthUser, UserRole } from '../types/index.js';
import { writeAuditLog } from '../utils/audit.js';
import { AppError, isPgErrorCode } from '../utils/errors.js';

const BCRYPT_ROUNDS = 10;

export async function registerUser(
  pool: Pool,
  input: { fullName: string; email: string; password: string; role: Extract<UserRole, 'ATTENDEE' | 'ORGANIZER'> }
): Promise<AuthUser> {
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

  try {
    const res = await pool.query<AuthUser>(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, full_name, email, role, is_active`,
      [fullName, email, passwordHash, input.role]
    );
    const user = res.rows[0];
    await writeAuditLog(pool, {
      actorId: user.id,
      action: 'USER_REGISTERED',
      entityType: 'user',
      entityId: user.id,
      metadata: { role: user.role },
    });
    return user;
  } catch (err) {
    if (isPgErrorCode(err, '23505')) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }
    throw err;
  }
}

export async function loginUser(
  pool: Pool,
  input: { email: string; password: string }
): Promise<AuthUser> {
  const email = input.email.trim().toLowerCase();
  const res = await pool.query<AuthUser & { password_hash: string }>(
    `SELECT id, full_name, email, role, is_active, password_hash
     FROM users
     WHERE email = $1`,
    [email]
  );

  const row = res.rows[0];
  if (!row) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const valid = await bcrypt.compare(input.password, row.password_hash);
  if (!valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (!row.is_active) {
    throw new AppError(403, 'ACCOUNT_DISABLED', 'Your account has been deactivated');
  }

  return {
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    role: row.role,
    is_active: row.is_active,
  };
}
