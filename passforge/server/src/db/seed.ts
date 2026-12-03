import bcrypt from 'bcryptjs';
import { loadEnv } from '../config/env';
import { createPool, runSchemaMigration, withTransaction } from './pool';

/**
 * Optional CLI seed script for quick local exploration.
 * Never invoked automatically by the server or UI.
 */
async function main() {
  const env = loadEnv();
  await runSchemaMigration(env.DATABASE_URL, env.DB_SCHEMA);
  const pool = createPool(env.DATABASE_URL, env.DB_SCHEMA);

  try {
    await withTransaction(pool, async (client) => {
      const passwordHash = await bcrypt.hash('passforge123', 10);

      const upsertUser = async (fullName: string, email: string, role: string) => {
        const res = await client.query<{ id: string }>(
          `INSERT INTO users (full_name, email, password_hash, role)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name
           RETURNING id`,
          [fullName, email, passwordHash, role]
        );
        return res.rows[0].id;
      };

      await upsertUser('PassForge Admin', 'admin@passforge.dev', 'ADMIN');
      const organizerId = await upsertUser('Aria Organizer', 'organizer@passforge.dev', 'ORGANIZER');
      await upsertUser('Alex Attendee', 'attendee@passforge.dev', 'ATTENDEE');

      await client.query(
        `INSERT INTO events (
           organizer_id, title, slug, description, category, venue,
           event_date, total_capacity, available_capacity, max_per_user, pass_label, status, is_featured
         )
         VALUES (
           $1,
           'Systems Summit 2026',
           'systems-summit-2026',
           'Single-track systems engineering conference with strict anti-scalping pass enforcement.',
           'Conference',
           'Civic Auditorium Hall A',
           NOW() + INTERVAL '14 days',
           120,
           120,
           4,
           'Full Access Pass',
           'PUBLISHED',
           TRUE
         )
         ON CONFLICT (slug) DO NOTHING`,
        [organizerId]
      );
    });

    console.log('Optional CLI seed completed.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
