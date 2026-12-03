import { loadEnv } from '../config/env';
import { runSchemaMigration } from './pool';

async function main() {
  const env = loadEnv();
  await runSchemaMigration(env.DATABASE_URL, env.DB_SCHEMA);
  console.log(`FestGrid schema migration applied (schema: ${env.DB_SCHEMA}).`);
}

main().catch((err) => {
  console.error('FestGrid migration failed:', err);
  process.exit(1);
});
