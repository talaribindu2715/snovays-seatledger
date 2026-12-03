import crypto from 'crypto';
import { Request, Router } from 'express';
import jwt from 'jsonwebtoken';
import { Pool } from 'pg';
import { AppConfig } from '../config';
import {
  AuthenticatedRequest,
  clearAuthCookie,
  createRequireAuth,
  setAuthCookie,
  signAuthToken,
} from '../middleware/auth';
import { findOrCreateGoogleUser, getUserById, login, signup } from '../services/authService';
import { asyncHandler } from './asyncHandler';

const OAUTH_NONCE_COOKIE = 'eventra_oauth_nonce';

function resolveRequestOrigin(req: Request, config: AppConfig): string {
  if (config.appBaseUrl) {
    return config.appBaseUrl.replace(/\/+$/, '');
  }
  const host = req.get('host');
  if (!host) {
    return '';
  }
  return `${req.protocol}://${host}`;
}

function resolveGoogleCallbackUrl(req: Request, config: AppConfig): string {
  if (config.googleCallbackUrl) {
    return config.googleCallbackUrl;
  }
  const base = resolveRequestOrigin(req, config);
  return `${base}/api/auth/google/callback`;
}

function resolveSafeReturnOrigin(req: Request, config: AppConfig): string {
  const candidate = req.get('referer') || req.get('origin');
  if (candidate) {
    try {
      const url = new URL(candidate);
      const reqHost = req.get('host')?.split(':')[0];
      const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
      if (isLocal || (reqHost && url.hostname === reqHost)) {
        return url.origin;
      }
      if (config.appBaseUrl) {
        const configured = new URL(config.appBaseUrl);
        if (url.origin === configured.origin) {
          return url.origin;
        }
      }
    } catch {
      // Ignore malformed Referer/Origin headers
    }
  }
  return config.appBaseUrl ? config.appBaseUrl.replace(/\/+$/, '') : '';
}

function redirectWithAuthError(returnOrigin: string, message: string): string {
  const prefix = returnOrigin || '';
  return `${prefix}/?auth_error=${encodeURIComponent(message)}`;
}

export function createAuthRouter(pool: Pool, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config.jwtSecret);

  router.get('/providers', (_req, res) => {
    res.status(200).json({
      google: Boolean(config.googleClientId && config.googleClientSecret),
      googleQuick: true,
    });
  });

  router.post(
    '/google-quick',
    asyncHandler(async (req, res) => {
      const body = req.body ?? {};
      const user = await findOrCreateGoogleUser(pool, {
        email: typeof body.email === 'string' ? body.email : '',
        name: typeof body.name === 'string' ? body.name : '',
      });
      const token = signAuthToken(user, config.jwtSecret);
      setAuthCookie(res, token, req.secure);
      res.status(200).json({ user, token });
    })
  );

  router.get('/google', (req, res) => {
    const returnOrigin = resolveSafeReturnOrigin(req, config);
    if (!config.googleClientId || !config.googleClientSecret) {
      res.redirect(`${returnOrigin || ''}/?google_picker=1`);
      return;
    }

    const nonce = crypto.randomBytes(16).toString('hex');
    const state = jwt.sign({ nonce, returnOrigin }, config.jwtSecret, { expiresIn: '10m' });
    const callbackUrl = resolveGoogleCallbackUrl(req, config);

    res.cookie(OAUTH_NONCE_COOKIE, nonce, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
      maxAge: 10 * 60 * 1000,
      path: '/',
    });

    const params = new URLSearchParams({
      client_id: config.googleClientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });

    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });

  router.get(
    '/google/callback',
    asyncHandler(async (req, res) => {
      const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
      const stateParam = typeof req.query.state === 'string' ? req.query.state : '';
      const code = typeof req.query.code === 'string' ? req.query.code : '';
      const cookieNonce =
        typeof req.cookies?.[OAUTH_NONCE_COOKIE] === 'string' ? req.cookies[OAUTH_NONCE_COOKIE] : '';

      res.clearCookie(OAUTH_NONCE_COOKIE, { path: '/' });

      let returnOrigin = '';
      let stateNonce = '';
      try {
        const decoded = jwt.verify(stateParam, config.jwtSecret) as jwt.JwtPayload;
        stateNonce = typeof decoded.nonce === 'string' ? decoded.nonce : '';
        returnOrigin = typeof decoded.returnOrigin === 'string' ? decoded.returnOrigin : '';
      } catch {
        res.redirect(redirectWithAuthError('', 'Invalid or expired Google sign-in session. Please try again.'));
        return;
      }

      if (!cookieNonce || !stateNonce || cookieNonce !== stateNonce) {
        res.redirect(
          redirectWithAuthError(returnOrigin, 'Google sign-in state verification failed. Please try again.')
        );
        return;
      }

      if (oauthError) {
        res.redirect(
          redirectWithAuthError(returnOrigin, 'Google sign-in was cancelled or denied.')
        );
        return;
      }

      if (!code || !config.googleClientId || !config.googleClientSecret) {
        res.redirect(
          redirectWithAuthError(returnOrigin, 'Google authorization code or server configuration is missing.')
        );
        return;
      }

      const callbackUrl = resolveGoogleCallbackUrl(req, config);
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: config.googleClientId,
          client_secret: config.googleClientSecret,
          redirect_uri: callbackUrl,
          grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (!tokenRes.ok) {
        console.error('Google token exchange failed:', tokenRes.status, await tokenRes.text().catch(() => ''));
        res.redirect(
          redirectWithAuthError(returnOrigin, 'Failed to verify Google authorization code. Please try again.')
        );
        return;
      }

      const tokenJson = (await tokenRes.json()) as { access_token?: string };
      if (!tokenJson.access_token) {
        res.redirect(redirectWithAuthError(returnOrigin, 'Google did not return an access token.'));
        return;
      }

      const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        signal: AbortSignal.timeout(8000),
      });

      if (!profileRes.ok) {
        console.error('Google userinfo fetch failed:', profileRes.status);
        res.redirect(
          redirectWithAuthError(returnOrigin, 'Could not fetch your Google account profile.')
        );
        return;
      }

      const profile = (await profileRes.json()) as {
        email?: string;
        email_verified?: boolean;
        name?: string;
      };

      if (!profile.email || profile.email_verified !== true) {
        res.redirect(
          redirectWithAuthError(returnOrigin, 'Your Google account must have a verified email address.')
        );
        return;
      }

      const user = await findOrCreateGoogleUser(pool, {
        email: profile.email,
        name: typeof profile.name === 'string' ? profile.name : '',
      });

      const token = signAuthToken(user, config.jwtSecret);
      setAuthCookie(res, token, req.secure);
      res.redirect(`${returnOrigin || ''}/`);
    })
  );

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
