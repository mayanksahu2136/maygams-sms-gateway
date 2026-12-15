import React, { useEffect, useState } from 'react';
import { LogOut, Play, RefreshCw, Server } from 'lucide-react';
import { adminApi } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { formatDuration } from '../utils/format';
import type { SystemConfigSummary } from '../types';

export const SettingsPage: React.FC<{ onSignOut: () => Promise<void> }> = ({ onSignOut }) => {
  const [config, setConfig] = useState<SystemConfigSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getSystemConfig();
      setConfig(res.config);
    } catch (err: any) {
      setError(err?.message || 'Failed to load system settings.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleRunSweep() {
    setError(null);
    try {
      const res = await adminApi.runSweep();
      setNotice(`Sweeper finished: ${JSON.stringify(res.summary)}`);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not execute queue sweep.');
    }
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div style={{ fontSize: 13.5, color: '#64748B' }}>
          Read-only runtime parameters configured via server environment variables plus operational actions.
        </div>
        <button className="btn btn-secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-info">{notice}</div>}

      {config && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title row">
              <Server size={16} color="#2563EB" />
              Backend Runtime Configuration
            </h3>
            <StatusBadge status={config.database === 'ok' ? 'OK' : 'ERROR'} label={`DB: ${config.database}`} />
          </div>
          <div className="table-wrap">
            <table>
              <tbody>
                <tr>
                  <td>Service Identifier</td>
                  <td className="mono">{config.service}</td>
                </tr>
                <tr>
                  <td>Environment Mode</td>
                  <td className="mono">{config.nodeEnv}</td>
                </tr>
                <tr>
                  <td>Process Uptime</td>
                  <td>{formatDuration(config.uptimeSeconds)}</td>
                </tr>
                <tr>
                  <td>SMS Encryption Status</td>
                  <td>
                    <StatusBadge status={config.encryption === 'ok' ? 'OK' : 'ERROR'} label={config.encryption} />
                  </td>
                </tr>
                <tr>
                  <td>Job Lease Duration</td>
                  <td>{config.leaseSeconds}s</td>
                </tr>
                <tr>
                  <td>Default / Max SMS Job TTL</td>
                  <td>
                    {config.defaultTtlSeconds}s default • {config.maxTtlSeconds}s max
                  </td>
                </tr>
                <tr>
                  <td>Background Sweeper Interval</td>
                  <td>{config.sweepIntervalMs} ms</td>
                </tr>
                <tr>
                  <td>Bearer Auth Allowed</td>
                  <td>{config.allowBearerAuth ? 'Enabled' : 'Disabled'}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Maintenance & Session Actions</h3>
        </div>
        <div className="row">
          <button className="btn btn-primary" onClick={() => void handleRunSweep()}>
            <Play size={14} />
            Run Lease & Expiry Sweep Now
          </button>
          <a className="btn btn-secondary" href="/api/docs" target="_blank" rel="noreferrer">
            Open Swagger / OpenAPI Docs
          </a>
          <button className="btn btn-danger" onClick={() => void onSignOut()}>
            <LogOut size={14} />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
};
