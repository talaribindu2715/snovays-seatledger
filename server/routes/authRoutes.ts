import { Router } from 'express';
import { Pool } from 'pg';
import { AppConfig } from '../config';
import {
  AuthenticatedRequest,
  clearAuthCookie,
  createRequireAuth,
  setAuthCookie,
  signAuthToken,
} from '../middleware/auth';
import { getUserById, login, signup } from '../services/authService';
import { asyncHandler } from './asyncHandler';

export function createAuthRouter(pool: Pool, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config.jwtSecret);

  router.post(
    '/signup',
    asyncHandler(async (req, res) => {
      const body = req.body ?? {};
      const user = await signup(pool, {
        email: typeof body.email === 'string' ? body.email : '',
        name: typeof body.name === 'string' ? body.name : '',
        password: typeof body.password === 'string' ? body.password : '',
      });
      const token = signAuthToken(user, config.jwtSecret);
      setAuthCookie(res, token, req.secure);
      res.status(201).json({ user, token });
    })
  );

  router.post(
    '/login',
    asyncHandler(async (req, res) => {
      const body = req.body ?? {};
      const user = await login(pool, {
        email: typeof body.email === 'string' ? body.email : '',
        password: typeof body.password === 'string' ? body.password : '',
      });
      const token = signAuthToken(user, config.jwtSecret);
      setAuthCookie(res, token, req.secure);
      res.status(200).json({ user, token });
    })
  );

  router.post('/logout', (_req, res) => {
    clearAuthCookie(res);
    res.status(200).json({ ok: true });
  });

  router.get(
    '/me',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const user = await getUserById(pool, req.user!.id);
      if (!user) {
        clearAuthCookie(res);
        res.status(401).json({ error: 'UNAUTHORIZED', message: 'User no longer exists' });
        return;
      }
      res.status(200).json({ user });
    })
  );

  return router;
}
