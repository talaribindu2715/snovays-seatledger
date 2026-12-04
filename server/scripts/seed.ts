import crypto from 'crypto';
import { loadConfig } from '../config';
import { createPool, runSchemaMigration } from '../db/pool';
import {
  DEFAULT_BUS_BOARDING_POINTS,
  DEFAULT_BUS_DROPPING_POINTS,
  resolveEventTravelPoints,
} from '../services/bookingExtras';

const SEED_EVENTS = [
  {
    name: 'Interstellar IMAX — Midnight Screening',
    category: 'Movies',
    price_inr: 350,
    city: 'Bengaluru',
    venue: 'Cineplex IMAX Screen 1',
    description:
      '70mm laser IMAX revival screening with Classic front rows, Prime middle rows, and plush VIP Recliners.',
    image_url:
      'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=1200&q=80',
    daysAhead: 3,
    capacity: 60,
  },
  {
    name: 'Bengaluru to Goa Volvo Sleeper Express',
    category: 'Bus / Travel',
    price_inr: 899,
    city: 'Bengaluru',
    venue: 'Majestic Intercity Terminal Bay 4',
    description:
      'Overnight luxury AC 2+2 coach with Lower & Upper decks, window/aisle selection, and instant QR boarding.',
    image_url:
      'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&w=1200&q=80',
    daysAhead: 4,
    capacity: 36,
  },
  {
    name: 'Aurora Synthwave Live Concert',
    category: 'Concerts',
    price_inr: 799,
    city: 'Bengaluru',
    venue: 'Skyline Open Amphitheatre',
    description:
      'Electrifying sunset-to-midnight synthwave & indie electronic showcase with VIP Pit, Gold Fan Zone, and General Arena.',
    image_url:
      'https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=1200&q=80',
    daysAhead: 6,
    capacity: 60,
  },
  {
    name: 'Distributed PostgreSQL Systems Workshop',
    category: 'Workshops',
    price_inr: 499,
    city: 'Hyderabad',
    venue: 'T-Hub Innovation Studio B',
    description:
      'Hands-on engineering lab in 4-seat collaborative pods covering row-level locking, TTL seat holds, and idempotent APIs.',
    image_url:
      'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=1200&q=80',
    daysAhead: 8,
    capacity: 40,
  },
  {
    name: 'National Campus Tech & Cultural Fest',
    category: 'College Events',
    price_inr: 0,
    city: 'Kadapa',
    venue: 'Main Auditorium & Innovation Quad',
    description:
      'Free student showcase featuring live coding battles, robotics demos, indie bands, and founder fireside chats.',
    image_url:
      'https://images.unsplash.com/photo-1523580494863-6f3031224c94?auto=format&fit=crop&w=1200&q=80',
    daysAhead: 11,
    capacity: 48,
  },
  {
    name: 'Premier Twilight Derby Match',
    category: 'Sports',
    price_inr: 1200,
    city: 'Chennai',
    venue: 'Marina Championship Arena',
    description:
      'High-stakes floodlit evening clash with VIP Box, North Pavilion, and East Stand seating.',
    image_url:
      'https://images.unsplash.com/photo-1540747913346-19e32dc3e97e?auto=format&fit=crop&w=1200&q=80',
    daysAhead: 15,
    capacity: 50,
  },
  {
    name: 'Monsoon Lantern & Indie Music Festival',
    category: 'Festivals',
    price_inr: 1299,
    city: 'Goa',
    venue: 'Vagator Sunset Meadows',
    description:
      'Floating lantern sky release paired with live indie bands, acoustic sets, and VIP Pit stage zones.',
    image_url:
      'https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?auto=format&fit=crop&w=1200&q=80',
    daysAhead: 16,
    capacity: 72,
  },
  {
    name: 'Neon Horizon Electronic Music Festival',
    category: 'Festivals',
    price_inr: 1499,
    city: 'Mumbai',
    venue: 'Jio World Amphitheatre',
    description:
      'Multi-stage night festival with laser light tunnels, headline DJs, VIP Pit, and Gold Fan Zones.',
    image_url:
      'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=1200&q=80',
    daysAhead: 18,
    capacity: 80,
  },
  {
    name: 'Midnight Jazz & Acoustic Unplugged Night',
    category: 'Concerts',
    price_inr: 999,
    city: 'Hyderabad',
    venue: 'Prism Open Air Lounge',
    description:
      'Intimate late-evening live concert under stage spotlights with front-row VIP and arena seating.',
    image_url:
      'https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=1200&q=80',
    daysAhead: 21,
    capacity: 64,
  },
];

async function main() {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);

  try {
    await runSchemaMigration(pool);

    const organizerEmail = 'events@eventra.app';
    const sentinel = `!seed-organizer:${crypto.randomBytes(24).toString('hex')}`;
    await pool.query(
      `INSERT INTO users (email, name, password_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING`,
      [organizerEmail, 'EVENTRA Live', sentinel]
    );

    const orgRes = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE email = $1`,
      [organizerEmail]
    );
    const organizerId = orgRes.rows[0].id;

    const existingRes = await pool.query<{ name: string }>(`SELECT name FROM events`);
    const existingNames = new Set(existingRes.rows.map((r) => r.name.toLowerCase()));

    let insertedCount = 0;
    for (const ev of SEED_EVENTS) {
      if (existingNames.has(ev.name.toLowerCase())) {
        await pool.query(
          `UPDATE events
           SET image_url = $1
           WHERE LOWER(name) = LOWER($2)
             AND (image_url IS NULL OR TRIM(image_url) = '')`,
          [ev.image_url, ev.name]
        );
        continue;
      }
      const eventDate = new Date(Date.now() + ev.daysAhead * 24 * 60 * 60 * 1000);
      eventDate.setUTCHours(13, 30, 0, 0);

      const points = resolveEventTravelPoints({
        category: ev.category,
        name: ev.name,
        venue: ev.venue,
        description: ev.description,
      });

      await pool.query(
        `INSERT INTO events (organizer_id, name, description, venue, city, category, price_inr, event_date, capacity, boarding_points, dropping_points, image_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12)`,
        [
          organizerId,
          ev.name,
          ev.description,
          ev.venue,
          ev.city,
          ev.category,
          ev.price_inr,
          eventDate.toISOString(),
          ev.capacity,
          JSON.stringify(points.boarding_points),
          JSON.stringify(points.dropping_points),
          ev.image_url,
        ]
      );
      insertedCount++;
    }

    // Backfill Bus / Travel routes that have empty boarding/dropping points safely
    await pool.query(
      `UPDATE events
       SET boarding_points = $1::jsonb,
           dropping_points = $2::jsonb
       WHERE (LOWER(COALESCE(category, '')) LIKE '%bus%' OR LOWER(COALESCE(category, '')) LIKE '%travel%')
         AND (boarding_points IS NULL OR boarding_points = '[]'::jsonb)`,
      [
        JSON.stringify(DEFAULT_BUS_BOARDING_POINTS),
        JSON.stringify(DEFAULT_BUS_DROPPING_POINTS),
      ]
    );

    console.log(`Seed complete: inserted ${insertedCount} new EVENTRA event(s) (existing records preserved).`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
