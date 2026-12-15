import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Plus, RefreshCw, ShieldAlert, Smartphone, XCircle } from 'lucide-react';
import { adminApi } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { formatDateTime, formatRelativeTime } from '../utils/format';
import type { GatewayDevice, PairingCodeItem } from '../types';

export const DevicesPage: React.FC = () => {
  const [devices, setDevices] = useState<GatewayDevice[]>([]);
  const [pairingCodes, setPairingCodes] = useState<PairingCodeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [manualLabel, setManualLabel] = useState('');
  const [createdManualCode, setCreatedManualCode] = useState<{
    pairingCode: string;
    expiresAt: string;
  } | null>(null);
  const [rotatedToken, setRotatedToken] = useState<{
    deviceId: string;
    deviceToken: string;
  } | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [devRes, pairRes] = await Promise.all([
        adminApi.getDevices(),
        adminApi.getPairingCodes(30)
      ]);
      setDevices(devRes.devices);
      setPairingCodes(pairRes.pairingCodes);
    } catch (err: any) {
      setError(err?.message || 'Failed to load devices.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleGenerateManualCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await adminApi.createPairingCode({
        label: manualLabel.trim() || undefined,
        ttlMinutes: 15
      });
      setCreatedManualCode(res);
      setManualLabel('');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not create pairing code.');
    }
  }

  async function handleApproveSession(id: string) {
    setError(null);
    try {
      await adminApi.approvePairingCode(id);
      setInfoMsg('Pairing session approved. The Android app will complete registration momentarily.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not approve pairing session.');
    }
  }

  async function handleRevokeSession(id: string) {
    setError(null);
    try {
      await adminApi.revokePairingCode(id);
      setInfoMsg('Pairing session revoked.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not revoke pairing session.');
    }
  }

  async function handleRotate(id: string) {
    if (!window.confirm('Rotate this device token? The old token will immediately stop working.')) {
      return;
    }
    setError(null);
    try {
      const res = await adminApi.rotateDeviceCredential(id);
      setRotatedToken(res);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not rotate device token.');
    }
  }

  async function handleRevokeDevice(id: string, name: string) {
    if (!window.confirm(`Revoke device "${name}"? It will no longer receive SMS jobs.`)) {
      return;
    }
    setError(null);
    try {
      await adminApi.revokeDevice(id);
      setInfoMsg(`Device "${name}" has been revoked.`);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not revoke device.');
    }
  }

  const pendingApprovals = pairingCodes.filter((p) => p.effectiveStatus === 'PENDING_APPROVAL');

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div style={{ fontSize: 13.5, color: '#64748B' }}>
          Manage authorized Android SIM nodes, approve Direct Connect sessions, and rotate tokens.
        </div>
        <button className="btn btn-secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {infoMsg && <div className="alert alert-info">{infoMsg}</div>}

      {rotatedToken && (
        <div className="card-blue">
          <div className="card-header">
            <h3 className="card-title">New Rotated Device Token (Shown Once)</h3>
            <button className="btn btn-secondary btn-sm" onClick={() => setRotatedToken(null)}>
              Dismiss
            </button>
          </div>
          <p style={{ marginTop: 0, fontSize: 13 }}>
            Device ID: <span className="mono">{rotatedToken.deviceId}</span>
          </p>
          <pre className="code-box">{rotatedToken.deviceToken}</pre>
        </div>
      )}

      {pendingApprovals.length > 0 && (
        <div className="card-blue">
          <h3 className="card-title" style={{ marginBottom: 12, color: '#1D4ED8' }}>
            Incoming Direct Connect Requests ({pendingApprovals.length})
          </h3>
          <div className="table-wrap" style={{ background: '#fff', borderRadius: 10 }}>
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Device Name</th>
                  <th>Hardware</th>
                  <th>Expires</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {pendingApprovals.map((p) => (
                  <tr key={p.id}>
                    <td className="mono" style={{ fontWeight: 700, color: '#1D4ED8' }}>
                      {p.userCode}
                    </td>
                    <td>{p.requestedDeviceName || 'Android Device'}</td>
                    <td style={{ fontSize: 12.5, color: '#64748B' }}>
                      {[p.manufacturer, p.model, p.androidVersion && `Android ${p.androidVersion}`]
                        .filter(Boolean)
                        .join(' • ') || '—'}
                    </td>
                    <td style={{ fontSize: 12.5 }}>{formatRelativeTime(p.expiresAt)}</td>
                    <td className="row">
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => void handleApproveSession(p.id)}
                      >
                        <CheckCircle2 size={13} />
                        Approve
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => void handleRevokeSession(p.id)}
                      >
                        <XCircle size={13} />
                        Reject
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h3 className="card-title row">
            <Smartphone size={16} color="#2563EB" />
            Registered Android Devices ({devices.length})
          </h3>
        </div>
        {devices.length === 0 ? (
          <div className="empty-state">
            No Android devices paired yet. Open Direct Connect on the Maygam Android app or
            generate a manual pairing code below.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Status</th>
                  <th>SIM & Slot</th>
                  <th>Android / App</th>
                  <th>Last Heartbeat</th>
                  <th>Last Error</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{d.name}</div>
                      <div className="mono" style={{ color: '#64748B' }}>
                        {d.id}
                      </div>
                    </td>
                    <td>
                      <StatusBadge
                        status={d.status === 'REVOKED' ? 'REVOKED' : d.isOnline ? 'ONLINE' : 'OFFLINE'}
                        label={d.status === 'REVOKED' ? 'Revoked' : d.isOnline ? 'Online' : 'Offline'}
                      />
                    </td>
                    <td>
                      <StatusBadge
                        status={d.simAvailable ? 'OK' : 'WARNING'}
                        label={
                          d.simAvailable
                            ? d.selectedSimSlot != null
                              ? `SIM ${d.selectedSimSlot + 1}`
                              : 'SIM Ready'
                            : 'No SIM'
                        }
                      />
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      <div>
                        {[d.manufacturer, d.model].filter(Boolean).join(' ') || 'Unknown device'}
                      </div>
                      <div style={{ color: '#64748B' }}>
                        {d.androidVersion ? `Android ${d.androidVersion}` : 'Android'}{' '}
                        {d.appVersion ? `• v${d.appVersion}` : ''}
                      </div>
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      <div>{formatRelativeTime(d.lastHeartbeatAt || d.lastSeenAt)}</div>
                      <div style={{ color: '#64748B', fontSize: 11.5 }}>
                        Sync: {formatRelativeTime(d.lastSyncAt)}
                      </div>
                    </td>
                    <td style={{ maxWidth: 200, fontSize: 12, color: d.lastError ? '#DC2626' : '#64748B' }}>
                      {d.lastError || 'None'}
                    </td>
                    <td>
                      {d.status === 'ACTIVE' ? (
                        <div className="row">
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => void handleRotate(d.id)}
                          >
                            <KeyRound size={13} />
                            Rotate Token
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => void handleRevokeDevice(d.id, d.name)}
                          >
                            <ShieldAlert size={13} />
                            Revoke
                          </button>
                        </div>
                      ) : (
                        <span style={{ fontSize: 12, color: '#64748B' }}>
                          Revoked {formatDateTime(d.revokedAt)}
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

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Manual Pairing Code Generator</h3>
        </div>
        <form onSubmit={handleGenerateManualCode} className="row">
          <input
            className="input"
            style={{ maxWidth: 320 }}
            placeholder="Optional label (e.g., Office Redmi SIM 1)"
            value={manualLabel}
            onChange={(e) => setManualLabel(e.target.value)}
          />
          <button className="btn btn-primary" type="submit">
            <Plus size={14} />
            Create Pairing Code
          </button>
        </form>

        {createdManualCode && (
          <div className="alert alert-info" style={{ marginTop: 14 }}>
            <div>
              One-time pairing code (shown once):{' '}
              <strong className="mono" style={{ fontSize: 15 }}>
                {createdManualCode.pairingCode}
              </strong>{' '}
              — expires {formatDateTime(createdManualCode.expiresAt)}
            </div>
          </div>
        )}

        <div className="table-wrap" style={{ marginTop: 14 }}>
          <table>
            <thead>
              <tr>
                <th>Mode</th>
                <th>Status</th>
                <th>Code / Label</th>
                <th>Device Used</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {pairingCodes.slice(0, 12).map((p) => (
                <tr key={p.id}>
                  <td>{p.mode}</td>
                  <td>
                    <StatusBadge status={p.effectiveStatus} />
                  </td>
                  <td>
                    <span className="mono">{p.userCode || p.label || 'Manual code'}</span>
                  </td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    {p.usedByDeviceId || p.requestedDeviceName || '—'}
                  </td>
                  <td style={{ fontSize: 12.5, color: '#64748B' }}>{formatDateTime(p.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
