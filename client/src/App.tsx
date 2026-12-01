import React, { useEffect, useState } from 'react';
import { getMe, logout } from './api';
import { AuthView } from './components/AuthView';
import { CreateEventForm } from './components/CreateEventForm';
import { EventsView } from './components/EventsView';
import { MyBookingsView } from './components/MyBookingsView';
import { User } from './types';

type Tab = 'events' | 'bookings' | 'create';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [tab, setTab] = useState<Tab>('events');
  const [bookingsRefreshKey, setBookingsRefreshKey] = useState(0);

  useEffect(() => {
    getMe()
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setCheckingSession(false));
  }, []);

  async function handleLogout() {
    await logout();
    setUser(null);
    setTab('events');
  }

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span>SeatLedger</span>
            <span className="brand-badge">Postgres Row-Locked Booking</span>
          </div>

          {user && (
            <>
              <nav className="nav-tabs">
                <button
                  type="button"
                  className={`btn ${tab === 'events' ? 'btn-active-tab' : 'btn-ghost'}`}
                  onClick={() => setTab('events')}
                >
                  Browse Events
                </button>
                <button
                  type="button"
                  className={`btn ${tab === 'bookings' ? 'btn-active-tab' : 'btn-ghost'}`}
                  onClick={() => setTab('bookings')}
                >
                  My Bookings & Holds
                </button>
                <button
                  type="button"
                  className={`btn ${tab === 'create' ? 'btn-active-tab' : 'btn-ghost'}`}
                  onClick={() => setTab('create')}
                >
                  Create Event
                </button>
              </nav>

              <div className="user-bar">
                <span>
                  Signed in as <strong>{user.name}</strong>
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
          <div className="card">Checking session...</div>
        ) : !user ? (
          <AuthView onAuthenticated={(u) => setUser(u)} />
        ) : (
          <>
            {tab === 'events' && (
              <EventsView
                onHoldPlaced={() => {
                  setBookingsRefreshKey((k) => k + 1);
                  setTab('bookings');
                }}
              />
            )}
            {tab === 'bookings' && <MyBookingsView key={bookingsRefreshKey} />}
            {tab === 'create' && <CreateEventForm onCreated={() => setTab('events')} />}
          </>
        )}
      </main>
    </div>
  );
}
