// =============================================================================
// Stratum AI — Compliance Dashboard (Gap #5)
// =============================================================================

import { useState } from 'react';
import { cn } from '@/lib/utils';
import {
  ShieldCheckIcon,
  MagnifyingGlassIcon,
  ArrowPathIcon,
  UserGroupIcon,
  DocumentTextIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';

import { API_BASE_URL } from '@/api/client';
import { getApiErrorMessage } from '@/lib/apiError';
import { tx } from '@/i18n/tx';

const API_URL = API_BASE_URL;
const getToken = () => sessionStorage.getItem('access_token') || '';

/**
 * Parse a compliance API response, raising on a non-2xx status so the caller
 * shows the error instead of an empty table (B-071).
 */
class ComplianceRequestError extends Error {
  readonly isAxiosError = true;
  readonly response: { status: number; data: unknown };

  constructor(status: number, data: unknown) {
    super(`Request failed with status ${status}`);
    this.response = { status, data };
  }
}

async function readJson(res: Response): Promise<any> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ComplianceRequestError(res.status, data);
  }
  return data;
}

function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      className="rounded-lg border border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger"
      role="alert"
    >
      {tx(message)}
    </div>
  );
}

export default function ComplianceDashboard() {
  const [activeTab, setActiveTab] = useState<'audit' | 'rbac' | 'gdpr'>('audit');

  return (
    <div className="min-h-screen bg-background text-foreground p-6">
      <div className="max-w-7xl mx-auto">
        <header className="mb-8">
          <h1 className="text-3xl font-bold flex items-center gap-3">
            <ShieldCheckIcon className="w-6 h-6 text-primary" />
            {tx('Compliance & Governance')}
          </h1>
          <p className="text-muted-foreground mt-2">{tx('Audit logs, role-based access control, and data retention policies')}</p>
        </header>

        <div className="flex flex-wrap gap-2 mb-6">
          {[
            { id: 'audit' as const, label: 'Audit Log', icon: DocumentTextIcon },
            { id: 'rbac' as const, label: 'RBAC', icon: UserGroupIcon },
            { id: 'gdpr' as const, label: 'GDPR & Retention', icon: ShieldCheckIcon },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-all',
                activeTab === tab.id ? 'bg-primary text-primary-foreground' : 'bg-foreground/[0.03] text-muted-foreground hover:bg-foreground/[0.06]'
              )}
            >
              <tab.icon className="w-5 h-5" />
              {tx(tab.label)}
            </button>
          ))}
        </div>

        {activeTab === 'audit' && <AuditLogPanel />}
        {activeTab === 'rbac' && <RBACPanel />}
        {activeTab === 'gdpr' && <GDPRPanel />}
      </div>
    </div>
  );
}

// ── Audit Log Panel ─────────────────────────────────────────────────────────

function AuditLogPanel() {
  
  const [filters, setFilters] = useState({
    dateFrom: '',
    dateTo: '',
    actions: '',
    resourceTypes: '',
    severity: '',
    searchTerm: '',
  });
  const [loading, setLoading] = useState(false);
  const [entries, setEntries] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    const token = getToken();
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {};
      if (filters.dateFrom) body.date_from = filters.dateFrom;
      if (filters.dateTo) body.date_to = filters.dateTo;
      if (filters.actions) body.actions = filters.actions.split(',').map((s) => s.trim());
      if (filters.resourceTypes) body.resource_types = filters.resourceTypes.split(',').map((s) => s.trim());
      if (filters.severity) body.severity = filters.severity.split(',').map((s) => s.trim());
      if (filters.searchTerm) body.search_term = filters.searchTerm;

      const res = await fetch(`${API_URL}/admin/compliance/audit-log/search?page=${page}&page_size=50`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify(body),
      });
      const data = await readJson(res);
      if (data.success) {
        setEntries(data.data.entries || []);
        setTotal(data.data.total || 0);
      }
    } catch (e) {
      setError(tx(getApiErrorMessage(e)));
    }
    setLoading(false);
  };

  const severityBadge = (s: string) => {
    if (s === 'critical') return 'bg-danger/20 text-danger';
    if (s === 'warning') return 'bg-warning/20 text-warning';
    return 'bg-success/20 text-success';
  };

  return (
    <div className="space-y-4">
      <ErrorBanner message={tx(error)} />
      <div className="bg-card border border-border rounded-xl p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 mb-3">
          <div>
            <label className="text-xs text-muted-foreground">{tx('From')}</label>
            <input type="date" value={filters.dateFrom} onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })} className="w-full bg-foreground/[0.03] border border-foreground/10 rounded px-2 py-1.5 text-sm text-foreground" />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">{tx('To')}</label>
            <input type="date" value={filters.dateTo} onChange={(e) => setFilters({ ...filters, dateTo: e.target.value })} className="w-full bg-foreground/[0.03] border border-foreground/10 rounded px-2 py-1.5 text-sm text-foreground" />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">{tx('Severity')}</label>
            <input value={filters.severity} onChange={(e) => setFilters({ ...filters, severity: e.target.value })} placeholder={tx('info,warning,critical')} className="w-full bg-foreground/[0.03] border border-foreground/10 rounded px-2 py-1.5 text-sm text-foreground placeholder-muted-foreground" />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">{tx('Search')}</label>
            <div className="flex gap-1">
              <input value={filters.searchTerm} onChange={(e) => setFilters({ ...filters, searchTerm: e.target.value })} placeholder={tx('keyword...')} className="min-w-0 flex-1 bg-foreground/[0.03] border border-foreground/10 rounded px-2 py-1.5 text-sm text-foreground placeholder-muted-foreground" />
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={search} disabled={loading} className="bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground px-4 py-1.5 rounded-full text-sm font-medium flex items-center gap-2 transition-colors">
            {loading ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <MagnifyingGlassIcon className="w-4 h-4" />}
            {tx('Search')}
          </button>
          <button onClick={() => { setFilters({ dateFrom: '', dateTo: '', actions: '', resourceTypes: '', severity: '', searchTerm: '' }); setEntries([]); setTotal(0); }} className="bg-foreground/[0.03] hover:bg-foreground/[0.06] text-muted-foreground px-4 py-1.5 rounded-lg text-sm transition-colors">
            {tx('Reset')}
          </button>
        </div>
      </div>

      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-foreground/10 bg-foreground/[0.02]">
                <th className="text-start py-3 px-4 text-muted-foreground font-medium">{tx('Time')}</th>
                <th className="text-start py-3 px-4 text-muted-foreground font-medium">{tx('User')}</th>
                <th className="text-start py-3 px-4 text-muted-foreground font-medium">{tx('Action')}</th>
                <th className="text-start py-3 px-4 text-muted-foreground font-medium">{tx('Resource')}</th>
                <th className="text-start py-3 px-4 text-muted-foreground font-medium">{tx('Severity')}</th>
                <th className="text-start py-3 px-4 text-muted-foreground font-medium">{tx('Details')}</th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-muted-foreground">{tx('No entries found. Apply filters and search.')}</td>
                </tr>
              )}
              {entries.map((entry, i) => (
                <tr key={i} className="border-b border-foreground/5 hover:bg-foreground/[0.02]">
                  <td className="py-3 px-4 text-muted-foreground whitespace-nowrap">{entry.timestamp?.slice(0, 16).replace('T', ' ')}</td>
                  <td className="py-3 px-4 text-foreground">{entry.user_email || tx('User #{{user_id}}', { user_id: entry.user_id })}</td>
                  <td className="py-3 px-4 text-foreground">{entry.action}</td>
                  <td className="py-3 px-4 text-foreground">{entry.resource_type}{entry.resource_id ? ` #${entry.resource_id}` : ''}</td>
                  <td className="py-3 px-4">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${severityBadge(entry.severity)}`}>{tx(entry.severity)}</span>
                  </td>
                  <td className="py-3 px-4 text-muted-foreground text-xs max-w-xs truncate">{JSON.stringify(entry.details)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {total > 50 && (
          <div className="flex items-center justify-between p-4 border-t border-foreground/10">
            <span className="text-sm text-muted-foreground">{tx('{{total}} total entries', { total })}</span>
            <div className="flex gap-2">
              <button onClick={() => { setPage(Math.max(1, page - 1)); search(); }} disabled={page === 1} className="px-3 py-1 bg-foreground/[0.03] rounded text-sm text-muted-foreground hover:bg-foreground/[0.06] disabled:opacity-30">{tx('Previous')}</button>
              <span className="px-3 py-1 text-sm text-muted-foreground">{tx('Page {{page}}', { page })}</span>
              <button onClick={() => { setPage(page + 1); search(); }} disabled={entries.length < 50} className="px-3 py-1 bg-foreground/[0.03] rounded text-sm text-muted-foreground hover:bg-foreground/[0.06] disabled:opacity-30">{tx('Next')}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── RBAC Panel ──────────────────────────────────────────────────────────────

function RBACPanel() {
  
  const [roles, setRoles] = useState<any[]>([]);
  const [, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRoles = async () => {
    const token = getToken();
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/admin/compliance/rbac/roles`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const data = await readJson(res);
      if (data.success) setRoles(data.data || []);
    } catch (e) {
      setError(tx(getApiErrorMessage(e)));
    }
    setLoading(false);
  };

  useState(() => { fetchRoles(); });

  const builtInRoles = [
    {
      id: 'super_admin',
      name: 'Super Admin',
      description: 'Full platform access — all tenants, all features',
      is_custom: false,
      permissions: [{ resource_type: '*', action: '*' }],
    },
    {
      id: 'tenant_admin',
      name: 'Tenant Admin',
      description: 'Manage tenant settings, users, and billing',
      is_custom: false,
      permissions: [
        { resource_type: 'campaign', action: '*' },
        { resource_type: 'user', action: '*' },
        { resource_type: 'setting', action: '*' },
        { resource_type: 'report', action: '*' },
      ],
    },
    {
      id: 'campaign_manager',
      name: 'Campaign Manager',
      description: 'Create and optimize campaigns, view analytics',
      is_custom: false,
      permissions: [
        { resource_type: 'campaign', action: '*' },
        { resource_type: 'report', action: 'read' },
        { resource_type: 'asset', action: 'read' },
      ],
    },
    {
      id: 'viewer',
      name: 'Viewer',
      description: 'Read-only access to campaigns and dashboards',
      is_custom: false,
      permissions: [
        { resource_type: 'campaign', action: 'read' },
        { resource_type: 'report', action: 'read' },
        { resource_type: 'dashboard', action: 'read' },
      ],
    },
    {
      id: 'approver',
      name: 'Approver',
      description: 'Approve campaign changes and autopilot actions',
      is_custom: false,
      permissions: [
        { resource_type: 'campaign', action: 'approve' },
        { resource_type: 'campaign', action: 'read' },
        { resource_type: 'autopilot', action: 'approve' },
      ],
    },
  ];

  const displayRoles = roles.length > 0 ? roles : builtInRoles;

  return (
    <div className="space-y-6">
      <ErrorBanner message={tx(error)} />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {displayRoles.map((role) => (
          <div key={role.id} className="bg-card border border-border rounded-xl p-5">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-semibold">{tx(role.name)}</h3>
              {!role.is_custom && <span className="text-xs bg-foreground/[0.05] text-muted-foreground px-2 py-0.5 rounded-full">{tx('Built-in')}</span>}
            </div>
            <p className="text-sm text-muted-foreground mb-3">{role.description}</p>
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground font-medium">{tx('Permissions:')}</span>
              {role.permissions.map((p: any, i: number) => (
                <div key={i} className="text-xs text-muted-foreground flex items-center gap-1">
                  <span className="w-1 h-1 rounded-full bg-primary" />
                  {p.resource_type} → {p.action}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="bg-card border border-border rounded-xl p-6">
        <h3 className="text-lg font-semibold mb-4">{tx('Create Custom Role')}</h3>
        <p className="text-sm text-muted-foreground">{tx('Custom roles can be defined with resource-level conditions. Contact support to enable.')}</p>
      </div>
    </div>
  );
}

// ── GDPR Panel ─────────────────────────────────────────────────────────────

function GDPRPanel() {
  
  const [policy, setPolicy] = useState({
    profile_retention_days: 365,
    event_retention_days: 180,
    audit_log_retention_days: 2555,
    campaign_metric_retention_days: 730,
    auto_purge_enabled: true,
  });
  const [preview, setPreview] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const savePolicy = async () => {
    const token = getToken();
    if (!token) return;
    setError(null);
    try {
      const res = await fetch(`${API_URL}/admin/compliance/gdpr/retention-policy`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify(policy),
      });
      await readJson(res);
    } catch (e) {
      setError(tx(getApiErrorMessage(e)));
    }
  };

  const previewPurge = async () => {
    const token = getToken();
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/admin/compliance/gdpr/purge-preview`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const data = await readJson(res);
      if (data.success) setPreview(data.data);
    } catch (e) {
      setError(tx(getApiErrorMessage(e)));
    }
    setLoading(false);
  };

  return (
    <div className="space-y-6">
      <ErrorBanner message={tx(error)} />
      <div className="bg-card border border-border rounded-xl p-6">
        <h3 className="text-lg font-semibold mb-4">{tx('Data Retention Policy')}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[
            { key: 'profile_retention_days', label: 'Profile Retention', min: 30, max: 2555 },
            { key: 'event_retention_days', label: 'Event Retention', min: 7, max: 1095 },
            { key: 'audit_log_retention_days', label: 'Audit Log Retention', min: 365, max: 3650 },
            { key: 'campaign_metric_retention_days', label: 'Campaign Metric Retention', min: 90, max: 1825 },
          ].map((field) => (
            <div key={field.key}>
              <label className="block text-sm text-muted-foreground mb-1">{tx('{{label}} ({{min}}-{{max}} days)', { label: tx(field.label), min: field.min, max: field.max })}</label>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={field.min}
                  max={field.max}
                  value={policy[field.key as keyof typeof policy] as number}
                  onChange={(e) => setPolicy({ ...policy, [field.key]: parseInt(e.target.value) })}
                  className="flex-1 accent-primary"
                />
                <span className="text-sm font-mono w-16 text-end">{policy[field.key as keyof typeof policy]}d</span>
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 mt-4">
          <input
            type="checkbox"
            checked={policy.auto_purge_enabled}
            onChange={(e) => setPolicy({ ...policy, auto_purge_enabled: e.target.checked })}
            className="w-4 h-4 accent-primary"
          />
          <label className="text-sm text-foreground">{tx('Enable automated purge')}</label>
        </div>
        <button onClick={savePolicy} className="mt-4 bg-primary hover:bg-primary/90 text-primary-foreground px-5 py-2 rounded-full text-sm font-medium transition-colors">
          {tx('Save Policy')}
        </button>
      </div>

      <div className="bg-card border border-border rounded-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold">{tx('Purge Preview')}</h3>
          <button
            onClick={previewPurge}
            disabled={loading}
            className="bg-foreground/[0.03] hover:bg-foreground/[0.06] text-foreground px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors"
          >
            {loading ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <TrashIcon className="w-4 h-4" />}
            {tx('Preview Purge')}
          </button>
        </div>
        <p className="text-sm text-muted-foreground mb-4">{tx('See what data would be deleted under current policy. No data is actually deleted.')}</p>

        {preview && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: 'Profiles', count: preview.profiles_to_purge, color: 'text-primary' },
              { label: 'Events', count: preview.events_to_purge, color: 'text-info' },
              { label: 'Audit Logs', count: preview.audit_logs_to_purge, color: 'text-warning' },
              { label: 'Campaign Metrics', count: preview.campaign_metrics_to_purge, color: 'text-success' },
            ].map((item) => (
              <div key={item.label} className="bg-card border border-border rounded-lg p-4 text-center">
                <div className={`text-2xl font-bold ${item.color}`}>{item.count.toLocaleString()}</div>
                <div className="text-xs text-muted-foreground mt-1">{tx(item.label)}</div>
              </div>
            ))}
            <div className="col-span-2 md:col-span-4 bg-card border border-border rounded-lg p-4">
              <div className="text-sm text-muted-foreground">{tx('Estimated space to reclaim:')} <span className="text-foreground font-medium">{preview.total_estimated_mb} {tx('MB')}</span></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
