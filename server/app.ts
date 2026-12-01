import cookieParser from 'cookie-parser';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { AppConfig } from './config';
import { AppError } from './db/errors';
import { createAuthRouter } from './routes/authRoutes';
import { createBookingRouter } from './routes/bookingRoutes';
import { createEventRouter } from './routes/eventRoutes';

export function createApp(pool: Pool, config: AppConfig) {
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(cookieParser());

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.status(200).json({ status: 'ok', holdTtlSeconds: config.holdTtlSeconds });
    } catch {
      res.status(503).json({ status: 'error', message: 'Database unavailable' });
    }
  });

  app.use('/api/auth', createAuthRouter(pool, config));
  app.use('/api/events', createEventRouter(pool, config));
  app.use('/api', createBookingRouter(pool, config));

  // Serve compiled React SPA in production if client/dist exists
  const clientDistDir = path.resolve(process.cwd(), 'client', 'dist');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.status).json({ error: err.code, message: err.message });
      return;
    }

    console.error('Unhandled server error:', err);
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    });
  });

  return app;
}
