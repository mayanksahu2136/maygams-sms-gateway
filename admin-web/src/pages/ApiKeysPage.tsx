import React, { useEffect, useState } from 'react';
import { Copy, Key, Plus, RefreshCw, ShieldOff, Code2 } from 'lucide-react';
import { adminApi } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { formatDateTime } from '../utils/format';
import type { ApiClientItem, ApiKeyItem } from '../types';

const AVAILABLE_SCOPES = ['sms:send', 'sms:read', 'devices:read', 'webhooks:write'];

export const ApiKeysPage: React.FC = () => {
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [clients, setClients] = useState<ApiClientItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [clientId, setClientId] = useState('');
  const [scopes, setScopes] = useState<string[]>(['sms:send', 'sms:read', 'devices:read', 'webhooks:write']);
  const [dailyQuota, setDailyQuota] = useState('');
  const [rateLimit, setRateLimit] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showDocs, setShowDocs] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [keyRes, clientRes] = await Promise.all([
        adminApi.getApiKeys(),
        adminApi.getClients()
      ]);
      setKeys(keyRes.keys);
      setClients(clientRes.clients);
    } catch (err: any) {
      setError(err?.message || 'Failed to load API keys.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function toggleScope(scope: string) {
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (scopes.length === 0) {
      setError('Select at least one API key scope.');
      return;
    }
    setError(null);
    setCopied(false);
    try {
      const res = await adminApi.createApiKey({
        name: name.trim(),
        clientId: clientId || undefined,
        scopes,
        dailyQuota: dailyQuota ? Number(dailyQuota) : undefined,
        rateLimitPerMin: rateLimit ? Number(rateLimit) : undefined,
        expiresInDays: expiresInDays ? Number(expiresInDays) : undefined
      });
      setRevealedKey(res.apiKey);
      setName('');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not create API key.');
    }
  }

  async function handleRevoke(id: string, keyName: string) {
    if (!window.confirm(`Revoke API key "${keyName}"? Integrations using it will receive 401 immediately.`)) {
      return;
    }
    setError(null);
    try {
      await adminApi.revokeApiKey(id);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not revoke API key.');
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-maygam-server.onrender.com';

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div style={{ fontSize: 13.5, color: '#64748B' }}>
          Issue scoped API keys for external websites and services. Raw keys are hashed at rest and shown once.
        </div>
        <div className="row">
          <button className="btn btn-secondary" onClick={() => setShowDocs((v) => !v)}>
            <Code2 size={14} />
            {showDocs ? 'Hide API Examples' : 'Show Public API Examples'}
          </button>
          <button className="btn btn-secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {revealedKey && (
        <div className="card-blue">
          <div className="card-header">
            <h3 className="card-title" style={{ color: '#1D4ED8' }}>
              New API Key Created — Copy Now (Shown Once Only)
            </h3>
            <button className="btn btn-secondary btn-sm" onClick={() => setRevealedKey(null)}>
              I Saved It
            </button>
          </div>
          <p style={{ marginTop: 0, fontSize: 13, color: '#1E3A8A' }}>
            Store this secret in your website server environment as <span className="mono">MAYGAM_API_KEY</span>.
            Maygam stores only an irreversible cryptographic hash and cannot display this token again.
          </p>
          <div className="row" style={{ gap: 10 }}>
            <pre className="code-box" style={{ flex: 1 }}>
              {revealedKey}
            </pre>
            <button
              className="btn btn-primary"
              onClick={() => {
                void navigator.clipboard.writeText(revealedKey);
                setCopied(true);
              }}
            >
              <Copy size={14} />
              {copied ? 'Copied' : 'Copy Key'}
            </button>
          </div>
        </div>
      )}

      {showDocs && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Public REST API Quick Start</h3>
            <span className="badge badge-blue">Bearer MAYGAM_API_KEY</span>
          </div>
          <div className="stack">
            <pre className="code-box">{`# cURL — Send SMS
curl -X POST ${origin}/api/v1/sms/send \\
  -H "Authorization: Bearer MAYGAM_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"to":"+919876543210","message":"Your verification code is 123456"}'`}</pre>
            <pre className="code-box">{`// JavaScript (Node / Server)
const res = await fetch('${origin}/api/v1/sms/send', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer ' + process.env.MAYGAM_API_KEY,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({ to: '+919876543210', message: 'Your OTP is 123456' })
});
const data = await res.json(); // { success: true, job_id, status: "QUEUED" }`}</pre>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Create New API Key</h3>
        </div>
        <form onSubmit={handleCreate} className="stack">
          <div className="grid-2">
            <label className="field">
              <span className="field-label">Key Name *</span>
              <input
                className="input"
                required
                placeholder="e.g., Production OTP Service"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">API Client (Optional)</span>
              <select
                className="select"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              >
                <option value="">Standalone Key (No specific client)</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.status})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="field">
            <span className="field-label">Permissions (Scopes)</span>
            <div className="row">
              {AVAILABLE_SCOPES.map((sc) => (
                <label
                  key={sc}
                  className="row"
                  style={{
                    gap: 6,
                    padding: '6px 10px',
                    borderRadius: 8,
                    border: '1px solid #E2E8F0',
                    background: scopes.includes(sc) ? '#EFF6FF' : '#FFFFFF',
                    cursor: 'pointer',
                    fontSize: 13
                  }}
                >
                  <input
                    type="checkbox"
                    checked={scopes.includes(sc)}
                    onChange={() => toggleScope(sc)}
                  />
                  <span className="mono">{sc}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid-4">
            <label className="field">
              <span className="field-label">Daily Quota Override</span>
              <input
                className="input"
                type="number"
                placeholder="Optional"
                value={dailyQuota}
                onChange={(e) => setDailyQuota(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Rate Limit / Min</span>
              <input
                className="input"
                type="number"
                placeholder="Optional"
                value={rateLimit}
                onChange={(e) => setRateLimit(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Expiry (Days)</span>
              <input
                className="input"
                type="number"
                placeholder="Never expires"
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
              />
            </label>
            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-primary" type="submit">
                <Plus size={14} />
                Generate API Key
              </button>
            </div>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title row">
            <Key size={16} color="#2563EB" />
            Issued API Keys ({keys.length})
          </h3>
        </div>
        {keys.length === 0 ? (
          <div className="empty-state">No API keys created yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name & Prefix</th>
                  <th>Client</th>
                  <th>Status</th>
                  <th>Scopes</th>
                  <th>Last Used</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {keys.map((k) => (
                  <tr key={k.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{k.name}</div>
                      <div className="mono" style={{ color: '#64748B' }}>
                        {k.keyPrefix}••••
                      </div>
                    </td>
                    <td>{k.client?.name || 'Standalone'}</td>
                    <td>
                      <StatusBadge status={k.status} />
                    </td>
                    <td>
                      <div className="row" style={{ gap: 4 }}>
                        {k.scopes.map((s) => (
                          <span key={s} className="badge badge-slate mono">
                            {s}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td style={{ fontSize: 12.5, color: '#64748B' }}>
                      {k.lastUsedAt ? formatDateTime(k.lastUsedAt) : 'Never used'}
                    </td>
                    <td>
                      {k.status === 'ACTIVE' ? (
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => void handleRevoke(k.id, k.name)}
                        >
                          <ShieldOff size={13} />
                          Revoke
                        </button>
                      ) : (
                        <span style={{ fontSize: 12, color: '#64748B' }}>
                          Revoked {formatDateTime(k.revokedAt)}
                        </span>
                      )}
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
