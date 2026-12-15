import React, { useEffect, useState } from 'react';
import { Play, RefreshCw, Ban, AlertCircle } from 'lucide-react';
import { adminApi } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { formatDateTime, formatRelativeTime } from '../utils/format';
import type { GatewayStats, SmsJobItem } from '../types';

export const QueuePage: React.FC = () => {
  const [stats, setStats] = useState<GatewayStats | null>(null);
  const [queuedJobs, setQueuedJobs] = useState<SmsJobItem[]>([]);
  const [sendingJobs, setSendingJobs] = useState<SmsJobItem[]>([]);
  const [unknownJobs, setUnknownJobs] = useState<SmsJobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sweeping, setSweeping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [st, pending, sending, unknown] = await Promise.all([
        adminApi.getStats(),
        adminApi.getJobs({ limit: 50, status: 'PENDING' }),
        adminApi.getJobs({ limit: 50, status: 'SENDING' }),
        adminApi.getJobs({ limit: 30, status: 'UNKNOWN' })
      ]);
      setStats(st);
      setQueuedJobs(pending.jobs);
      setSendingJobs(sending.jobs);
      setUnknownJobs(unknown.jobs);
    } catch (err: any) {
      setError(err?.message || 'Failed to load SMS queue state.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleSweep() {
    setSweeping(true);
    setError(null);
    try {
      const res = await adminApi.runSweep();
      const s = res.summary || {};
      setNotice(
        `Sweep completed: ${s.requeued ?? 0} requeued, ${s.failedMaxAttempts ?? 0} failed (max attempts), ${s.expiredPending ?? 0} expired, ${s.unknownSending ?? 0} moved to UNKNOWN.`
      );
      await load();
    } catch (err: any) {
      setError(err?.message || 'Lease/expiry sweep failed.');
    } finally {
      setSweeping(false);
    }
  }

  async function handleCancel(jobId: string) {
    if (!window.confirm('Cancel this pending SMS job? Cancelled jobs will never be delivered.')) {
      return;
    }
    setError(null);
    try {
      await adminApi.cancelJob(jobId);
      setNotice(`Job ${jobId} cancelled.`);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not cancel job.');
    }
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div style={{ fontSize: 13.5, color: '#64748B' }}>
          Monitor queued, claimed, active SENDING leases, and uncertain deliveries requiring audit.
        </div>
        <div className="row">
          <button className="btn btn-primary" onClick={() => void handleSweep()} disabled={sweeping}>
            <Play size={14} />
            {sweeping ? 'Running Sweep...' : 'Run Lease & Expiry Sweep'}
          </button>
          <button className="btn btn-secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-info">{notice}</div>}

      {stats && (
        <div className="grid-4">
          <div className="card">
            <div className="stat-label">Pending (Waiting)</div>
            <div className="stat-value" style={{ color: '#2563EB' }}>
              {stats.jobsByStatus.PENDING ?? 0}
            </div>
          </div>
          <div className="card">
            <div className="stat-label">Claimed Lease</div>
            <div className="stat-value">{stats.jobsByStatus.CLAIMED ?? 0}</div>
          </div>
          <div className="card">
            <div className="stat-label">Sending on SIM</div>
            <div className="stat-value">{stats.jobsByStatus.SENDING ?? 0}</div>
          </div>
          <div className="card">
            <div className="stat-label">Unknown (Reconcile)</div>
            <div className="stat-value" style={{ color: (stats.jobsByStatus.UNKNOWN ?? 0) > 0 ? '#D97706' : '#0F172A' }}>
              {stats.jobsByStatus.UNKNOWN ?? 0}
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Pending Queue ({queuedJobs.length})</h3>
        </div>
        {queuedJobs.length === 0 ? (
          <div className="empty-state">No SMS jobs waiting in the pending queue.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Job ID</th>
                  <th>Recipient</th>
                  <th>Purpose</th>
                  <th>Attempts</th>
                  <th>Expires</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {queuedJobs.map((job) => (
                  <tr key={job.id}>
                    <td className="mono">{job.id}</td>
                    <td className="mono">{job.toNumber}</td>
                    <td>{job.purpose}</td>
                    <td>
                      {job.attempts}/{job.maxAttempts}
                    </td>
                    <td style={{ fontSize: 12.5 }}>{formatRelativeTime(job.expiresAt)}</td>
                    <td>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => void handleCancel(job.id)}
                      >
                        <Ban size={13} />
                        Cancel
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Active Sending ({sendingJobs.length})</h3>
          </div>
          {sendingJobs.length === 0 ? (
            <div className="empty-state">No jobs currently in SENDING state.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Recipient</th>
                    <th>Device</th>
                    <th>Status</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {sendingJobs.map((j) => (
                    <tr key={j.id}>
                      <td className="mono">{j.toNumber}</td>
                      <td>{j.device?.name || 'Assigned'}</td>
                      <td>
                        <StatusBadge status={j.status} />
                      </td>
                      <td style={{ fontSize: 12 }}>{formatDateTime(j.updatedAt)}</td>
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
              <AlertCircle size={16} color="#D97706" />
              Uncertain Deliveries (UNKNOWN) ({unknownJobs.length})
            </h3>
          </div>
          {unknownJobs.length === 0 ? (
            <div className="empty-state">Zero uncertain jobs. No duplicate-risk timeouts detected.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Recipient</th>
                    <th>Device</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {unknownJobs.map((j) => (
                    <tr key={j.id}>
                      <td className="mono">{j.toNumber}</td>
                      <td>{j.device?.name || 'Unknown'}</td>
                      <td style={{ fontSize: 12, color: '#92400E' }}>{j.reason || 'Timeout after submit'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
