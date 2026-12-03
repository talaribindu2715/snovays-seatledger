import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { Pool } from 'pg';
import { z } from 'zod';
import { EnvConfig } from '../config/env.js';
import {
  AuthenticatedRequest,
  clearAuthCookie,
  createRequireAuth,
  setAuthCookie,
  signAuthToken,
} from '../middleware/auth.js';
import { loginUser, registerUser } from '../services/authService.js';
import { asyncHandler } from '../utils/errors.js';

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80),
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  role: z.enum(['ATTENDEE', 'ORGANIZER']).default('ATTENDEE'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

export function createAuthRouter(pool: Pool, env: EnvConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(pool, env.JWT_SECRET);

  if (env.NODE_ENV !== 'test') {
    router.use(
      rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 60,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: 'RATE_LIMITED', message: 'Too many auth requests, try again shortly.' },
      })
    );
  }

  router.post(
    '/register',
    asyncHandler(async (req, res) => {
      const input = registerSchema.parse(req.body ?? {});
      const user = await registerUser(pool, input);
      const token = signAuthToken(user, env.JWT_SECRET);
      setAuthCookie(res, token, req.secure);
      res.status(201).json({ user, token });
    })
  );

  router.post(
    '/login',
    asyncHandler(async (req, res) => {
      const input = loginSchema.parse(req.body ?? {});
      const user = await loginUser(pool, input);
      const token = signAuthToken(user, env.JWT_SECRET);
      setAuthCookie(res, token, req.secure);
      res.status(200).json({ user, token });
    })
  );

  router.post('/logout', (_req, res) => {
    clearAuthCookie(res);
    res.status(200).json({ ok: true });
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.status(200).json({ user: req.user });
  });

  return router;
}
