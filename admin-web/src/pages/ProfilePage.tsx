import React, { useState } from 'react';
import { KeyRound, UserCheck } from 'lucide-react';
import { adminApi } from '../api';
import { formatDateTime } from '../utils/format';
import type { AdminUser } from '../types';

export const ProfilePage: React.FC<{
  user: AdminUser;
  onPasswordChanged: () => Promise<void>;
}> = ({ user, onPasswordChanged }) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSaving(true);
    try {
      await adminApi.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Administrator password updated cleanly.');
      await onPasswordChanged();
    } catch (err: any) {
      setError(err?.message || 'Password change failed.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid-2">
      <div className="card">
        <div className="card-header">
          <h3 className="card-title row">
            <UserCheck size={16} color="#2563EB" />
            Administrator Account
          </h3>
        </div>
        <div className="stack" style={{ gap: 12, fontSize: 13.5 }}>
          <div>
            <div className="stat-label">Full Name</div>
            <div style={{ fontWeight: 600, marginTop: 2 }}>{user.name}</div>
          </div>
          <div>
            <div className="stat-label">Email Address</div>
            <div className="mono" style={{ marginTop: 2 }}>{user.email}</div>
          </div>
          <div>
            <div className="stat-label">Role</div>
            <span className="badge badge-blue" style={{ marginTop: 4 }}>{user.role}</span>
          </div>
          <div>
            <div className="stat-label">Last Login</div>
            <div style={{ marginTop: 2 }}>{formatDateTime(user.lastLoginAt)}</div>
          </div>
          <div>
            <div className="stat-label">Account Created</div>
            <div style={{ marginTop: 2 }}>{formatDateTime(user.createdAt)}</div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title row">
            <KeyRound size={16} color="#2563EB" />
            Change Password
          </h3>
        </div>
        {error && (
          <div className="alert alert-error" style={{ marginBottom: 12 }}>
            {error}
          </div>
        )}
        {success && (
          <div className="alert alert-success" style={{ marginBottom: 12 }}>
            {success}
          </div>
        )}
        <form onSubmit={handleSubmit} className="stack">
          <label className="field">
            <span className="field-label">Current Password</span>
            <input
              className="input"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">New Password (min 8 chars)</span>
            <input
              className="input"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Confirm New Password</span>
            <input
              className="input"
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </label>
          <button className="btn btn-primary" type="submit" disabled={saving}>
            {saving ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      </div>
    </div>
  );
};
