import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, Trash2, Webhook } from 'lucide-react';
import { adminApi } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { formatDateTime } from '../utils/format';
import type { ApiClientItem, WebhookDeliveryItem, WebhookItem } from '../types';

const WEBHOOK_EVENTS = [
  'sms.queued',
  'sms.sent_to_modem',
  'sms.delivered',
  'sms.failed',
  'sms.expired',
  'sms.unknown'
];

export const WebhooksPage: React.FC = () => {
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryItem[]>([]);
  const [clients, setClients] = useState<ApiClientItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [events, setEvents] = useState<string[]>(['sms.sent_to_modem', 'sms.delivered', 'sms.failed']);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [whRes, delRes, cliRes] = await Promise.all([
        adminApi.getWebhooks(),
        adminApi.getWebhookDeliveries(40),
        adminApi.getClients()
      ]);
      setWebhooks(whRes.webhooks);
      setDeliveries(delRes.deliveries);
      setClients(cliRes.clients);
    } catch (err: any) {
      setError(err?.message || 'Failed to load webhooks.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function toggleEvent(ev: string) {
    setEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await adminApi.createWebhook({
        name: name.trim(),
        url: url.trim(),
        clientId: clientId || undefined,
        secret: secret.trim() || undefined,
        events
      });
      setName('');
      setUrl('');
      setSecret('');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to register webhook.');
    }
  }

  async function handleToggle(wh: WebhookItem) {
    setError(null);
    try {
      await adminApi.updateWebhook(wh.id, { isActive: !wh.isActive });
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not update webhook.');
    }
  }

  async function handleDelete(wh: WebhookItem) {
    if (!window.confirm(`Delete webhook "${wh.name}"?`)) return;
    setError(null);
    try {
      await adminApi.deleteWebhook(wh.id);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not delete webhook.');
    }
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div style={{ fontSize: 13.5, color: '#64748B' }}>
          Configure HTTPS endpoints signed with <span className="mono">X-Maygam-Signature</span> HMAC-SHA256 headers.
        </div>
        <button className="btn btn-secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Add Webhook Endpoint</h3>
        </div>
        <form onSubmit={handleCreate} className="stack">
          <div className="grid-2">
            <label className="field">
              <span className="field-label">Webhook Name *</span>
              <input
                className="input"
                required
                placeholder="e.g., Client App Delivery Hook"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">HTTPS Destination URL *</span>
              <input
                className="input"
                type="url"
                required
                placeholder="https://api.example.com/webhooks/maygam"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>
          </div>

          <div className="grid-2">
            <label className="field">
              <span className="field-label">Client Scope (Optional)</span>
              <select
                className="select"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              >
                <option value="">All Gateway Jobs</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Signing Secret (Optional override)</span>
              <input
                className="input"
                placeholder="Leave blank to use default gateway webhook secret"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
              />
            </label>
          </div>

          <div className="field">
            <span className="field-label">Subscribed Events</span>
            <div className="row">
              {WEBHOOK_EVENTS.map((ev) => (
                <label
                  key={ev}
                  className="row"
                  style={{
                    gap: 6,
                    padding: '5px 10px',
                    borderRadius: 8,
                    border: '1px solid #E2E8F0',
                    background: events.includes(ev) ? '#EFF6FF' : '#FFFFFF',
                    cursor: 'pointer',
                    fontSize: 12.5
                  }}
                >
                  <input
                    type="checkbox"
                    checked={events.includes(ev)}
                    onChange={() => toggleEvent(ev)}
                  />
                  <span className="mono">{ev}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <button className="btn btn-primary" type="submit">
              <Plus size={14} />
              Register Webhook
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title row">
            <Webhook size={16} color="#2563EB" />
            Configured Webhooks ({webhooks.length})
          </h3>
        </div>
        {webhooks.length === 0 ? (
          <div className="empty-state">No webhooks registered yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name & URL</th>
                  <th>Status</th>
                  <th>Events</th>
                  <th>Deliveries</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {webhooks.map((wh) => (
                  <tr key={wh.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{wh.name}</div>
                      <div className="mono" style={{ color: '#64748B' }}>
                        {wh.url}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={wh.isActive ? 'ACTIVE' : 'SUSPENDED'} label={wh.isActive ? 'Active' : 'Paused'} />
                    </td>
                    <td>
                      <div className="row" style={{ gap: 4 }}>
                        {wh.events.map((e) => (
                          <span key={e} className="badge badge-slate mono">
                            {e}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>{wh._count?.deliveries ?? 0}</td>
                    <td className="row">
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => void handleToggle(wh)}
                      >
                        {wh.isActive ? 'Pause' : 'Resume'}
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => void handleDelete(wh)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Recent Delivery Attempts ({deliveries.length})</h3>
        </div>
        {deliveries.length === 0 ? (
          <div className="empty-state">No webhook delivery attempts recorded yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Endpoint</th>
                  <th>Status</th>
                  <th>HTTP</th>
                  <th>Error</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="mono">{d.event}</td>
                    <td>
                      <div>{d.webhook?.name || 'Webhook'}</div>
                      <div className="mono" style={{ fontSize: 11.5, color: '#64748B' }}>
                        {d.targetUrl}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={d.status} />
                    </td>
                    <td className="mono">{d.httpStatus ?? '—'}</td>
                    <td style={{ fontSize: 12, color: '#DC2626' }}>{d.lastError || '—'}</td>
                    <td style={{ fontSize: 12, color: '#64748B' }}>{formatDateTime(d.createdAt)}</td>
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
