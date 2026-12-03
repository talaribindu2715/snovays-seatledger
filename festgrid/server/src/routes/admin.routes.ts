import { Router } from 'express';
import { Pool } from 'pg';
import { z } from 'zod';
import { EnvConfig } from '../config/env.js';
import { AuthenticatedRequest, createRequireAuth, requireRole } from '../middleware/auth.js';
import {
  getAdminOverview,
  listAuditLogs,
  listUsers,
  updateUserByAdmin,
} from '../services/adminService.js';
import { asyncHandler } from '../utils/errors.js';

const updateUserSchema = z.object({
  role: z.enum(['ATTENDEE', 'ORGANIZER', 'ADMIN']).optional(),
  is_active: z.boolean().optional(),
});

export function createAdminRouter(pool: Pool, env: EnvConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(pool, env.JWT_SECRET);

  router.use(requireAuth, requireRole('ADMIN'));

  router.get(
    '/overview',
    asyncHandler(async (_req, res) => {
      const [overview, users, auditLogs] = await Promise.all([
        getAdminOverview(pool),
        listUsers(pool),
        listAuditLogs(pool),
      ]);
      res.status(200).json({ overview, users, auditLogs });
    })
  );

  router.patch(
    '/users/:id',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const patch = updateUserSchema.parse(req.body ?? {});
      const user = await updateUserByAdmin(pool, String(req.params.id), req.user!.id, patch);
      res.status(200).json({ user });
    })
  );

  return router;
}
