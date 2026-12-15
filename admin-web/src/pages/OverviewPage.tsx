import React, { useEffect, useState } from 'react';
import { RefreshCw, Smartphone, CheckCircle2, AlertTriangle, Activity } from 'lucide-react';
import { adminApi } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { formatDuration, formatRelativeTime } from '../utils/format';
import type {
  AdminPageId,
  GatewayDevice,
  GatewayStats,
  PairingCodeItem,
  SmsJobItem,
  SystemConfigSummary
} from '../types';

export const OverviewPage: React.FC<{ onNavigate: (page: AdminPageId) => void }> = ({ onNavigate }) => {
  const [stats, setStats] = useState<GatewayStats | null>(null);
  const [devices, setDevices] = useState<GatewayDevice[]>([]);
  const [recentJobs, setRecentJobs] = useState<SmsJobItem[]>([]);
  const [pendingPairs, setPendingPairs] = useState<PairingCodeItem[]>([]);
  const [config, setConfig] = useState<SystemConfigSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, devicesRes, jobsRes, pairsRes, cfgRes] = await Promise.all([
        adminApi.getStats(),
        adminApi.getDevices(),
        adminApi.getJobs({ limit: 8, offset: 0 }),
        adminApi.getPairingCodes(20),
        adminApi.getSystemConfig()
      ]);
      setStats(statsRes);
      setDevices(devicesRes.devices);
      setRecentJobs(jobsRes.jobs);
      setPendingPairs(
        pairsRes.pairingCodes.filter((p) => p.effectiveStatus === 'PENDING_APPROVAL')
      );
      setConfig(cfgRes.config);
    } catch (err: any) {
      setError(err?.message || 'Failed to load dashboard overview.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleQuickApprove(id: string) {
    try {
      await adminApi.approvePairingCode(id);
      setActionMsg('Direct Connect pairing approved.');
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Could not approve pairing session.');
    }
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <span className="badge badge-blue">Maygam Independent Gateway</span>
          {config && (
            <span className={config.database === 'ok' ? 'badge badge-green' : 'badge badge-red'}>
              DB: {config.database.toUpperCase()}
            </span>
          )}
          {config && (
            <span className="badge badge-slate">Uptime: {formatDuration(config.uptimeSeconds)}</span>
          )}
        </div>
        <button className="btn btn-secondary" onClick={() => void loadAll()} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {actionMsg && <div className="alert alert-success">{actionMsg}</div>}

      {pendingPairs.length > 0 && (
        <div className="card-blue">
          <div className="card-header" style={{ marginBottom: 10 }}>
            <h3 className="card-title" style={{ color: '#1D4ED8' }}>
              Pending Direct Connect Approvals ({pendingPairs.length})
            </h3>
            <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('devices')}>
              Manage in Devices
            </button>
          </div>
          <div className="stack" style={{ gap: 10 }}>
            {pendingPairs.map((pair) => (
              <div
                key={pair.id}
                className="row"
                style={{
                  justifyContent: 'space-between',
                  background: '#FFFFFF',
                  padding: '10px 14px',
                  borderRadius: 10,
                  border: '1px solid #BFDBFE'
                }}
              >
                <div>
                  <strong>{pair.requestedDeviceName || 'Android Device'}</strong>{' '}
                  <span className="mono" style={{ marginLeft: 8, color: '#1D4ED8' }}>
                    {pair.userCode}
                  </span>
                  <div style={{ fontSize: 12, color: '#64748B' }}>
                    {[pair.manufacturer, pair.model, pair.androidVersion && `Android ${pair.androidVersion}`]
                      .filter(Boolean)
                      .join(' • ') || 'Awaiting admin authorization'}
                  </div>
                </div>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleQuickApprove(pair.id)}
                >
                  <CheckCircle2 size={14} />
                  Approve Device
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading && !stats ? (
        <div className="card empty-state">Loading gateway telemetry...</div>
      ) : stats ? (
        <>
          <div className="grid-4">
            <div className="card">
              <div className="stat-label">SMS Today</div>
              <div className="stat-value">{stats.summary.smsToday}</div>
              <div className="stat-hint">This month: {stats.summary.smsThisMonth}</div>
            </div>
            <div className="card">
              <div className="stat-label">Successful SMS</div>
              <div className="stat-value" style={{ color: '#16A34A' }}>
                {stats.summary.successfulSms}
              </div>
              <div className="stat-hint">Delivered receipts: {stats.summary.deliveredSms}</div>
            </div>
            <div className="card">
              <div className="stat-label">Queued & In-Flight</div>
              <div className="stat-value" style={{ color: '#2563EB' }}>
                {stats.summary.queuedSms}
              </div>
              <div className="stat-hint">Unknown state: {stats.summary.unknownSms}</div>
            </div>
            <div className="card">
              <div className="stat-label">Failed / Expired</div>
              <div className="stat-value" style={{ color: stats.summary.failedSms > 0 ? '#DC2626' : '#0F172A' }}>
                {stats.summary.failedSms}
              </div>
              <div className="stat-hint">Active clients: {stats.clients.active}</div>
            </div>
          </div>

          <div className="grid-4">
            <div className="card">
              <div className="stat-label">Online Android Nodes</div>
              <div className="stat-value" style={{ color: '#16A34A' }}>
                {stats.devices.online}
              </div>
              <div className="stat-hint">SIM ready: {stats.devices.simAvailable}</div>
            </div>
            <div className="card">
              <div className="stat-label">Offline Android Nodes</div>
              <div className="stat-value" style={{ color: stats.devices.offline > 0 ? '#D97706' : '#0F172A' }}>
                {stats.devices.offline}
              </div>
              <div className="stat-hint">Total active devices: {stats.devices.active}</div>
            </div>
            <div className="card">
              <div className="stat-label">API Requests Today</div>
              <div className="stat-value">{stats.summary.apiRequestsToday}</div>
              <div className="stat-hint">This month: {stats.summary.apiRequestsMonth}</div>
            </div>
            <div className="card">
              <div className="stat-label">Active API Keys</div>
              <div className="stat-value">{stats.apiKeys.active}</div>
              <div className="stat-hint">Authorized client apps</div>
            </div>
          </div>
        </>
      ) : null}

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title row">
              <Smartphone size={16} color="#2563EB" />
              Android Nodes
            </h3>
            <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('devices')}>
              View All
            </button>
          </div>
          {devices.length === 0 ? (
            <div className="empty-state">No Android devices paired yet.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>Status</th>
                    <th>SIM</th>
                    <th>Last Seen</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.slice(0, 6).map((d) => (
                    <tr key={d.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{d.name}</div>
                        <div style={{ fontSize: 12, color: '#64748B' }}>
                          {[d.manufacturer, d.model].filter(Boolean).join(' ') || d.id.slice(0, 8)}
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
                          label={d.simAvailable ? `SIM Ready` : 'No SIM'}
                        />
                      </td>
                      <td style={{ color: '#64748B', fontSize: 12.5 }}>
                        {formatRelativeTime(d.lastSeenAt)}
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
            <h3 className="card-title row">
              <Activity size={16} color="#2563EB" />
              Recent SMS Jobs
            </h3>
            <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('messages')}>
              View All
            </button>
          </div>
          {recentJobs.length === 0 ? (
            <div className="empty-state">No SMS jobs recorded yet.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Recipient</th>
                    <th>Status</th>
                    <th>Purpose</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {recentJobs.map((job) => (
                    <tr key={job.id}>
                      <td>
                        <div className="mono">{job.toNumber}</div>
                        <div style={{ fontSize: 11.5, color: '#64748B' }}>
                          {job.segmentCount} seg{job.segmentCount === 1 ? '' : 's'}
                        </div>
                      </td>
                      <td>
                        <StatusBadge status={job.publicStatus} />
                      </td>
                      <td>{job.purpose}</td>
                      <td style={{ color: '#64748B', fontSize: 12.5 }}>
                        {formatRelativeTime(job.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {stats && stats.summary.unknownSms > 0 && (
        <div className="alert alert-warning">
          <span className="row">
            <AlertTriangle size={16} />
            <span>
              {stats.summary.unknownSms} SMS job(s) are in UNKNOWN reconciliation state to prevent
              duplicate delivery. Inspect them in SMS Messages.
            </span>
          </span>
          <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('messages')}>
            Inspect
          </button>
        </div>
      )}
    </div>
  );
};
