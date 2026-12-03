import { Pool } from 'pg';
import { UserRole } from '../types/index.js';
import { writeAuditLog } from '../utils/audit.js';
import { AppError, assertUuid } from '../utils/errors.js';

export async function getAdminOverview(pool: Pool) {
  const res = await pool.query<{
    total_users: number;
    total_events: number;
    published_events: number;
    confirmed_bookings: number;
    checked_in_bookings: number;
    cancelled_bookings: number;
    pending_transfers: number;
  }>(
    `SELECT
       (SELECT COUNT(*)::int FROM users) AS total_users,
       (SELECT COUNT(*)::int FROM events) AS total_events,
       (SELECT COUNT(*)::int FROM events WHERE status = 'PUBLISHED') AS published_events,
       (SELECT COUNT(*)::int FROM bookings WHERE status = 'CONFIRMED') AS confirmed_bookings,
       (SELECT COUNT(*)::int FROM bookings WHERE status = 'CHECKED_IN') AS checked_in_bookings,
       (SELECT COUNT(*)::int FROM bookings WHERE status = 'CANCELLED') AS cancelled_bookings,
       (SELECT COUNT(*)::int FROM pass_transfers WHERE status = 'PENDING') AS pending_transfers`
  );

  const row = res.rows[0];
  const validPassCount = row.confirmed_bookings + row.checked_in_bookings;
  const checkInRatePct =
    validPassCount > 0 ? Math.round((row.checked_in_bookings / validPassCount) * 100) : 0;

  return {
    ...row,
    check_in_rate_pct: checkInRatePct,
  };
}

export async function listUsers(pool: Pool) {
  const res = await pool.query(
    `SELECT id, full_name, email, role, is_active, created_at
     FROM users
     ORDER BY created_at DESC`
  );
  return res.rows;
}

export async function updateUserByAdmin(
  pool: Pool,
  targetUserId: string,
  adminId: string,
  patch: { role?: UserRole; is_active?: boolean }
) {
  assertUuid(targetUserId, 'userId');
  if (targetUserId === adminId) {
    throw new AppError(400, 'CANNOT_MODIFY_SELF', 'Admins cannot change their own active status or role here');
  }

  const existingRes = await pool.query<{ id: string; role: UserRole; is_active: boolean }>(
    `SELECT id, role, is_active FROM users WHERE id = $1`,
    [targetUserId]
  );
  const existing = existingRes.rows[0];
  if (!existing) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  const nextRole = patch.role ?? existing.role;
  const nextActive = patch.is_active ?? existing.is_active;

  const updatedRes = await pool.query(
    `UPDATE users
     SET role = $2, is_active = $3
     WHERE id = $1
     RETURNING id, full_name, email, role, is_active, created_at`,
    [targetUserId, nextRole, nextActive]
  );

  await writeAuditLog(pool, {
    actorId: adminId,
    action: 'ADMIN_USER_UPDATED',
    entityType: 'user',
    entityId: targetUserId,
    metadata: { role: nextRole, is_active: nextActive },
  });

  return updatedRes.rows[0];
}

export async function listAuditLogs(pool: Pool) {
  const res = await pool.query(
    `SELECT
       a.*,
       u.full_name AS actor_name,
       u.email AS actor_email
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.actor_id
     ORDER BY a.created_at DESC
     LIMIT 60`
  );
  return res.rows;
}
