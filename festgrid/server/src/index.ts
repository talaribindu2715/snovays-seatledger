import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createPool } from './db/pool.js';

async function main() {
  const env = loadEnv();
  const pool = createPool(env.DATABASE_URL, env.DB_SCHEMA);
  const app = createApp(pool, env);

  const server = app.listen(env.PORT, () => {
    console.log(`FestGrid server listening on port ${env.PORT} (schema: ${env.DB_SCHEMA})`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start FestGrid server:', err);
  process.exit(1);
});
