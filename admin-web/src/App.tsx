import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  Key,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  ShieldCheck,
  Smartphone,
  UserCheck,
  Webhook,
  X
} from 'lucide-react';
import { adminApi } from './api';
import { MaygamLogoMark } from './components/StatusBadge';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ApiKeysPage } from './pages/ApiKeysPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { ClientsPage } from './pages/ClientsPage';
import { DevicesPage } from './pages/DevicesPage';
import { LoginPage } from './pages/LoginPage';
import { MessagesPage } from './pages/MessagesPage';
import { OverviewPage } from './pages/OverviewPage';
import { ProfilePage } from './pages/ProfilePage';
import { QueuePage } from './pages/QueuePage';
import { SettingsPage } from './pages/SettingsPage';
import { WebhooksPage } from './pages/WebhooksPage';
import type { AdminPageId, AdminUser } from './types';

interface NavEntry {
  id: AdminPageId;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
}

const NAV_ITEMS: NavEntry[] = [
  {
    id: 'overview',
    label: 'Overview',
    subtitle: 'Real-time SMS volume, device health & alerts',
    icon: <LayoutDashboard size={17} />
  },
  {
    id: 'devices',
    label: 'Android Devices',
    subtitle: 'Authorized SIM nodes, Direct Connect & token rotation',
    icon: <Smartphone size={17} />
  },
  {
    id: 'messages',
    label: 'SMS Messages',
    subtitle: 'Full SMS history, masked recipients & status timelines',
    icon: <MessageSquare size={17} />
  },
  {
    id: 'queue',
    label: 'SMS Queue',
    subtitle: 'Pending jobs, active leases & UNKNOWN reconciliation',
    icon: <ListChecks size={17} />
  },
  {
    id: 'clients',
    label: 'API Clients',
    subtitle: 'Connected apps, quotas & rate limit policies',
    icon: <Building2 size={17} />
  },
  {
    id: 'api-keys',
    label: 'API Keys',
    subtitle: 'Scoped Bearer keys & public API integration snippets',
    icon: <Key size={17} />
  },
  {
    id: 'webhooks',
    label: 'Webhooks',
    subtitle: 'Signed event callbacks & delivery attempt history',
    icon: <Webhook size={17} />
  },
  {
    id: 'analytics',
    label: 'Analytics',
    subtitle: 'Daily dispatch metrics, failure breakdown & API trends',
    icon: <BarChart3 size={17} />
  },
  {
    id: 'audit-logs',
    label: 'Audit Logs',
    subtitle: 'Immutable administrator security & pairing audit trail',
    icon: <ShieldCheck size={17} />
  },
  {
    id: 'profile',
    label: 'Admin Profile',
    subtitle: 'Account identity & password management',
    icon: <UserCheck size={17} />
  },
  {
    id: 'settings',
    label: 'Settings',
    subtitle: 'Runtime gateway limits, sweeper & OpenAPI docs',
    icon: <Settings size={17} />
  }
];

export const App: React.FC = () => {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [page, setPage] = useState<AdminPageId>('overview');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  async function refreshSession() {
    try {
      const me = await adminApi.me();
      setUser(me);
      const st = await adminApi.getStats().catch(() => null);
      if (st) setPendingCount(st.pendingPairingApprovals || 0);
    } catch {
      setUser(null);
    } finally {
      setCheckingAuth(false);
    }
  }

  useEffect(() => {
    void refreshSession();
  }, []);

  async function handleLogout() {
    await adminApi.logout().catch(() => {});
    setUser(null);
    setPage('overview');
  }

  if (checkingAuth) {
    return (
      <div className="login-shell">
        <div className="card" style={{ padding: '28px 36px', textAlign: 'center' }}>
          <div className="brand-mark" style={{ margin: '0 auto 12px' }}>
            <MaygamLogoMark size={20} />
          </div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Maygam SMS Gateway</div>
          <div style={{ fontSize: 12.5, color: '#64748B', marginTop: 4 }}>
            Checking administrator session...
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onSuccess={(loggedUser) => {
          setUser(loggedUser);
          void refreshSession();
        }}
      />
    );
  }

  const activeNav = NAV_ITEMS.find((item) => item.id === page) || NAV_ITEMS[0];

  return (
    <div className="layout">
      {drawerOpen && <div className="sidebar-overlay" onClick={() => setDrawerOpen(false)} />}

      <aside className={`sidebar ${drawerOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">
            <MaygamLogoMark size={20} />
          </div>
          <div>
            <div className="brand-title">Maygam</div>
            <div className="brand-subtitle">SMS Gateway Admin</div>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Admin Navigation">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${page === item.id ? 'active' : ''}`}
              onClick={() => {
                setPage(item.id);
                setDrawerOpen(false);
              }}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.id === 'devices' && pendingCount > 0 && (
                <span className="nav-badge">{pendingCount}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div style={{ fontWeight: 600, color: '#0F172A' }}>{user.name}</div>
          <div style={{ fontSize: 11.5, marginBottom: 10 }}>{user.email}</div>
          <button
            className="btn btn-secondary btn-sm"
            style={{ width: '100%' }}
            onClick={() => void handleLogout()}
          >
            <LogOut size={13} />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu-btn"
              onClick={() => setDrawerOpen((v) => !v)}
              aria-label="Toggle navigation"
            >
              {drawerOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <div>
              <h1 className="page-title">{activeNav.label}</h1>
              <p className="page-sub">{activeNav.subtitle}</p>
            </div>
          </div>
          <div className="row">
            <span className="badge badge-blue">
              <Activity size={12} />
              Maygam Gateway v1
            </span>
          </div>
        </header>

        <main className="content">
          {user.mustChangePassword && page !== 'profile' && (
            <div className="alert alert-warning" style={{ marginBottom: 16 }}>
              <span>
                Security notice: Your administrator password should be updated from its initial
                seed value.
              </span>
              <button className="btn btn-primary btn-sm" onClick={() => setPage('profile')}>
                Update Password
              </button>
            </div>
          )}

          {page === 'overview' && <OverviewPage onNavigate={setPage} />}
          {page === 'devices' && <DevicesPage />}
          {page === 'messages' && <MessagesPage />}
          {page === 'queue' && <QueuePage />}
          {page === 'clients' && <ClientsPage />}
          {page === 'api-keys' && <ApiKeysPage />}
          {page === 'webhooks' && <WebhooksPage />}
          {page === 'analytics' && <AnalyticsPage />}
          {page === 'audit-logs' && <AuditLogsPage />}
          {page === 'profile' && <ProfilePage user={user} onPasswordChanged={refreshSession} />}
          {page === 'settings' && <SettingsPage onSignOut={handleLogout} />}
        </main>
      </div>
    </div>
  );
};
