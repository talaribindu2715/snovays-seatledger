import bcrypt from 'bcryptjs';
import { loadEnv } from '../config/env';
import { createPool, runSchemaMigration, withTransaction } from './pool';

/**
 * Optional CLI seed script for local demos (`npm run db:seed`).
 */
async function main() {
  const env = loadEnv();
  await runSchemaMigration(env.DATABASE_URL, env.DB_SCHEMA);
  const pool = createPool(env.DATABASE_URL, env.DB_SCHEMA);

  try {
    await withTransaction(pool, async (client) => {
      const hash = await bcrypt.hash('festgrid123', 10);

      const upsert = async (fullName: string, email: string, role: string) => {
        const res = await client.query<{ id: string }>(
          `INSERT INTO users (full_name, email, password_hash, role)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name
           RETURNING id`,
          [fullName, email, hash, role]
        );
        return res.rows[0].id;
      };

      await upsert('FestGrid Admin', 'admin@festgrid.app', 'ADMIN');
      const orgId = await upsert('Maya Organizer', 'organizer@festgrid.app', 'ORGANIZER');
      await upsert('Sam Attendee', 'attendee@festgrid.app', 'ATTENDEE');

      const events = [
        {
          title: 'HyperScale Systems Conf',
          slug: 'hyperscale-systems-conf',
          category: 'Tech',
          venue: 'Spectrum Arena, Hall 1',
          daysOut: 5,
          capacity: 80,
          maxPerUser: 3,
          passLabel: 'Dev Pass • Free',
          description: 'Deep dives into Postgres locking, distributed queues, and resilient APIs.',
        },
        {
          title: 'Neon Nights Indie Fest',
          slug: 'neon-nights-indie-fest',
          category: 'Cultural',
          venue: 'Open Air Amphitheatre',
          daysOut: 9,
          capacity: 150,
          maxPerUser: 4,
          passLabel: 'Festival Pass • ₹499',
          description: 'Live synth-pop, acoustic sets, and interactive light installations.',
        },
        {
          title: 'Full-Stack UI Craft Lab',
          slug: 'fullstack-ui-craft-lab',
          category: 'Workshop',
          venue: 'Studio B, Innovation Hub',
          daysOut: 12,
          capacity: 30,
          maxPerUser: 2,
          passLabel: 'Workshop Seat • ₹299',
          description: 'Hands-on React, TypeScript, and design-system engineering workshop.',
        },
        {
          title: 'City Midnight 5K Run',
          slug: 'city-midnight-5k-run',
          category: 'Sports',
          venue: 'Lakeside Track Gate 2',
          daysOut: 16,
          capacity: 100,
          maxPerUser: 2,
          passLabel: 'Runner Bib • ₹199',
          description: 'Timed 5K community night run with hydration stations and finisher medals.',
        },
      ];

      for (const ev of events) {
        await client.query(
          `INSERT INTO events (
             organizer_id, title, slug, description, category, venue,
             event_date, total_capacity, available_capacity, max_per_user, pass_label, status
           )
           VALUES ($1, $2, $3, $4, $5, $6, NOW() + ($7 * INTERVAL '1 day'), $8, $8, $9, $10, 'PUBLISHED')
           ON CONFLICT (slug) DO NOTHING`,
          [
            orgId,
            ev.title,
            ev.slug,
            ev.description,
            ev.category,
            ev.venue,
            ev.daysOut,
            ev.capacity,
            ev.maxPerUser,
            ev.passLabel,
          ]
        );
      }
    });
    console.log('FestGrid optional CLI seed complete.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('FestGrid seed failed:', err);
  process.exit(1);
});
