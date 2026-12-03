import fs from 'fs';
import path from 'path';
import { Pool, PoolClient } from 'pg';

export function createPool(databaseUrl: string): Pool {
  const isLocal =
    databaseUrl.includes('localhost') ||
    databaseUrl.includes('127.0.0.1') ||
    databaseUrl.includes('sslmode=disable');

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 20,
    idleTimeoutMillis: 20000,
    connectionTimeoutMillis: 10000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  });

  // Prevent idle TLS/network resets (e.g. Render Postgres ECONNRESET) from crashing Node
  pool.on('error', (err) => {
    console.error('PostgreSQL pool idle client error (evicting dead connection):', err.message);
  });

  return pool;
}

/**
 * Executes a callback inside a PostgreSQL transaction.
 * Automatically commits on success and rolls back on any error.
 */
export async function withTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  let socketError: Error | undefined;
  const onClientError = (err: Error) => {
    socketError = err;
    console.error('PostgreSQL transaction client error:', err.message);
  };
  client.on('error', onClientError);

  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      if (!socketError) {
        await client.query('ROLLBACK');
      }
    } catch {
      // Ignore rollback errors if connection is already broken
    }
    throw err;
  } finally {
    client.off('error', onClientError);
    client.release(socketError);
  }
}

export async function runSchemaMigration(pool: Pool): Promise<void> {
  const schemaPath = path.resolve(process.cwd(), 'sql', 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(sql);
}
