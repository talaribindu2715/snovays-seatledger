import { loadConfig } from '../config';
import { createPool, runSchemaMigration } from '../db/pool';

async function main() {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  try {
    await runSchemaMigration(pool);
    console.log('Database schema migration applied successfully.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
