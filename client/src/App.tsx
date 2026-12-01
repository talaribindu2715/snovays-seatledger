import React, { useEffect, useState } from 'react';
import { getMe, logout } from './api';
import { AuthView } from './components/AuthView';
import { CreateEventForm } from './components/CreateEventForm';
import { EventsView } from './components/EventsView';
import { MyBookingsView } from './components/MyBookingsView';
import { User } from './types';

type Tab = 'events' | 'bookings' | 'create';

function userInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [tab, setTab] = useState<Tab>('events');
  const [bookingsRefreshKey, setBookingsRefreshKey] = useState(0);
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);

  useEffect(() => {
    getMe()
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setCheckingSession(false));
  }, []);

  async function handleLogout() {
    await logout();
    setUser(null);
    setCreatedNotice(null);
    setTab('events');
  }

  return (
    <div>
      <header className="topbar">
        <div className="topbar-accent" />
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-icon" aria-hidden="true">
              SL
            </span>
            <span>SeatLedger</span>
            <span className="brand-badge">Live Ticketing</span>
            <span className="live-indicator" title="PostgreSQL FOR UPDATE row locking active">
              <span className="live-dot" />
              Row-Locked • Zero Oversell
            </span>
          </div>

          {user && (
            <>
              <nav className="nav-tabs" aria-label="Primary navigation">
                <button
                  type="button"
                  className={`nav-tab ${tab === 'events' ? 'nav-tab-active' : ''}`}
                  onClick={() => setTab('events')}
                >
                  Browse Events
                </button>
                <button
                  type="button"
                  className={`nav-tab ${tab === 'bookings' ? 'nav-tab-active' : ''}`}
                  onClick={() => setTab('bookings')}
                >
                  My Bookings &amp; Holds
                </button>
                <button
                  type="button"
                  className={`nav-tab ${tab === 'create' ? 'nav-tab-active' : ''}`}
                  onClick={() => {
                    setCreatedNotice(null);
                    setTab('create');
                  }}
                >
                  Create Event
                </button>
              </nav>

              <div className="user-bar">
                <span className="user-chip" title={user.email}>
                  <span className="user-avatar">{userInitials(user.name)}</span>
                  <span>{user.name}</span>
                </span>
                <button type="button" className="btn btn-ghost" onClick={handleLogout}>
                  Log Out
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <main className="container">
        {checkingSession ? (
          <div className="card">Checking your session...</div>
        ) : !user ? (
          <AuthView onAuthenticated={(u) => setUser(u)} />
        ) : (
          <>
            {tab === 'events' && (
              <EventsView
                initialNotice={createdNotice}
                onDismissNotice={() => setCreatedNotice(null)}
                onHoldChanged={() => setBookingsRefreshKey((k) => k + 1)}
                onOpenBookings={() => {
                  setBookingsRefreshKey((k) => k + 1);
                  setTab('bookings');
                }}
              />
            )}
            {tab === 'bookings' && <MyBookingsView key={bookingsRefreshKey} />}
            {tab === 'create' && (
              <CreateEventForm
                onCreated={(event) => {
                  setCreatedNotice(`Event "${event.name}" (${event.capacity} seats) is now live!`);
                  setTab('events');
                }}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
