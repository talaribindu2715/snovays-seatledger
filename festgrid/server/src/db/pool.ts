import fs from 'fs';
import path from 'path';
import { Client, Pool, PoolClient } from 'pg';

function resolveSsl(databaseUrl: string) {
  const isLocal =
    databaseUrl.includes('localhost') ||
    databaseUrl.includes('127.0.0.1') ||
    databaseUrl.includes('sslmode=disable');
  return isLocal ? false : { rejectUnauthorized: false };
}

export function createPool(databaseUrl: string, dbSchema = 'festgrid'): Pool {
  return new Pool({
    connectionString: databaseUrl,
    ssl: resolveSsl(databaseUrl),
    options: dbSchema !== 'public' ? `-c search_path=${dbSchema},public` : undefined,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
}

/**
 * Executes a callback inside a PostgreSQL transaction with automatic COMMIT/ROLLBACK.
 */
export async function withTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors if connection dropped
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function runSchemaMigration(databaseUrl: string, dbSchema = 'festgrid'): Promise<void> {
  const schemaPath = path.resolve(process.cwd(), 'server', 'src', 'db', 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');

  const client = new Client({
    connectionString: databaseUrl,
    ssl: resolveSsl(databaseUrl),
  });

  await client.connect();
  try {
    await client.query('BEGIN');
    if (dbSchema !== 'public') {
      await client.query(`CREATE SCHEMA IF NOT EXISTS "${dbSchema}"`);
      await client.query(`SET LOCAL search_path TO "${dbSchema}", public`);
    }
    await client.query(sql);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}
