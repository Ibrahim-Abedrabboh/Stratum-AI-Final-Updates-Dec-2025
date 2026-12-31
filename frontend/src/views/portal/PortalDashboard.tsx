/**
 * Portal Dashboard - Read-only client/viewer dashboard
 *
 * Shows campaign performance metrics and recent campaigns for portal (VIEWER)
 * users. Includes a "Request Changes" modal for submitting client requests.
 * Uses placeholder data until connected to real APIs.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import apiClient from '@/api/client';
import {
  ArrowTrendingUpIcon,
  ArrowTrendingDownIcon,
  CurrencyDollarIcon,
  ChartBarIcon,
  CursorArrowRaysIcon,
  MegaphoneIcon,
  XMarkIcon,
  PaperAirplaneIcon,
  CheckCircleIcon,
  ClockIcon,
} from '@heroicons/react/24/outline';
import { dateLocale, ltrSign, tx } from '@/i18n/tx';

// ── Theme ──────────────────────────────────────────────────────────────────
const theme = {
  bgBase: 'hsl(var(--background))',
  bgCard: 'hsl(var(--card))',
  bgCardHover: 'hsl(var(--foreground) / 0.06)',
  bgSurface: 'hsl(var(--foreground) / 0.03)',
  bgInput: 'hsl(var(--card))',
  primary: 'hsl(var(--primary))',
  primaryLight: 'hsl(var(--primary) / 0.15)',
  textPrimary: 'hsl(var(--foreground))',
  textSecondary: 'hsl(var(--muted-foreground))',
  textMuted: 'hsl(var(--muted-foreground))',
  border: 'hsl(var(--border))',
  success: 'hsl(var(--success))',
  danger: 'hsl(var(--destructive))',
  warning: 'hsl(var(--warning))',
};

// ── Types ──────────────────────────────────────────────────────────────────
interface MetricCard {
  title: string;
  value: string;
  change: string;
  changeType: 'positive' | 'negative' | 'neutral';
  icon: React.ComponentType<{ className?: string }>;
}

interface Campaign {
  id: string;
  name: string;
  platform: string;
  status: 'active' | 'paused' | 'completed';
  spend: string;
  roas: string;
  conversions: number;
  lastUpdated: string;
}

interface ClientRequest {
  type: 'budget_change' | 'creative_update' | 'targeting_change' | 'pause_campaign' | 'general';
  campaignName: string;
  description: string;
}

const REQUEST_TYPES: { value: ClientRequest['type']; label: string }[] = [
  { value: 'budget_change', label: 'Budget Change' },
  { value: 'creative_update', label: 'Creative Update' },
  { value: 'targeting_change', label: 'Targeting Change' },
  { value: 'pause_campaign', label: 'Pause / Resume Campaign' },
  { value: 'general', label: 'General Request' },
];

// ── Helpers ────────────────────────────────────────────────────────────────
function statusBadge(status: Campaign['status']): { bg: string; text: string; label: string } {
  switch (status) {
    case 'active':
      return { bg: 'hsl(var(--success) / 0.15)', text: theme.success, label: 'Active' };
    case 'paused':
      return { bg: 'hsl(var(--warning) / 0.15)', text: theme.warning, label: 'Paused' };
    case 'completed':
      return { bg: 'hsl(var(--foreground) / 0.08)', text: theme.textSecondary, label: 'Completed' };
  }
}

// ── Component ──────────────────────────────────────────────────────────────
export default function PortalDashboard() {
  const { user } = useAuth();
  const [showRequestModal, setShowRequestModal] = useState(false);
  const timeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    return () => {
      timeoutsRef.current.forEach(clearTimeout);
      timeoutsRef.current.clear();
    };
  }, []);

  const [requestSubmitted, setRequestSubmitted] = useState(false);
  const [requestFailed, setRequestFailed] = useState(false);
  const [requestForm, setRequestForm] = useState<ClientRequest>({
    type: 'general',
    campaignName: '',
    description: '',
  });

  // ── Data state ──
  const [metrics, setMetrics] = useState<MetricCard[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const clientName = user?.name || user?.organization || 'Client';

  // ── Fetch dashboard data ──
  const fetchDashboardData = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      // Fetch overview metrics
      const overviewRes = await apiClient.get('/dashboard/overview');
      const overview = overviewRes.data?.data || overviewRes.data;

      // Map API response to MetricCard format
      const mappedMetrics: MetricCard[] = [];
      if (overview) {
        if (overview.roas !== undefined) {
          mappedMetrics.push({
            title: 'ROAS',
            value: `${Number(overview.roas || 0).toFixed(1)}x`,
            change: overview.roas_change ? `${overview.roas_change > 0 ? ltrSign('+') : ltrSign('')}${overview.roas_change}x vs last month` : '',
            changeType: (overview.roas_change ?? 0) > 0 ? 'positive' : (overview.roas_change ?? 0) < 0 ? 'negative' : 'neutral',
            icon: ArrowTrendingUpIcon,
          });
        }
        if (overview.total_spend !== undefined) {
          const spend = Number(overview.total_spend || 0);
          mappedMetrics.push({
            title: 'Total Spend',
            value: `$${spend.toLocaleString()}`,
            change: overview.spend_change ? `${overview.spend_change > 0 ? ltrSign('+') : ltrSign('')}${overview.spend_change}% vs last month` : '',
            changeType: 'neutral',
            icon: CurrencyDollarIcon,
          });
        }
        if (overview.conversions !== undefined) {
          mappedMetrics.push({
            title: 'Conversions',
            value: Number(overview.conversions || 0).toLocaleString(),
            change: overview.conversions_change ? `${overview.conversions_change > 0 ? ltrSign('+') : ltrSign('')}${overview.conversions_change}% vs last month` : '',
            changeType: (overview.conversions_change ?? 0) > 0 ? 'positive' : (overview.conversions_change ?? 0) < 0 ? 'negative' : 'neutral',
            icon: ChartBarIcon,
          });
        }
        if (overview.ctr !== undefined) {
          mappedMetrics.push({
            title: 'CTR',
            value: `${Number(overview.ctr || 0).toFixed(2)}%`,
            change: overview.ctr_change ? `${overview.ctr_change > 0 ? ltrSign('+') : ltrSign('')}${overview.ctr_change}% vs last month` : '',
            changeType: (overview.ctr_change ?? 0) > 0 ? 'positive' : (overview.ctr_change ?? 0) < 0 ? 'negative' : 'neutral',
            icon: CursorArrowRaysIcon,
          });
        }
      }
      setMetrics(mappedMetrics);

      // Fetch campaigns
      const campaignsRes = await apiClient.get('/campaigns', { params: { limit: 10 } });
      const campaignData = campaignsRes.data?.data || campaignsRes.data?.items || [];
      const mappedCampaigns: Campaign[] = (Array.isArray(campaignData) ? campaignData : []).map((c) => ({
        id: String(c.id),
        name: c.name || '—',
        platform: c.platform || '—',
        status: c.status === 'active' ? 'active' : c.status === 'paused' ? 'paused' : 'completed',
        spend: c.daily_budget_cents ? `$${(c.daily_budget_cents / 100).toLocaleString()}` : '—',
        roas: c.roas ? `${Number(c.roas).toFixed(1)}x` : '—',
        conversions: c.conversions ?? 0,
        lastUpdated: c.updated_at ? new Date(c.updated_at).toLocaleDateString(dateLocale()) : '—',
      }));
      setCampaigns(mappedCampaigns);
    } catch (err: unknown) {
      const axiosErr = err as { response?: { status?: number } };
      const status = axiosErr?.response?.status;
      if (status === 401 || status === 403) {
        setError(tx('Authentication required. Please sign in again.'));
      } else {
        setError(tx('Unable to load dashboard data. Please try again.'));
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const handleSubmitRequest = async () => {
    setRequestFailed(false);
    try {
      await apiClient.post('/clients/portal/requests', {
        type: requestForm.type,
        campaign_name: requestForm.campaignName,
        description: requestForm.description,
      });
      setRequestSubmitted(true);
      const id1 = setTimeout(() => {
        setShowRequestModal(false);
        setRequestSubmitted(false);
        setRequestForm({ type: 'general', campaignName: '', description: '' });
      }, 2000);
      timeoutsRef.current.add(id1);
    } catch {
      setRequestFailed(true);
    }
  };

  return (
    <div className="min-h-screen p-6 md:p-8" style={{ background: theme.bgBase }}>
      {/* ── Welcome Header ─────────────────────────────────────────────── */}
      <div className="mb-8">
        <h1 className="text-2xl md:text-3xl font-bold mb-1" style={{ color: theme.textPrimary }}>
          {tx('Welcome back, {{clientName}}', { clientName })}
        </h1>
        <p className="text-sm" style={{ color: theme.textSecondary }}>
          {tx('Here is an overview of your campaign performance. Data refreshes automatically.')}
        </p>
      </div>

      {/* ── Loading State ──────────────────────────────────────────────── */}
      {isLoading && (
        <div className="flex items-center justify-center py-20">
          <div className="text-center">
            <div className="w-6 h-6 border-2 border-t-transparent rounded-full animate-spin mx-auto mb-3" style={{ borderColor: theme.primary, borderTopColor: 'transparent' }} />
            <p className="text-sm" style={{ color: theme.textSecondary }}>{tx('Loading dashboard...')}</p>
          </div>
        </div>
      )}

      {/* ── Error State ────────────────────────────────────────────────── */}
      {!isLoading && error && (
        <div className="flex items-center justify-center py-20">
          <div className="text-center">
            <p className="text-sm mb-3" style={{ color: 'hsl(var(--danger-text))' }}>{tx(error)}</p>
            <button
              onClick={fetchDashboardData}
              className="px-4 py-2 rounded-lg text-sm font-medium"
              style={{ background: theme.primaryLight, color: 'hsl(var(--primary-text))' }}
            >
              {tx('Retry')}
            </button>
          </div>
        </div>
      )}

      {/* ── Metric Cards ───────────────────────────────────────────────── */}
      {!isLoading && !error && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {metrics.length === 0 ? (
          <div className="col-span-full text-center py-8">
            <p className="text-sm" style={{ color: theme.textMuted }}>{tx('No metrics data available yet.')}</p>
          </div>
        ) : metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <div
              key={metric.title}
              className="rounded-xl p-5 transition-colors duration-200"
              style={{
                background: theme.bgCard,
                border: `1px solid ${theme.border}`,
              }}
            >
              <div className="flex items-center gap-3 mb-3">
                <div
                  className="p-2 rounded-lg"
                  style={{ background: theme.primaryLight }}
                >
                  <span style={{ color: 'hsl(var(--primary-text))' }}><Icon className="h-5 w-5" /></span>
                </div>
                <span className="text-sm font-medium" style={{ color: theme.textSecondary }}>
                  {tx(metric.title)}
                </span>
              </div>
              <p className="text-2xl font-bold mb-1" style={{ color: theme.textPrimary }}>
                {tx(metric.value)}
              </p>
              <div className="flex items-center gap-1.5">
                {metric.changeType === 'positive' && (
                  <ArrowTrendingUpIcon className="h-3.5 w-3.5" style={{ color: 'hsl(var(--success-text))' }} />
                )}
                {metric.changeType === 'negative' && (
                  <ArrowTrendingDownIcon className="h-3.5 w-3.5" style={{ color: 'hsl(var(--danger-text))' }} />
                )}
                <span
                  className="text-xs"
                  style={{
                    color:
                      metric.changeType === 'positive'
                        ? theme.success
                        : metric.changeType === 'negative'
                          ? theme.danger
                          : theme.textMuted,
                  }}
                >
                  {metric.change}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* ── Recent Campaigns ───────────────────────────────────────────── */}
      {!isLoading && !error && (
      <div
        className="rounded-xl overflow-hidden mb-6"
        style={{
          background: theme.bgCard,
          border: `1px solid ${theme.border}`,
        }}
      >
        <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: `1px solid ${theme.border}` }}>
          <div className="flex items-center gap-2">
            <MegaphoneIcon className="h-5 w-5" style={{ color: 'hsl(var(--primary-text))' }} />
            <h2 className="text-lg font-semibold" style={{ color: theme.textPrimary }}>
              {tx('Recent Campaigns')}
            </h2>
          </div>
          <span className="text-xs" style={{ color: theme.textMuted }}>
            {tx('{{count}} campaigns', { count: campaigns.length })}
          </span>
        </div>

        {/* Table Header */}
        <div
          className="hidden md:grid grid-cols-7 gap-4 px-6 py-3 text-xs font-medium uppercase tracking-wider"
          style={{ color: theme.textMuted, borderBottom: `1px solid ${theme.border}` }}
        >
          <div className="col-span-2">{tx('Campaign')}</div>
          <div>{tx('Platform')}</div>
          <div>{tx('Status')}</div>
          <div className="text-end">{tx('Spend')}</div>
          <div className="text-end">{tx('ROAS')}</div>
          <div className="text-end">{tx('Conversions')}</div>
        </div>

        {/* Rows */}
        {campaigns.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <MegaphoneIcon className="h-6 w-6 mx-auto mb-2" style={{ color: theme.textMuted }} />
            <p className="text-sm" style={{ color: theme.textMuted }}>{tx('No campaigns found.')}</p>
          </div>
        ) : campaigns.map((campaign) => {
          const badge = statusBadge(campaign.status);
          return (
            <div
              key={campaign.id}
              className="grid grid-cols-1 md:grid-cols-7 gap-2 md:gap-4 px-6 py-4 items-center transition-colors duration-150"
              style={{ borderBottom: `1px solid ${theme.border}` }}
              onMouseEnter={(e) => (e.currentTarget.style.background = theme.bgCardHover)}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              <div className="col-span-2">
                <p className="font-medium text-sm" style={{ color: theme.textPrimary }}>
                  {campaign.name}
                </p>
                <p className="text-xs md:hidden mt-0.5" style={{ color: theme.textMuted }}>
                  {campaign.platform}
                </p>
              </div>
              <div className="hidden md:block text-sm" style={{ color: theme.textSecondary }}>
                {campaign.platform}
              </div>
              <div>
                <span
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium"
                  style={{ background: badge.bg, color: badge.text }}
                >
                  {tx(badge.label)}
                </span>
              </div>
              <div className="text-sm text-end" style={{ color: theme.textPrimary }}>
                {campaign.spend}
              </div>
              <div className="text-sm text-end font-medium" style={{ color: 'hsl(var(--primary-text))' }}>
                {campaign.roas}
              </div>
              <div className="text-sm text-end" style={{ color: theme.textPrimary }}>
                {campaign.conversions.toLocaleString()}
              </div>
            </div>
          );
        })}

        {/* Footer with last-updated */}
        <div className="px-6 py-3 flex items-center gap-1.5" style={{ background: theme.bgSurface }}>
          <ClockIcon className="h-3.5 w-3.5" style={{ color: theme.textMuted }} />
          <span className="text-xs" style={{ color: theme.textMuted }}>
            {tx('Last updated: just now')}
          </span>
        </div>
      </div>
      )}

      {/* ── Request Changes Button ─────────────────────────────────────── */}
      <div className="flex justify-end">
        <button
          onClick={() => setShowRequestModal(true)}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm transition-colors duration-200"
          style={{
            background: theme.primary,
            color: 'hsl(var(--primary-foreground))',
            boxShadow: `0 0 20px ${theme.primaryLight}`,
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.boxShadow = `0 0 30px hsl(var(--primary) / 0.35)`;
            e.currentTarget.style.transform = 'translateY(-1px)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.boxShadow = `0 0 20px ${theme.primaryLight}`;
            e.currentTarget.style.transform = 'translateY(0)';
          }}
        >
          <PaperAirplaneIcon className="h-4 w-4" />
          {tx('Request Changes')}
        </button>
      </div>

      {/* ── Request Changes Modal ──────────────────────────────────────── */}
      {showRequestModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div
            className="w-full max-w-lg rounded-2xl p-6"
            style={{
              background: 'hsl(var(--card))',
              border: `1px solid ${theme.border}`,
              boxShadow: '0 25px 50px rgba(0, 0, 0, 0.5)',
            }}
          >
            {requestSubmitted ? (
              /* ── Success state ── */
              <div className="text-center py-8">
                <div
                  className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4"
                  style={{ background: `${theme.success}20` }}
                >
                  <CheckCircleIcon className="h-6 w-6" style={{ color: 'hsl(var(--success-text))' }} />
                </div>
                <h3 className="text-xl font-semibold mb-2" style={{ color: theme.textPrimary }}>
                  {tx('Request Submitted')}
                </h3>
                <p className="text-sm" style={{ color: theme.textSecondary }}>
                  {tx('Your account manager will review this and get back to you shortly.')}
                </p>
              </div>
            ) : (
              /* ── Form state ── */
              <>
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-xl font-semibold" style={{ color: theme.textPrimary }}>
                    {tx('Request Changes')}
                  </h3>
                  <button
                    onClick={() => setShowRequestModal(false)}
                    className="p-1.5 rounded-lg transition-colors duration-150"
                    style={{ color: theme.textMuted }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = theme.bgCardHover)}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    <XMarkIcon className="h-5 w-5" />
                  </button>
                </div>

                <div className="space-y-4">
                  {/* Request type */}
                  <div>
                    <label
                      className="block text-sm font-medium mb-1.5"
                      style={{ color: theme.textSecondary }}
                    >
                      {tx('Request Type')}
                    </label>
                    <select
                      value={requestForm.type}
                      onChange={(e) =>
                        setRequestForm((prev) => ({
                          ...prev,
                          type: e.target.value as ClientRequest['type'],
                        }))
                      }
                      className="w-full px-4 py-2.5 rounded-xl text-sm outline-none transition-colors duration-200"
                      style={{
                        background: theme.bgInput,
                        border: `1px solid ${theme.border}`,
                        color: theme.textPrimary,
                      }}
                      onFocus={(e) => {
                        e.target.style.borderColor = theme.primary;
                        e.target.style.boxShadow = `0 0 0 2px ${theme.primaryLight}`;
                      }}
                      onBlur={(e) => {
                        e.target.style.borderColor = theme.border;
                        e.target.style.boxShadow = 'none';
                      }}
                    >
                      {REQUEST_TYPES.map((rt) => (
                        <option key={rt.value} value={rt.value}>
                          {tx(rt.label)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Campaign name */}
                  <div>
                    <label
                      className="block text-sm font-medium mb-1.5"
                      style={{ color: theme.textSecondary }}
                    >
                      {tx('Campaign Name (optional)')}
                    </label>
                    <input
                      type="text"
                      placeholder={tx('e.g. Summer Sale - Search')}
                      value={requestForm.campaignName}
                      onChange={(e) =>
                        setRequestForm((prev) => ({ ...prev, campaignName: e.target.value }))
                      }
                      className="w-full px-4 py-2.5 rounded-xl text-sm outline-none transition-colors duration-200"
                      style={{
                        background: theme.bgInput,
                        border: `1px solid ${theme.border}`,
                        color: theme.textPrimary,
                      }}
                      onFocus={(e) => {
                        e.target.style.borderColor = theme.primary;
                        e.target.style.boxShadow = `0 0 0 2px ${theme.primaryLight}`;
                      }}
                      onBlur={(e) => {
                        e.target.style.borderColor = theme.border;
                        e.target.style.boxShadow = 'none';
                      }}
                    />
                  </div>

                  {/* Description */}
                  <div>
                    <label
                      className="block text-sm font-medium mb-1.5"
                      style={{ color: theme.textSecondary }}
                    >
                      {tx('Description')}
                    </label>
                    <textarea
                      rows={4}
                      placeholder={tx('Describe the changes you would like...')}
                      value={requestForm.description}
                      onChange={(e) =>
                        setRequestForm((prev) => ({ ...prev, description: e.target.value }))
                      }
                      className="w-full px-4 py-2.5 rounded-xl text-sm outline-none resize-none transition-colors duration-200"
                      style={{
                        background: theme.bgInput,
                        border: `1px solid ${theme.border}`,
                        color: theme.textPrimary,
                      }}
                      onFocus={(e) => {
                        e.target.style.borderColor = theme.primary;
                        e.target.style.boxShadow = `0 0 0 2px ${theme.primaryLight}`;
                      }}
                      onBlur={(e) => {
                        e.target.style.borderColor = theme.border;
                        e.target.style.boxShadow = 'none';
                      }}
                    />
                  </div>
                </div>

                {requestFailed && (
                  <p role="alert" className="mt-4 text-sm text-destructive">
                    {tx('Your request was not sent. Try again, or contact your account manager.')}
                  </p>
                )}

                {/* Actions */}
                <div className="flex items-center justify-end gap-3 mt-6">
                  <button
                    onClick={() => setShowRequestModal(false)}
                    className="px-4 py-2 rounded-xl text-sm font-medium transition-colors duration-150"
                    style={{ color: theme.textSecondary, border: `1px solid ${theme.border}` }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = theme.bgCardHover)}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    {tx('Cancel')}
                  </button>
                  <button
                    onClick={handleSubmitRequest}
                    disabled={!requestForm.description.trim()}
                    className="flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-semibold transition-colors duration-200 disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{
                      background: theme.primary,
                      color: 'hsl(var(--primary-foreground))',
                    }}
                    onMouseEnter={(e) => {
                      if (requestForm.description.trim()) {
                        e.currentTarget.style.boxShadow = `0 0 20px ${theme.primaryLight}`;
                      }
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.boxShadow = 'none';
                    }}
                  >
                    <PaperAirplaneIcon className="h-4 w-4" />
                    {tx('Submit Request')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
