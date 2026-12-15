import React, { useEffect, useState } from 'react';
import { BarChart3, RefreshCw } from 'lucide-react';
import { adminApi } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import type { AnalyticsResponse } from '../types';

export const AnalyticsPage: React.FC = () => {
  const [days, setDays] = useState<number>(14);
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load(windowDays = days) {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getAnalytics(windowDays);
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load gateway analytics.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(days);
  }, [days]);

  const maxDaily = data
    ? Math.max(1, ...data.dailySeries.map((d) => Math.max(d.total, d.apiRequests)))
    : 1;

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          {[7, 14, 30, 90].map((d) => (
            <button
              key={d}
              className={`btn btn-sm ${days === d ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setDays(d)}
            >
              Last {d} Days
            </button>
          ))}
        </div>
        <button className="btn btn-secondary" onClick={() => void load(days)} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading && !data ? (
        <div className="card empty-state">Calculating daily metrics...</div>
      ) : data ? (
        <>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title row">
                <BarChart3 size={16} color="#2563EB" />
                Daily SMS & API Volume ({days}d)
              </h3>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: 6,
                  minHeight: 160,
                  padding: '12px 4px',
                  borderBottom: '1px solid #E2E8F0'
                }}
              >
                {data.dailySeries.map((bucket) => {
                  const totalHeight = Math.max(4, Math.round((bucket.total / maxDaily) * 130));
                  const okHeight = Math.round(((bucket.sent + bucket.delivered) / maxDaily) * 130);
                  return (
                    <div
                      key={bucket.date}
                      title={`${bucket.date}: ${bucket.total} SMS (${bucket.sent + bucket.delivered} sent/delivered, ${bucket.failed} failed, ${bucket.apiRequests} API calls)`}
                      style={{
                        flex: '1 0 18px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 4
                      }}
                    >
                      <div
                        style={{
                          width: '100%',
                          maxWidth: 26,
                          height: totalHeight,
                          background: '#BFDBFE',
                          borderRadius: '6px 6px 2px 2px',
                          position: 'relative',
                          overflow: 'hidden'
                        }}
                      >
                        <div
                          style={{
                            position: 'absolute',
                            bottom: 0,
                            left: 0,
                            right: 0,
                            height: Math.min(totalHeight, okHeight),
                            background: '#2563EB'
                          }}
                        />
                      </div>
                      <span style={{ fontSize: 10, color: '#64748B' }}>{bucket.date.slice(5)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Status Breakdown</h3>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Internal State</th>
                      <th>Jobs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(data.jobsByStatus).length === 0 ? (
                      <tr>
                        <td colSpan={2} style={{ color: '#64748B' }}>
                          No SMS jobs recorded yet.
                        </td>
                      </tr>
                    ) : (
                      Object.entries(data.jobsByStatus).map(([status, count]) => (
                        <tr key={status}>
                          <td>
                            <StatusBadge status={status} label={status} />
                          </td>
                          <td style={{ fontWeight: 700 }}>{count}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Daily Ledger</h3>
              </div>
              <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Date (UTC)</th>
                      <th>SMS Total</th>
                      <th>Sent / Delivered</th>
                      <th>Failed</th>
                      <th>API Calls</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.dailySeries].reverse().map((row) => (
                      <tr key={row.date}>
                        <td className="mono">{row.date}</td>
                        <td>{row.total}</td>
                        <td>
                          {row.sent} / {row.delivered}
                        </td>
                        <td style={{ color: row.failed > 0 ? '#DC2626' : '#64748B' }}>{row.failed}</td>
                        <td>{row.apiRequests}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};
