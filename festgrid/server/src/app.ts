import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import { Pool } from 'pg';
import { EnvConfig } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAdminRouter } from './routes/admin.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createBookingsRouter } from './routes/bookings.routes.js';
import { createCheckInRouter } from './routes/checkin.routes.js';
import { createEventsRouter } from './routes/events.routes.js';
import { createTransfersRouter } from './routes/transfers.routes.js';

export function createApp(pool: Pool, env: EnvConfig) {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    })
  );
  app.use(express.json());
  app.use(cookieParser());

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.status(200).json({ status: 'ok', app: 'festgrid', schema: env.DB_SCHEMA });
    } catch {
      res.status(503).json({ status: 'error', message: 'Database unavailable' });
    }
  });

  app.use('/api/auth', createAuthRouter(pool, env));
  app.use('/api/events', createEventsRouter(pool, env));
  app.use('/api/bookings', createBookingsRouter(pool, env));
  app.use('/api/transfers', createTransfersRouter(pool, env));
  app.use('/api/checkin', createCheckInRouter(pool, env));
  app.use('/api/admin', createAdminRouter(pool, env));

  // Serve built Vite SPA in production when client/dist is present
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

  app.use(errorHandler);
  return app;
}
