export function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

export function formatRelativeTime(value?: string | null): string {
  if (!value) return 'Never';
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms)) return '—';
  if (ms < 0) {
    const secAhead = Math.round(-ms / 1000);
    if (secAhead < 60) return `in ${secAhead}s`;
    return `in ${Math.round(secAhead / 60)}m`;
  }
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

export function formatStatusBadgeClass(status: string): string {
  const s = (status || '').toUpperCase();
  if (s === 'DELIVERED' || s === 'ACTIVE' || s === 'ONLINE' || s === 'SENT' || s === 'APPROVED' || s === 'OK') {
    return 'badge badge-green';
  }
  if (
    s === 'SENT_TO_MODEM' ||
    s === 'SUBMITTED' ||
    s === 'SENDING' ||
    s === 'CLAIMED' ||
    s === 'QUEUED' ||
    s === 'PENDING' ||
    s === 'PENDING_APPROVAL'
  ) {
    return 'badge badge-blue';
  }
  if (s === 'UNKNOWN' || s === 'EXPIRED' || s === 'CONSUMED' || s === 'SUSPENDED') {
    return 'badge badge-amber';
  }
  if (s === 'FAILED' || s === 'REVOKED' || s === 'CANCELLED' || s === 'OFFLINE' || s === 'ERROR') {
    return 'badge badge-red';
  }
  return 'badge badge-slate';
}

export function normalizeDisplayStatus(status: string): string {
  if (status === 'PENDING' || status === 'CLAIMED') return 'QUEUED';
  if (status === 'SUBMITTED') return 'SENT_TO_MODEM';
  return status;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0s';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
