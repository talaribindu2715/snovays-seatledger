import React, { useState } from 'react';
import { ApiError, login, signup } from '../api';
import { User } from '../types';

interface AuthViewProps {
  onAuthenticated: (user: User) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res =
        mode === 'signup'
          ? await signup({ email, name, password })
          : await login({ email, password });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-wrapper">
      <div className="card auth-card">
        <div className="auth-hero">
          <h2 style={{ margin: '0 0 4px', color: '#fff' }}>
            {mode === 'login' ? 'Welcome back to SeatLedger' : 'Join SeatLedger'}
          </h2>
          <p className="hero-subtitle">
            Reserve limited-capacity seats with live holds, countdown timers, and zero oversell.
          </p>
        </div>

        <div className="auth-body">
          <div className="nav-tabs" style={{ marginBottom: 18 }}>
            <button
              type="button"
              className={`nav-tab ${mode === 'login' ? 'nav-tab-active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Log In
            </button>
            <button
              type="button"
              className={`nav-tab ${mode === 'signup' ? 'nav-tab-active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
            >
              Sign Up
            </button>
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          <form onSubmit={handleSubmit}>
            {mode === 'signup' && (
              <div className="form-group">
                <label htmlFor="auth-name">Full Name</label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ada Lovelace"
                />
              </div>
            )}

            <div className="form-group">
              <label htmlFor="auth-email">Email Address</label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ada@example.com"
              />
            </div>

            <div className="form-group">
              <label htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
              />
            </div>

            <button className="btn btn-primary" type="submit" disabled={submitting} style={{ width: '100%' }}>
              {submitting ? 'Please wait...' : mode === 'login' ? 'Log In & Browse Seats' : 'Create Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
