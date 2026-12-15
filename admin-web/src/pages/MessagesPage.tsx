import React, { useEffect, useState } from 'react';
import { RefreshCw, Search, X } from 'lucide-react';
import { adminApi } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { formatDateTime } from '../utils/format';
import type { SmsJobItem } from '../types';

const STATUS_FILTERS = [
  '',
  'QUEUED',
  'SENDING',
  'SENT_TO_MODEM',
  'DELIVERED',
  'FAILED',
  'UNKNOWN',
  'EXPIRED',
  'CANCELLED'
];

export const MessagesPage: React.FC = () => {
  const [jobs, setJobs] = useState<SmsJobItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedJob, setSelectedJob] = useState<SmsJobItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const limit = 25;

  async function load(nextOffset = offset) {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getJobs({
        limit,
        offset: nextOffset,
        status: statusFilter || undefined,
        search: search.trim() || undefined
      });
      setJobs(res.jobs);
      setTotal(res.total);
      setOffset(nextOffset);
    } catch (err: any) {
      setError(err?.message || 'Failed to load SMS messages.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(0);
  }, [statusFilter]);

  return (
    <div className="stack">
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void load(0);
            }}
          >
            <div style={{ position: 'relative', minWidth: 260 }}>
              <input
                className="input"
                placeholder="Search Job ID, phone suffix, reason..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button className="btn btn-primary" type="submit">
              <Search size={14} />
              Search
            </button>
          </form>
          <button className="btn btn-secondary" onClick={() => void load(offset)} disabled={loading}>
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>

        <div className="row">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st || 'ALL'}
              className={`btn btn-sm ${statusFilter === st ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setStatusFilter(st)}
            >
              {st || 'All'}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">SMS Messages ({total})</h3>
        </div>
        {loading && jobs.length === 0 ? (
          <div className="empty-state">Loading SMS records...</div>
        ) : jobs.length === 0 ? (
          <div className="empty-state">No SMS jobs match your current filters.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Job ID</th>
                  <th>Recipient</th>
                  <th>Status</th>
                  <th>Client / Purpose</th>
                  <th>Device / SIM</th>
                  <th>Attempts</th>
                  <th>Failure Reason</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr
                    key={job.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setSelectedJob(job)}
                  >
                    <td className="mono">{job.id.slice(0, 12)}...</td>
                    <td>
                      <div className="mono">{job.toNumber}</div>
                      <div style={{ fontSize: 11.5, color: '#64748B' }}>
                        {job.segmentCount} seg{job.segmentCount === 1 ? '' : 's'}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={job.publicStatus} />
                    </td>
                    <td>
                      <div>{job.client?.name || 'Direct/Admin'}</div>
                      <div style={{ fontSize: 11.5, color: '#64748B' }}>{job.purpose}</div>
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      <div>{job.device?.name || 'Unassigned'}</div>
                      {job.simSlotUsed != null && (
                        <div style={{ fontSize: 11.5, color: '#64748B' }}>SIM {job.simSlotUsed + 1}</div>
                      )}
                    </td>
                    <td>
                      {job.attempts}/{job.maxAttempts}
                    </td>
                    <td style={{ fontSize: 12, color: job.reason ? '#DC2626' : '#64748B', maxWidth: 200 }}>
                      {job.reason || '—'}
                    </td>
                    <td style={{ fontSize: 12, color: '#64748B' }}>{formatDateTime(job.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {total > limit && (
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 16 }}>
            <span style={{ fontSize: 12.5, color: '#64748B' }}>
              Showing {offset + 1}–{Math.min(offset + limit, total)} of {total}
            </span>
            <div className="row">
              <button
                className="btn btn-secondary btn-sm"
                disabled={offset === 0}
                onClick={() => void load(Math.max(0, offset - limit))}
              >
                Previous
              </button>
              <button
                className="btn btn-secondary btn-sm"
                disabled={offset + limit >= total}
                onClick={() => void load(offset + limit)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {selectedJob && (
        <div className="modal-backdrop" onClick={() => setSelectedJob(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <h3 className="card-title">SMS Job Timeline</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => setSelectedJob(null)}>
                <X size={14} />
              </button>
            </div>
            <div className="stack" style={{ gap: 10, fontSize: 13 }}>
              <div>
                <strong>Job ID:</strong> <span className="mono">{selectedJob.id}</span>
              </div>
              <div>
                <strong>Recipient (Masked):</strong>{' '}
                <span className="mono">{selectedJob.toNumber}</span>
              </div>
              <div>
                <strong>Status:</strong> <StatusBadge status={selectedJob.publicStatus} /> (Internal:{' '}
                <span className="mono">{selectedJob.status}</span>)
              </div>
              <div>
                <strong>Segments:</strong> {selectedJob.segmentCount} • <strong>Attempts:</strong>{' '}
                {selectedJob.attempts}/{selectedJob.maxAttempts}
              </div>
              {selectedJob.reason && (
                <div className="alert alert-error">Failure Reason: {selectedJob.reason}</div>
              )}
              <div>
                <strong>Lifecycle Events</strong>
                <div className="stack" style={{ gap: 8, marginTop: 8 }}>
                  {selectedJob.events.map((ev, idx) => (
                    <div
                      key={idx}
                      style={{
                        border: '1px solid #E2E8F0',
                        borderRadius: 8,
                        padding: '8px 12px',
                        background: '#F8FAFC'
                      }}
                    >
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <strong>
                          {ev.fromStatus || 'NEW'} → {ev.toStatus}
                        </strong>
                        <span style={{ fontSize: 11.5, color: '#64748B' }}>
                          {ev.actorType} • {formatDateTime(ev.createdAt)}
                        </span>
                      </div>
                      {ev.reason && (
                        <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>{ev.reason}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
