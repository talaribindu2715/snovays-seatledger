# FestGrid — Multi-Color Event Pass, Transfer & Gate Check-In Platform

FestGrid is a full-stack event pass booking, controlled transfer, and live gate check-in system built with **Node.js, Express, TypeScript, PostgreSQL (`pg`), and React + Vite**.

## Palette & Identity
- Electric Coral `#FF4D6D`, Solar Amber `#FFB703`, Hyper Violet `#7B2CBF`, and Mint Pulse `#06D6A0` on a light surface (`#FBF9FF`), paired with a custom geometric SVG logo (`FestGridLogo`).

## Core Capabilities & Guarantees
- **Attendee:** Sign up/log in, search & filter published events (`Tech`, `Cultural`, `Workshop`, `Sports`), book passes within `available_capacity` and `max_per_user` (enforced via `SELECT ... FOR UPDATE`), view QR passes (`CONFIRMED`, `CANCELLED`, `TRANSFERRED`, `CHECKED_IN`), cancel passes (restoring inventory), and request transfers.
- **Organizer:** Create & edit events (`DRAFT` / `PUBLISHED` / `CANCELLED`), inspect event pass bookings, approve/reject pass transfers (enforcing recipient `max_per_user`), and verify passes in the atomic **Gate Check-In** console (rejecting duplicate/invalid check-ins).
- **Admin:** View platform metrics, update user roles & active status, and audit key actions.

## Setup & Commands

1. **Install dependencies:**
   ```bash
   cd festgrid
   npm install
   ```

2. **Configure `.env`:**
   Copy `.env.example` to `.env` and set `DATABASE_URL`, `JWT_SECRET`, and `DB_SCHEMA=festgrid` (isolates FestGrid tables if sharing a PostgreSQL instance).

3. **Apply schema & optional seed:**
   ```bash
   npm run db:migrate
   npm run db:seed
   ```

4. **Run locally (API `:4100` + Vite `:5173`):**
   ```bash
   npm run dev
   ```

5. **Build & Run Production:**
   ```bash
   npm run build
   npm start
   ```

6. **Run Integration & Concurrency Tests:**
   ```bash
   npm test
   ```
