import React, { useEffect, useState } from 'react';
import { getMe, logout } from './api';
import { AnalyticsView } from './components/AnalyticsView';
import { AuthView } from './components/AuthView';
import { CreateEventForm } from './components/CreateEventForm';
import { EventsView } from './components/EventsView';
import { GateCheckInView } from './components/GateCheckInView';
import { EventraLogo, SearchIcon } from './components/Icons';
import { LandingView } from './components/LandingView';
import { MyBookingsView } from './components/MyBookingsView';
import { User } from './types';

type Tab = 'home' | 'explore' | 'bookings' | 'create' | 'checkin' | 'analytics';
type PublicRoute = '/' | '/login' | '/signup';

function parsePublicRoute(pathname: string): PublicRoute {
  if (pathname === '/login') return '/login';
  if (pathname === '/signup') return '/signup';
  return '/';
}

function userInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [tab, setTab] = useState<Tab>('home');
  const [publicRoute, setPublicRoute] = useState<PublicRoute>(() =>
    parsePublicRoute(window.location.pathname)
  );
  const [pendingEventId, setPendingEventId] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem('eventra_pending_event_id');
    } catch {
      return null;
    }
  });
  const [bookingsRefreshKey, setBookingsRefreshKey] = useState(0);
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('auth_error');
  });
  const [initialGooglePicker, setInitialGooglePicker] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('google_picker') === '1';
  });

  useEffect(() => {
    if (authError || initialGooglePicker) {
      navigatePublic('/login', true);
    } else if (
      window.location.search.includes('auth_error=') ||
      window.location.search.includes('google_picker=')
    ) {
      window.history.replaceState({}, '', window.location.pathname);
    }

    getMe()
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setCheckingSession(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function handlePopState() {
      setPublicRoute(parsePublicRoute(window.location.pathname));
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  function navigatePublic(route: PublicRoute, replace = false) {
    setPublicRoute(route);
    if (window.location.pathname !== route || window.location.search) {
      if (replace) {
        window.history.replaceState({}, '', route);
      } else {
        window.history.pushState({}, '', route);
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function savePendingEvent(eventId?: string) {
    if (!eventId) return;
    setPendingEventId(eventId);
    try {
      window.sessionStorage.setItem('eventra_pending_event_id', eventId);
    } catch {
      // Ignore storage error
    }
  }

  function clearPendingEvent() {
    setPendingEventId(null);
    try {
      window.sessionStorage.removeItem('eventra_pending_event_id');
    } catch {
      // Ignore storage error
    }
  }

  async function handleLogout() {
    await logout();
    setUser(null);
    setCreatedNotice(null);
    setTab('home');
    navigatePublic('/');
  }

  const showLandingHeader = !checkingSession && !user && publicRoute === '/';
  const isSplitAuthPage = !checkingSession && !user && publicRoute !== '/';

  return (
    <div className={`sl-app-shell ${showLandingHeader ? 'sl-app-shell-dark' : ''}`}>
      {(user || showLandingHeader || checkingSession) && (
        <header className={`sl-header ${showLandingHeader ? 'sl-header-dark' : ''}`}>
          <div className="sl-header-inner">
            <button
              type="button"
              className="sl-logo-btn"
              onClick={() => {
                if (user) {
                  setTab('home');
                } else {
                  navigatePublic('/');
                }
              }}
              aria-label="EVENTRA Home"
            >
              <EventraLogo showTagline={!showLandingHeader} neon />
            </button>

            {showLandingHeader && (
              <>
                <nav className="sl-landing-nav" aria-label="Landing navigation">
                  <button
                    type="button"
                    className="sl-dark-nav-link sl-dark-nav-link-active"
                    onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  >
                    Home
                  </button>
                  <button
                    type="button"
                    className="sl-dark-nav-link"
                    onClick={() =>
                      document
                        .getElementById('popular-events')
                        ?.scrollIntoView({ behavior: 'smooth' })
                    }
                  >
                    Browse Events
                  </button>
                  <button
                    type="button"
                    className="sl-dark-nav-link"
                    onClick={() => navigatePublic('/login')}
                  >
                    My Tickets
                  </button>
                  <button
                    type="button"
                    className="sl-dark-nav-link"
                    onClick={() =>
                      document
                        .getElementById('about-eventra')
                        ?.scrollIntoView({ behavior: 'smooth' })
                    }
                  >
                    About
                  </button>
                  <button
                    type="button"
                    className="sl-dark-nav-link"
                    onClick={() =>
                      document
                        .getElementById('help-footer')
                        ?.scrollIntoView({ behavior: 'smooth' })
                    }
                  >
                    Help
                  </button>
                </nav>

                <div className="sl-user-zone">
                  <button
                    type="button"
                    className="sl-dark-icon-btn"
                    aria-label="Focus event search"
                    onClick={() => {
                      const el = document.getElementById('landing-hero-search') as HTMLInputElement | null;
                      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      setTimeout(() => el?.focus(), 220);
                    }}
                  >
                    <SearchIcon />
                  </button>
                  <button
                    type="button"
                    className="sl-btn sl-btn-dark-ghost"
                    onClick={() => navigatePublic('/login')}
                  >
                    Log In
                  </button>
                  <button
                    type="button"
                    className="sl-btn sl-btn-neon-grad"
                    onClick={() => navigatePublic('/signup')}
                  >
                    Sign Up
                  </button>
                </div>
              </>
            )}

            {user && (
              <>
                <nav className="sl-nav" aria-label="Primary navigation">
                  <button
                    type="button"
                    className={`sl-nav-item ${tab === 'home' ? 'sl-nav-item-active' : ''}`}
                    onClick={() => setTab('home')}
                  >
                    Home
                  </button>
                  <button
                    type="button"
                    className={`sl-nav-item ${tab === 'explore' ? 'sl-nav-item-active' : ''}`}
                    onClick={() => setTab('explore')}
                  >
                    Discover
                  </button>
                  <button
                    type="button"
                    className={`sl-nav-item ${tab === 'bookings' ? 'sl-nav-item-active' : ''}`}
                    onClick={() => setTab('bookings')}
                  >
                    My Passes
                  </button>
                  <button
                    type="button"
                    className={`sl-nav-item ${tab === 'create' ? 'sl-nav-item-active' : ''}`}
                    onClick={() => {
                      setCreatedNotice(null);
                      setTab('create');
                    }}
                  >
                    Host an Event
                  </button>
                  <button
                    type="button"
                    className={`sl-nav-item ${tab === 'checkin' ? 'sl-nav-item-active' : ''}`}
                    onClick={() => setTab('checkin')}
                  >
                    Gate Check-In
                  </button>
                  <button
                    type="button"
                    className={`sl-nav-item ${tab === 'analytics' ? 'sl-nav-item-active' : ''}`}
                    onClick={() => setTab('analytics')}
                  >
                    Analytics
                  </button>
                </nav>

                <div className="sl-user-zone">
                  <span className="sl-profile-chip" title={user.email}>
                    <span className="sl-avatar">{userInitials(user.name)}</span>
                    <span>{user.name}</span>
                  </span>
                  <button type="button" className="sl-btn sl-btn-ghost" onClick={handleLogout}>
                    Log Out
                  </button>
                </div>
              </>
            )}
          </div>
        </header>
      )}

      <main
        className={
          isSplitAuthPage
            ? 'sl-container sl-container-auth'
            : showLandingHeader
              ? 'sl-container sl-container-landing-dark'
              : 'sl-container'
        }
      >
        {checkingSession ? (
          <div className="sl-card">Checking your session...</div>
        ) : !user ? (
          publicRoute === '/' ? (
            <LandingView
              onNavigateAuth={(mode, bookEventId) => {
                savePendingEvent(bookEventId);
                navigatePublic(mode === 'signup' ? '/signup' : '/login');
              }}
            />
          ) : (
            <AuthView
              mode={publicRoute === '/signup' ? 'signup' : 'login'}
              onModeChange={(nextMode) =>
                navigatePublic(nextMode === 'signup' ? '/signup' : '/login')
              }
              onBackToHome={() => navigatePublic('/')}
              pendingBookingNotice={Boolean(pendingEventId)}
              initialError={authError}
              initialGooglePicker={initialGooglePicker}
              onClearInitialError={() => {
                setAuthError(null);
                setInitialGooglePicker(false);
              }}
              onAuthenticated={(u) => {
                setAuthError(null);
                setInitialGooglePicker(false);
                setUser(u);
                setTab('home');
                if (window.location.pathname !== '/') {
                  window.history.replaceState({}, '', '/');
                }
                setPublicRoute('/');
              }}
            />
          )
        ) : (
          <>
            {(tab === 'home' || tab === 'explore') && (
              <EventsView
                viewMode={tab}
                currentUserId={user.id}
                initialNotice={createdNotice}
                initialSeatMapEventId={pendingEventId}
                onClearInitialSeatMap={clearPendingEvent}
                onDismissNotice={() => setCreatedNotice(null)}
                onHoldChanged={() => setBookingsRefreshKey((k) => k + 1)}
                onOpenBookings={() => {
                  setBookingsRefreshKey((k) => k + 1);
                  setTab('bookings');
                }}
                onOpenCreate={() => {
                  setCreatedNotice(null);
                  setTab('create');
                }}
              />
            )}
            {tab === 'bookings' && <MyBookingsView key={bookingsRefreshKey} />}
            {tab === 'create' && (
              <CreateEventForm
                onCreated={(event) => {
                  setCreatedNotice(
                    `Event "${event.name}" (${event.capacity} seats) is now live on EVENTRA.`
                  );
                  setTab('home');
                }}
              />
            )}
            {tab === 'checkin' && <GateCheckInView />}
            {tab === 'analytics' && (
              <AnalyticsView
                onOpenCreate={() => {
                  setCreatedNotice(null);
                  setTab('create');
                }}
              />
            )}
          </>
        )}
      </main>

      <footer
        id="help-footer"
        className={`sl-footer ${showLandingHeader ? 'sl-footer-dark' : ''}`}
      >
        <div className="sl-footer-inner">
          <div className="sl-footer-brand">
            <EventraLogo showTagline neon />
            <p className="sl-footer-desc">
              Limited-capacity ticketing engineered with real-time PostgreSQL row locks, TTL holds,
              idempotent checkout, and QR gate verification.
            </p>
          </div>

          <div className="sl-footer-right">
            {user ? (
              <div className="sl-footer-links" role="navigation" aria-label="Footer navigation">
                <button type="button" className="sl-footer-link" onClick={() => setTab('home')}>
                  Home
                </button>
                <button type="button" className="sl-footer-link" onClick={() => setTab('explore')}>
                  Discover
                </button>
                <button type="button" className="sl-footer-link" onClick={() => setTab('bookings')}>
                  My Passes
                </button>
                <button
                  type="button"
                  className="sl-footer-link"
                  onClick={() => {
                    setCreatedNotice(null);
                    setTab('create');
                  }}
                >
                  Host an Event
                </button>
                <button type="button" className="sl-footer-link" onClick={() => setTab('checkin')}>
                  Gate Check-In
                </button>
                <button type="button" className="sl-footer-link" onClick={() => setTab('analytics')}>
                  Analytics
                </button>
              </div>
            ) : (
              <div className="sl-footer-links">
                <button
                  type="button"
                  className="sl-footer-link"
                  onClick={() => navigatePublic('/login')}
                >
                  Log In
                </button>
                <button
                  type="button"
                  className="sl-footer-link"
                  onClick={() => navigatePublic('/signup')}
                >
                  Sign Up Free
                </button>
                <span className="sl-pill sl-pill-purple">Concerts</span>
                <span className="sl-pill sl-pill-mint">Workshops</span>
                <span className="sl-pill sl-pill-amber">Festivals</span>
              </div>
            )}
            <div className="sl-footer-bottom">
              <span>© {new Date().getFullYear()} EVENTRA • Find Events. Book Moments.</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
