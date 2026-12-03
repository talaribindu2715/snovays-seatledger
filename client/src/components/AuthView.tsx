import React, { useEffect, useState } from 'react';
import {
  ApiError,
  getAuthProviders,
  listEvents,
  login,
  loginWithGoogleQuick,
  signup,
} from '../api';
import { User } from '../types';
import {
  ArrowLeftIcon,
  EventraLogo,
  EyeIcon,
  EyeOffIcon,
  GoogleIcon,
  QrCodeIcon,
  ShieldCheckIcon,
  TicketIcon,
} from './Icons';

interface GoogleAccountOption {
  email: string;
  name: string;
}

const GOOGLE_STORAGE_KEY = 'eventra_google_accounts';

const DEFAULT_GOOGLE_ACCOUNTS: GoogleAccountOption[] = [
  { name: 'Talari Bindu', email: 'talaribindu767@gmail.com' },
  { name: 'Maya Kapoor', email: 'maya.kapoor@gmail.com' },
  { name: 'Arjun Mehta', email: 'arjun.mehta@gmail.com' },
];

const AVATAR_COLORS = ['#6C3BDF', '#FF5B6E', '#16C79A', '#FFB547'];

function loadSavedGoogleAccounts(): GoogleAccountOption[] {
  try {
    const raw = window.localStorage.getItem(GOOGLE_STORAGE_KEY);
    if (!raw) return DEFAULT_GOOGLE_ACCOUNTS;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_GOOGLE_ACCOUNTS;
    const merged = new Map<string, GoogleAccountOption>();
    for (const item of parsed) {
      if (item && typeof item.email === 'string' && item.email.includes('@')) {
        const em = item.email.trim().toLowerCase();
        merged.set(em, {
          email: em,
          name:
            typeof item.name === 'string' && item.name.trim()
              ? item.name.trim()
              : em.split('@')[0],
        });
      }
    }
    for (const def of DEFAULT_GOOGLE_ACCOUNTS) {
      if (!merged.has(def.email)) {
        merged.set(def.email, def);
      }
    }
    return Array.from(merged.values()).slice(0, 6);
  } catch {
    return DEFAULT_GOOGLE_ACCOUNTS;
  }
}

function saveGoogleAccount(account: GoogleAccountOption): GoogleAccountOption[] {
  const email = account.email.trim().toLowerCase();
  const name = account.name.trim() || email.split('@')[0] || 'EVENTRA Member';
  const existing = loadSavedGoogleAccounts().filter((a) => a.email !== email);
  const next = [{ email, name }, ...existing].slice(0, 6);
  try {
    window.localStorage.setItem(GOOGLE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

function getAccountInitial(name: string, email: string): string {
  const src = name.trim() || email.trim();
  return src ? src[0].toUpperCase() : 'G';
}

function computePasswordStrength(pw: string): {
  label: 'Weak' | 'Medium' | 'Strong';
  score: number;
  color: string;
} {
  let pts = 0;
  if (pw.length >= 6) pts++;
  if (pw.length >= 10) pts++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) pts++;
  if (/\d/.test(pw)) pts++;
  if (/[^A-Za-z0-9]/.test(pw)) pts++;

  if (pts <= 2) return { label: 'Weak', score: 33, color: 'var(--coral)' };
  if (pts <= 3) return { label: 'Medium', score: 66, color: 'var(--amber)' };
  return { label: 'Strong', score: 100, color: 'var(--mint)' };
}

interface AuthViewProps {
  mode: 'login' | 'signup';
  onModeChange: (mode: 'login' | 'signup') => void;
  onBackToHome: () => void;
  onAuthenticated: (user: User) => void;
  pendingBookingNotice?: boolean;
  initialError?: string | null;
  initialGooglePicker?: boolean;
  onClearInitialError?: () => void;
}

export function AuthView({
  mode,
  onModeChange,
  onBackToHome,
  onAuthenticated,
  pendingBookingNotice = false,
  initialError = null,
  initialGooglePicker = false,
  onClearInitialError,
}: AuthViewProps) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [submitting, setSubmitting] = useState(false);

  const [liveStats, setLiveStats] = useState<{ events: number; seats: number } | null>(null);
  const [googleOAuthEnabled, setGoogleOAuthEnabled] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(initialGooglePicker);
  const [savedAccounts, setSavedAccounts] = useState<GoogleAccountOption[]>(() =>
    loadSavedGoogleAccounts()
  );
  const [customGoogleEmail, setCustomGoogleEmail] = useState('');
  const [customGoogleName, setCustomGoogleName] = useState('');
  const [googleSubmittingEmail, setGoogleSubmittingEmail] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);

  useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);

  useEffect(() => {
    if (initialGooglePicker) {
      setPickerOpen(true);
    }
  }, [initialGooglePicker]);

  useEffect(() => {
    getAuthProviders()
      .then((res) => setGoogleOAuthEnabled(Boolean(res.google)))
      .catch(() => setGoogleOAuthEnabled(false));

    listEvents()
      .then((res) => {
        setLiveStats({
          events: res.events.length,
          seats: res.events.reduce((sum, ev) => sum + ev.available_seats, 0),
        });
      })
      .catch(() => setLiveStats(null));
  }, []);

  useEffect(() => {
    if (!pickerOpen) return;
    function onKeyDown(ev: KeyboardEvent) {
      if (ev.key === 'Escape' && !googleSubmittingEmail) {
        setPickerOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickerOpen, googleSubmittingEmail]);

  function handleGoogleContinue() {
    setError(null);
    setGoogleError(null);
    onClearInitialError?.();
    if (googleOAuthEnabled) {
      window.location.assign('/api/auth/google');
      return;
    }
    setPickerOpen(true);
  }

  async function completeGoogleSignIn(account: GoogleAccountOption) {
    const normalizedEmail = account.email.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      setGoogleError('Please enter a valid Gmail or Google email address.');
      return;
    }

    setGoogleError(null);
    setGoogleSubmittingEmail(normalizedEmail);
    try {
      const displayName =
        account.name.trim() || normalizedEmail.split('@')[0] || 'EVENTRA Member';
      const res = await loginWithGoogleQuick({
        email: normalizedEmail,
        name: displayName,
      });
      setSavedAccounts(saveGoogleAccount({ email: res.user.email, name: res.user.name }));
      setPickerOpen(false);
      onAuthenticated(res.user);
    } catch (err) {
      setGoogleError(err instanceof ApiError ? err.message : 'Google sign-in failed');
    } finally {
      setGoogleSubmittingEmail(null);
    }
  }

  function handleCustomGoogleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void completeGoogleSignIn({
      email: customGoogleEmail,
      name: customGoogleName,
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    onClearInitialError?.();

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (mode === 'signup') {
      if (!name.trim()) {
        setError('Please enter your full name.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res =
        mode === 'signup'
          ? await signup({ email: trimmedEmail, name: name.trim(), password })
          : await login({ email: trimmedEmail, password });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  const strength = computePasswordStrength(password);
  const confirmMismatch =
    mode === 'signup' && confirmPassword.length > 0 && confirmPassword !== password;

  return (
    <div className="sl-split-auth-shell">
      <div className="sl-split-auth-card">
        {/* Left Brand Showcase Panel */}
        <aside className="sl-split-showcase">
          <div>
            <EventraLogo light showTagline />
            <h2 className="sl-split-headline">
              Lock the Best Seats Before They&apos;re Gone.
            </h2>
            <p style={{ color: 'rgba(255,255,255,0.88)', fontSize: '0.94rem', margin: '0 0 22px' }}>
              Discover concerts, workshops, campus festivals &amp; sports across India with
              real-time interactive seat maps and instant QR digital passes.
            </p>

            <div className="sl-floating-badges">
              <div className="sl-glass-badge">
                <ShieldCheckIcon size={16} />
                <span>PostgreSQL Row-Locked Seats</span>
              </div>
              <div className="sl-glass-badge">
                <QrCodeIcon size={16} />
                <span>Instant QR E-Tickets</span>
              </div>
              <div className="sl-glass-badge">
                <TicketIcon size={16} />
                <span>Zero Overselling Guarantee</span>
              </div>
            </div>
          </div>

          <div className="sl-split-counters">
            <div>
              <strong>{liveStats ? liveStats.events : '—'}</strong>
              <span>Live Events Now</span>
            </div>
            <div>
              <strong>{liveStats ? liveStats.seats : '—'}</strong>
              <span>Seats Available</span>
            </div>
          </div>
        </aside>

        {/* Right Auth Panel */}
        <section className="sl-split-form">
          <div className="sl-row-between" style={{ marginBottom: 14 }}>
            <button type="button" className="sl-back-link" onClick={onBackToHome}>
              <ArrowLeftIcon size={15} />
              <span>Back to Home</span>
            </button>
          </div>

          <div style={{ marginBottom: 16 }}>
            <h2 style={{ margin: '0 0 4px', fontSize: '1.5rem' }}>
              {mode === 'login' ? 'Welcome back to EVENTRA' : 'Create your free account'}
            </h2>
            <p className="sl-hint" style={{ margin: 0, fontSize: '0.88rem' }}>
              {mode === 'login'
                ? 'Log in to pick seats, manage holds, and download QR passes.'
                : 'Sign up in seconds to book events or host your own.'}
            </p>
          </div>

          {pendingBookingNotice && (
            <div className="sl-alert sl-alert-info" style={{ marginBottom: 14 }}>
              Sign in or create a free account to select seats and complete your booking.
            </div>
          )}

          <div className="sl-nav" style={{ marginBottom: 16 }}>
            <button
              type="button"
              className={`sl-nav-item ${mode === 'login' ? 'sl-nav-item-active' : ''}`}
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => {
                onModeChange('login');
                setError(null);
              }}
            >
              Log In
            </button>
            <button
              type="button"
              className={`sl-nav-item ${mode === 'signup' ? 'sl-nav-item-active' : ''}`}
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => {
                onModeChange('signup');
                setError(null);
              }}
            >
              Sign Up
            </button>
          </div>

          {error && <div className="sl-alert sl-alert-error">{error}</div>}

          <button
            type="button"
            className="sl-btn sl-btn-google"
            onClick={handleGoogleContinue}
            disabled={submitting}
          >
            <GoogleIcon size={18} />
            <span>Continue with Google</span>
          </button>

          <div className="sl-auth-divider">
            <span>or continue with email</span>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            {mode === 'signup' && (
              <div className="sl-form-group">
                <label htmlFor="auth-name">Full Name</label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Talari Bindu"
                />
              </div>
            )}

            <div className="sl-form-group">
              <label htmlFor="auth-email">Email Address</label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            <div className="sl-form-group">
              <label htmlFor="auth-password">Password</label>
              <div className="sl-pw-wrap">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                />
                <button
                  type="button"
                  className="sl-pw-toggle"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
                </button>
              </div>

              {mode === 'signup' && password.length > 0 && (
                <div className="sl-strength-wrap">
                  <div className="sl-strength-track">
                    <div
                      className="sl-strength-fill"
                      style={{ width: `${strength.score}%`, background: strength.color }}
                    />
                  </div>
                  <span style={{ color: strength.color, fontWeight: 700, fontSize: '0.75rem' }}>
                    {strength.label}
                  </span>
                </div>
              )}
            </div>

            {mode === 'signup' && (
              <div className="sl-form-group">
                <label htmlFor="auth-confirm-password">Confirm Password</label>
                <div className="sl-pw-wrap">
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                  />
                  <button
                    type="button"
                    className="sl-pw-toggle"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  >
                    {showConfirmPassword ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
                  </button>
                </div>
                {confirmMismatch && (
                  <span className="sl-hint" style={{ color: '#fb7185', fontWeight: 600 }}>
                    Passwords do not match.
                  </span>
                )}
              </div>
            )}

            <button
              className="sl-btn sl-btn-primary"
              type="submit"
              disabled={submitting || confirmMismatch}
              style={{ width: '100%' }}
            >
              {submitting
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Log In & Discover Events'
                  : 'Create Free Account'}
            </button>
          </form>
        </section>
      </div>

      {pickerOpen && (
        <div
          className="sl-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !googleSubmittingEmail) {
              setPickerOpen(false);
            }
          }}
        >
          <div
            className="sl-google-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="google-picker-title"
          >
            <div className="sl-google-modal-header">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                <GoogleIcon size={20} />
                <span style={{ fontWeight: 700, fontSize: '0.92rem', color: '#f8fafc' }}>
                  Sign in with Google
                </span>
              </div>
              <button
                type="button"
                className="sl-modal-close"
                aria-label="Close Google account picker"
                disabled={Boolean(googleSubmittingEmail)}
                onClick={() => setPickerOpen(false)}
              >
                ×
              </button>
            </div>

            <div className="sl-google-modal-body">
              <h3 id="google-picker-title" style={{ margin: '0 0 4px', fontSize: '1.25rem' }}>
                Choose an account
              </h3>
              <p style={{ margin: '0 0 16px', fontSize: '0.88rem', color: 'var(--muted)' }}>
                to continue to <strong style={{ color: 'var(--purple)' }}>EVENTRA</strong>
              </p>

              {googleError && (
                <div className="sl-alert sl-alert-error" style={{ marginBottom: 14 }}>
                  {googleError}
                </div>
              )}

              <div className="sl-google-account-list">
                {savedAccounts.map((acc, idx) => {
                  const isSigning = googleSubmittingEmail === acc.email;
                  return (
                    <button
                      key={acc.email}
                      type="button"
                      className="sl-google-account-row"
                      disabled={Boolean(googleSubmittingEmail)}
                      onClick={() => void completeGoogleSignIn(acc)}
                    >
                      <span
                        className="sl-google-avatar"
                        style={{ background: AVATAR_COLORS[idx % AVATAR_COLORS.length] }}
                      >
                        {getAccountInitial(acc.name, acc.email)}
                      </span>
                      <span className="sl-google-account-info">
                        <strong>{acc.name}</strong>
                        <span>{acc.email}</span>
                      </span>
                      <span className="sl-google-account-action">
                        {isSigning ? 'Signing in...' : 'Continue →'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <form className="sl-google-custom-box" onSubmit={handleCustomGoogleSubmit}>
                <div className="sl-google-custom-title">Use another Google account</div>
                <div className="sl-form-group" style={{ marginBottom: 10 }}>
                  <label htmlFor="google-custom-email">Gmail / Google Email</label>
                  <input
                    id="google-custom-email"
                    type="email"
                    required
                    value={customGoogleEmail}
                    onChange={(e) => setCustomGoogleEmail(e.target.value)}
                    placeholder="bindu@gmail.com"
                    disabled={Boolean(googleSubmittingEmail)}
                  />
                </div>
                <div className="sl-form-group" style={{ marginBottom: 12 }}>
                  <label htmlFor="google-custom-name">Display Name (optional)</label>
                  <input
                    id="google-custom-name"
                    type="text"
                    value={customGoogleName}
                    onChange={(e) => setCustomGoogleName(e.target.value)}
                    placeholder="Bindu"
                    disabled={Boolean(googleSubmittingEmail)}
                  />
                </div>
                <button
                  type="submit"
                  className="sl-btn sl-btn-primary"
                  style={{ width: '100%' }}
                  disabled={Boolean(googleSubmittingEmail)}
                >
                  {googleSubmittingEmail &&
                    googleSubmittingEmail === customGoogleEmail.trim().toLowerCase()
                    ? 'Signing in...'
                    : 'Continue with this Google account'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
