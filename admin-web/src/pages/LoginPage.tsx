import React, { useState } from 'react';
import { Lock, AlertCircle } from 'lucide-react';
import { adminApi, ApiError } from '../api';
import { MaygamLogoMark } from '../components/StatusBadge';
import type { AdminUser } from '../types';

export const LoginPage: React.FC<{ onSuccess: (user: AdminUser) => void }> = ({ onSuccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await adminApi.login(email.trim(), password);
      onSuccess(user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach Maygam Gateway server.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="row" style={{ marginBottom: 20 }}>
          <div className="brand-mark">
            <MaygamLogoMark size={22} />
          </div>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#0F172A' }}>
              Maygam SMS Gateway
            </div>
            <div style={{ fontSize: 12.5, color: '#64748B' }}>Administrator Console</div>
          </div>
        </div>

        <p style={{ fontSize: 13.5, color: '#475569', marginTop: 0, marginBottom: 18 }}>
          Sign in with your Gateway administrator account to manage Android SIM nodes, API keys,
          webhooks, and SMS queue operations.
        </p>

        {error && (
          <div className="alert alert-error" style={{ marginBottom: 16 }}>
            <span className="row" style={{ gap: 8 }}>
              <AlertCircle size={16} />
              <span>{error}</span>
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="stack">
          <label className="field">
            <span className="field-label">Administrator Email</span>
            <input
              className="input"
              type="email"
              required
              autoComplete="email"
              placeholder="admin@maygam.local"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>

          <label className="field">
            <span className="field-label">Password</span>
            <input
              className="input"
              type="password"
              required
              autoComplete="current-password"
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          <button className="btn btn-primary" type="submit" disabled={loading} style={{ width: '100%', padding: '11px 16px' }}>
            <Lock size={15} />
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
};
