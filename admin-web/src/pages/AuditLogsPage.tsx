import React, { useEffect, useState } from 'react';
import { RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { adminApi } from '../api';
import { formatDateTime } from '../utils/format';
import type { AuditLogItem } from '../types';

export const AuditLogsPage: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load(action = actionFilter) {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getAuditLogs(100, action.trim() || undefined);
      setLogs(res.logs);
    } catch (err: any) {
      setError(err?.message || 'Failed to load audit logs.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load('');
  }, []);

  return (
    <div className="stack">
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void load(actionFilter);
            }}
          >
            <input
              className="input"
              style={{ minWidth: 260 }}
              placeholder="Filter exact action (e.g., ADMIN_LOGIN_SUCCESS)"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
            />
            <button className="btn btn-primary" type="submit">
              <Search size={14} />
              Filter
            </button>
            {actionFilter && (
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => {
                  setActionFilter('');
                  void load('');
                }}
              >
                Clear
              </button>
            )}
          </form>
          <button className="btn btn-secondary" onClick={() => void load(actionFilter)} disabled={loading}>
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-header">
          <h3 className="card-title row">
            <ShieldCheck size={16} color="#2563EB" />
            Security & Admin Audit Trail ({logs.length})
          </h3>
        </div>
        {logs.length === 0 ? (
          <div className="empty-state">No audit events recorded for this filter.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Entity</th>
                  <th>Details</th>
                  <th>IP</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {log.action}
                    </td>
                    <td>
                      {log.admin ? (
                        <div>
                          <div>{log.admin.name}</div>
                          <div style={{ fontSize: 11.5, color: '#64748B' }}>{log.admin.email}</div>
                        </div>
                      ) : (
                        <span style={{ color: '#64748B' }}>System</span>
                      )}
                    </td>
                    <td>
                      <div>{log.entity}</div>
                      {log.entityId && (
                        <div className="mono" style={{ fontSize: 11, color: '#64748B' }}>
                          {log.entityId}
                        </div>
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: 11.5, maxWidth: 260, color: '#475569' }}>
                      {log.details || '—'}
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {log.ipAddress || '—'}
                    </td>
                    <td style={{ fontSize: 12, color: '#64748B' }}>{formatDateTime(log.createdAt)}</td>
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
