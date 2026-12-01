import { createApp } from './app';
import { loadConfig } from './config';
import { createPool } from './db/pool';
import { sweepExpiredHolds } from './services/bookingService';

async function main() {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);

  const app = createApp(pool, config);

  const sweeperTimer: NodeJS.Timeout = setInterval(() => {
    sweepExpiredHolds(pool).catch((err) => {
      console.error('Background hold sweeper error:', err);
    });
  }, config.sweepIntervalMs);
  sweeperTimer.unref();

  const server = app.listen(config.port, () => {
    console.log(`SeatLedger server listening on port ${config.port}`);
  });

  const shutdown = async () => {
    clearInterval(sweeperTimer);
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
