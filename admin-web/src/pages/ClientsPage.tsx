import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { adminApi } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { formatDateTime } from '../utils/format';
import type { ApiClientItem } from '../types';

export const ClientsPage: React.FC = () => {
  const [clients, setClients] = useState<ApiClientItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [description, setDescription] = useState('');
  const [dailyQuota, setDailyQuota] = useState('1000');
  const [monthlyQuota, setMonthlyQuota] = useState('30000');
  const [rateLimitPerMin, setRateLimitPerMin] = useState('60');

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getClients();
      setClients(res.clients);
    } catch (err: any) {
      setError(err?.message || 'Failed to load API clients.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await adminApi.createClient({
        name: name.trim(),
        description: description.trim() || undefined,
        contactEmail: contactEmail.trim() || undefined,
        dailyQuota: Number(dailyQuota) || 1000,
        monthlyQuota: Number(monthlyQuota) || 30000,
        rateLimitPerMin: Number(rateLimitPerMin) || 60
      });
      setName('');
      setContactEmail('');
      setDescription('');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to create API client.');
    }
  }

  async function handleToggleStatus(c: ApiClientItem) {
    setError(null);
    const nextStatus = c.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await adminApi.updateClient(c.id, { status: nextStatus });
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not update client status.');
    }
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div style={{ fontSize: 13.5, color: '#64748B' }}>
          Register client applications and control daily/monthly SMS quotas and rate limits.
        </div>
        <button className="btn btn-secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Register API Client</h3>
        </div>
        <form onSubmit={handleCreate} className="stack">
          <div className="grid-2">
            <label className="field">
              <span className="field-label">Client Application Name *</span>
              <input
                className="input"
                required
                placeholder="e.g., Storefront OTP Service"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Technical Contact Email</span>
              <input
                className="input"
                type="email"
                placeholder="ops@client-domain.example"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
            </label>
          </div>

          <label className="field">
            <span className="field-label">Description</span>
            <input
              className="input"
              placeholder="Purpose and integration notes"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <div className="grid-4">
            <label className="field">
              <span className="field-label">Daily SMS Quota</span>
              <input
                className="input"
                type="number"
                min={1}
                value={dailyQuota}
                onChange={(e) => setDailyQuota(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Monthly SMS Quota</span>
              <input
                className="input"
                type="number"
                min={1}
                value={monthlyQuota}
                onChange={(e) => setMonthlyQuota(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Rate Limit / Min</span>
              <input
                className="input"
                type="number"
                min={1}
                value={rateLimitPerMin}
                onChange={(e) => setRateLimitPerMin(e.target.value)}
              />
            </label>
            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-primary" type="submit">
                <Plus size={14} />
                Register Client
              </button>
            </div>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">API Clients ({clients.length})</h3>
        </div>
        {clients.length === 0 ? (
          <div className="empty-state">No API clients registered yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Status</th>
                  <th>Quotas</th>
                  <th>Usage Counts</th>
                  <th>Created</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{c.name}</div>
                      <div style={{ fontSize: 12, color: '#64748B' }}>
                        {c.contactEmail || c.description || c.id}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={c.status} />
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      <div>
                        {c.dailyQuota}/day • {c.monthlyQuota}/mo
                      </div>
                      <div style={{ color: '#64748B' }}>{c.rateLimitPerMin} req/min</div>
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      {c._count?.apiKeys ?? 0} keys • {c._count?.webhooks ?? 0} hooks •{' '}
                      {c._count?.jobs ?? 0} SMS
                    </td>
                    <td style={{ fontSize: 12, color: '#64748B' }}>{formatDateTime(c.createdAt)}</td>
                    <td>
                      <button
                        className={`btn btn-sm ${c.status === 'ACTIVE' ? 'btn-danger' : 'btn-primary'}`}
                        onClick={() => void handleToggleStatus(c)}
                      >
                        {c.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
