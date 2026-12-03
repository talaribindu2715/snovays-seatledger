import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Pool } from 'pg';
import { AuthUser, UserRole } from '../types/index.js';
import { AppError } from '../utils/errors.js';

export const AUTH_COOKIE_NAME = 'festgrid_token';

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export function signAuthToken(user: AuthUser, secret: string): string {
  return jwt.sign({ sub: user.id, role: user.role }, secret, { expiresIn: '7d' });
}

export function setAuthCookie(res: Response, token: string, isSecure: boolean): void {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE_NAME, { path: '/' });
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }
  const cookieToken = req.cookies?.[AUTH_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  return null;
}

export function createRequireAuth(pool: Pool, jwtSecret: string) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    const token = extractToken(req);
    if (!token) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    try {
      const payload = jwt.verify(token, jwtSecret) as jwt.JwtPayload;
      if (typeof payload.sub !== 'string') {
        next(new AppError(401, 'INVALID_TOKEN', 'Invalid authentication token'));
        return;
      }

      const res = await pool.query<AuthUser>(
        `SELECT id, full_name, email, role, is_active FROM users WHERE id = $1`,
        [payload.sub]
      );
      const user = res.rows[0];
      if (!user) {
        next(new AppError(401, 'UNAUTHORIZED', 'Account not found'));
        return;
      }
      if (!user.is_active) {
        next(new AppError(403, 'ACCOUNT_DISABLED', 'Your account has been deactivated by an admin'));
        return;
      }

      req.user = user;
      next();
    } catch {
      next(new AppError(401, 'INVALID_TOKEN', 'Invalid or expired authentication token'));
    }
  };
}

export function createOptionalAuth(pool: Pool, jwtSecret: string) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    const token = extractToken(req);
    if (!token) {
      next();
      return;
    }
    try {
      const payload = jwt.verify(token, jwtSecret) as jwt.JwtPayload;
      if (typeof payload.sub === 'string') {
        const res = await pool.query<AuthUser>(
          `SELECT id, full_name, email, role, is_active FROM users WHERE id = $1`,
          [payload.sub]
        );
        if (res.rows[0]?.is_active) {
          req.user = res.rows[0];
        }
      }
    } catch {
      // Optional auth ignores expired/invalid tokens
    }
    next();
  };
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new AppError(403, 'FORBIDDEN', `Requires role: ${roles.join(' or ')}`));
      return;
    }
    next();
  };
}
