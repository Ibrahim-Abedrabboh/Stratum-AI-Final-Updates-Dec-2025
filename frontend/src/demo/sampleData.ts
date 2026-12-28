/**
 * Invented sample data for the public demo build. No real customer, campaign
 * or account appears here.
 *
 * Totals on every page derive from CAMPAIGNS (last 30 days), so the numbers
 * agree across pages. Dates are relative to now, so the demo does not age.
 */

import type { ActionsSummary, AutopilotAction, OutcomeSummary } from '@/api/autopilot';
import type {
  AnomalySummaryResponse,
  CDPSegment,
  ConnectedPlatform,
  EventStatisticsResponse,
  PlatformAudience,
  ProfileStatisticsResponse,
  SyncJob,
} from '@/api/cdp';
import type { DashboardOverviewResponse, MetricValue, SignalHealthSummary } from '@/api/dashboard';
import type {
  AutopilotState,
  ConfidenceData,
  EmqIncident,
  EmqScore,
  PlaybookItem,
} from '@/api/emqV2';
import type { CommandCenterItem, CommandCenterResponse } from '@/api/hooks/useTenantDashboard';
import type { COGSUpload, MarginRule, ProductCatalog } from '@/api/profit';
import type { QAFixPlaybookResponse } from '@/api/qaFixes';
import type {
  DeliveryChannelConfig,
  ReportExecution,
  ReportTemplate,
  ScheduledReport,
} from '@/api/reporting';
import type { TrustGateStatusData, TrustStatusData } from '@/api/trustLayer';

export const TENANT_ID = 1;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = Date.now();
const ago = (ms: number) => new Date(now - ms).toISOString();
const ahead = (ms: number) => new Date(now + ms).toISOString();
const day = (offset: number) => new Date(now + offset * DAY).toISOString().slice(0, 10);
const round = (n: number, places = 0) => Number(n.toFixed(places));

type Platform = 'meta' | 'google' | 'tiktok' | 'snapchat';

interface SeedCampaign {
  id: number;
  name: string;
  platform: Platform;
  status: 'active' | 'paused';
  objective: 'awareness' | 'consideration' | 'conversion';
  budget: number;
  spend: number;
  revenue: number;
  impressions: number;
  clicks: number;
  conversions: number;
}

const CAMPAIGNS: SeedCampaign[] = [
  { id: 1, name: 'KSA Prospecting - Broad', platform: 'meta', status: 'active', objective: 'conversion', budget: 12000, spend: 10700, revenue: 44940, impressions: 1070000, clicks: 19260, conversions: 411 },
  { id: 2, name: 'UAE Retargeting - Cart', platform: 'meta', status: 'active', objective: 'conversion', budget: 4500, spend: 4100, revenue: 25420, impressions: 256000, clicks: 6656, conversions: 232 },
  { id: 3, name: 'Kuwait Lookalike 1%', platform: 'meta', status: 'active', objective: 'conversion', budget: 3750, spend: 3450, revenue: 11385, impressions: 320000, clicks: 5120, conversions: 104 },
  { id: 4, name: 'Brand Search - GCC', platform: 'google', status: 'active', objective: 'conversion', budget: 6000, spend: 5300, revenue: 37630, impressions: 159000, clicks: 14310, conversions: 344 },
  { id: 5, name: 'Shopping - Best Sellers', platform: 'google', status: 'active', objective: 'conversion', budget: 9000, spend: 8050, revenue: 36225, impressions: 805000, clicks: 16100, conversions: 331 },
  { id: 6, name: 'Performance Max - Qatar', platform: 'google', status: 'active', objective: 'conversion', budget: 4000, spend: 3650, revenue: 9490, impressions: 456000, clicks: 5928, conversions: 87 },
  { id: 7, name: 'Creator Ads - Skincare', platform: 'tiktok', status: 'active', objective: 'consideration', budget: 5000, spend: 4700, revenue: 15510, impressions: 1175000, clicks: 14100, conversions: 142 },
  { id: 8, name: 'Weekend Offer - Video', platform: 'tiktok', status: 'paused', objective: 'conversion', budget: 2500, spend: 1550, revenue: 2325, impressions: 387500, clicks: 3488, conversions: 21 },
  { id: 9, name: 'Story Ads - Riyadh', platform: 'snapchat', status: 'active', objective: 'consideration', budget: 3250, spend: 2850, revenue: 8265, impressions: 712500, clicks: 7125, conversions: 76 },
  { id: 10, name: 'App Installs - Jeddah', platform: 'snapchat', status: 'paused', objective: 'awareness', budget: 2000, spend: 1150, revenue: 1610, impressions: 287500, clicks: 2300, conversions: 15 },
];

const PLATFORMS: Platform[] = ['meta', 'google', 'tiktok', 'snapchat'];

const sum = (rows: SeedCampaign[], key: 'budget' | 'spend' | 'revenue' | 'impressions' | 'clicks' | 'conversions') =>
  rows.reduce((total, row) => total + row[key], 0);

const spend = sum(CAMPAIGNS, 'spend');
const revenue = sum(CAMPAIGNS, 'revenue');
const conversions = sum(CAMPAIGNS, 'conversions');
const impressions = sum(CAMPAIGNS, 'impressions');
const clicks = sum(CAMPAIGNS, 'clicks');
const roas = round(revenue / spend, 2);
const active = CAMPAIGNS.filter((c) => c.status === 'active').length;

// -----------------------------------------------------------------------------
// Campaigns
// -----------------------------------------------------------------------------

/** The list view reads flat metrics; the detail view reads `metrics`. */
const campaignRows = CAMPAIGNS.map((c) => ({
  ...c,
  roas: round(c.revenue / c.spend, 2),
  ctr: round((c.clicks / c.impressions) * 100, 2),
  tenantId: TENANT_ID,
  platformCampaignId: `sample-${c.id}`,
  dailyBudget: round(c.budget / 30),
  currency: 'USD',
  startDate: day(-45),
  endDate: null,
  createdAt: ago(46 * DAY),
  updatedAt: ago(2 * HOUR),
  lastSyncedAt: ago(0.4 * HOUR),
  metrics: {
    campaignId: String(c.id),
    date: day(0),
    spend: c.spend,
    impressions: c.impressions,
    clicks: c.clicks,
    conversions: c.conversions,
    revenue: c.revenue,
    roas: round(c.revenue / c.spend, 2),
    ctr: round((c.clicks / c.impressions) * 100, 2),
    cpc: round(c.spend / c.clicks, 2),
    cpa: round(c.spend / c.conversions, 2),
    reach: null,
    frequency: null,
  },
}));

const campaignList = { items: campaignRows, total: campaignRows.length, skip: 0, limit: 50 };

// -----------------------------------------------------------------------------
// Overview
// -----------------------------------------------------------------------------

function metric(value: number, changePercent: number, formatted: string): MetricValue {
  return {
    value,
    previous_value: round(value / (1 + changePercent / 100), 2),
    change_percent: changePercent,
    trend: changePercent > 0 ? 'up' : 'down',
    formatted,
  };
}

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

// 40% EMQ, 25% freshness, 20% variance, 15% anomaly, as in the Trust Engine.
const HEALTH_COMPONENTS = { emq: 92, freshness: 92, variance: 78, anomaly: 88 };
const HEALTH_SCORE = Math.round(
  HEALTH_COMPONENTS.emq * 0.4 +
    HEALTH_COMPONENTS.freshness * 0.25 +
    HEALTH_COMPONENTS.variance * 0.2 +
    HEALTH_COMPONENTS.anomaly * 0.15
);

const signalHealth: SignalHealthSummary = {
  overall_score: HEALTH_SCORE,
  status: 'healthy',
  emq_score: 9.2,
  data_freshness_minutes: 24,
  api_health: true,
  // Left empty: Overview's "Signal drops" panel shows fixed figures of its own
  // that would contradict this score. The delay appears on Signal quality.
  issues: [],
  autopilot_enabled: true,
};

const dashboardOverview: DashboardOverviewResponse = {
  onboarding_complete: true,
  has_connected_platforms: true,
  has_campaigns: true,
  period: 'today',
  period_label: 'Today',
  date_range: { start: day(0), end: day(0) },
  metrics: {
    spend: metric(round(spend / 30), 3.1, usd(spend / 30)),
    revenue: metric(round(revenue / 30), 6.4, usd(revenue / 30)),
    roas: metric(roas, 3.2, `${roas}x`),
    conversions: metric(round(conversions / 30), 4.8, String(round(conversions / 30))),
    cpa: metric(round(spend / conversions, 2), -1.6, `$${round(spend / conversions, 2)}`),
    impressions: metric(round(impressions / 30), 2.2, round(impressions / 30).toLocaleString('en-US')),
    clicks: metric(round(clicks / 30), 3.7, round(clicks / 30).toLocaleString('en-US')),
    ctr: metric(round((clicks / impressions) * 100, 2), 1.4, `${round((clicks / impressions) * 100, 2)}%`),
  },
  signal_health: signalHealth,
  platforms: PLATFORMS.map((platform) => {
    const rows = CAMPAIGNS.filter((c) => c.platform === platform);
    return {
      platform,
      status: 'connected' as const,
      spend: sum(rows, 'spend'),
      revenue: sum(rows, 'revenue'),
      roas: round(sum(rows, 'revenue') / sum(rows, 'spend'), 2),
      campaigns_count: rows.length,
      last_synced_at: ago(0.4 * HOUR),
    };
  }),
  total_campaigns: CAMPAIGNS.length,
  active_campaigns: active,
  pending_recommendations: 3,
  active_alerts: 2,
  hidden_metrics: [],
};

const tenantOverview = {
  total_spend: spend,
  total_revenue: revenue,
  portfolio_roas: roas,
  avg_cpa: round(spend / conversions, 2),
};

function commandItem(
  id: number,
  action: CommandCenterItem['action'],
  score: number,
  recommendation: string
): CommandCenterItem {
  const c = CAMPAIGNS.find((row) => row.id === id)!;
  const direction = action === 'scale' ? 1 : action === 'fix' ? -1 : 0;
  return {
    campaign_id: c.id,
    campaign_name: c.name,
    platform: c.platform,
    status: c.status,
    spend: c.spend,
    revenue: c.revenue,
    roas: round(c.revenue / c.spend, 2),
    cpa: round(c.spend / c.conversions, 2),
    ctr: round((c.clicks / c.impressions) * 100, 2),
    conversions: c.conversions,
    scaling_score: score,
    health_score: HEALTH_SCORE,
    action,
    signals: {
      roas_momentum: direction * 12,
      cpa_delta: direction * -8,
      cvr_delta: direction * 6,
      ctr_delta: direction * 4,
    },
    recommendations: [recommendation],
  };
}

const commandItems = [
  commandItem(4, 'scale', 0.62, 'Raise the daily budget by 15%'),
  commandItem(2, 'scale', 0.48, 'Raise the daily budget by 10%'),
  commandItem(7, 'watch', 0.06, 'Keep the budget steady for three more days'),
  commandItem(6, 'fix', -0.41, 'Review the product feed before adding spend'),
];

const commandCenter: CommandCenterResponse = {
  items: commandItems,
  scored_as_of: day(-1),
  summary: { total: commandItems.length, scale: 2, watch: 1, fix: 1, unscored: 0 },
};

function autopilotAction(
  id: number,
  hoursAgo: number,
  campaignId: number,
  type: AutopilotAction['action_type'],
  status: AutopilotAction['status']
): AutopilotAction {
  const c = CAMPAIGNS.find((row) => row.id === campaignId)!;
  const before = round(c.budget / 30);
  return {
    id: `sample-action-${id}`,
    date: day(0),
    action_type: type,
    entity_type: 'campaign',
    entity_id: String(c.id),
    entity_name: c.name,
    platform: c.platform,
    action_json: {},
    before_value: { daily_budget: before },
    after_value: { daily_budget: round(before * (type === 'budget_decrease' ? 0.9 : 1.1)) },
    status,
    created_at: ago(hoursAgo * HOUR),
    approved_at: status === 'applied' ? ago((hoursAgo - 0.2) * HOUR) : null,
    applied_at: status === 'applied' ? ago((hoursAgo - 0.3) * HOUR) : null,
    error: null,
    requires_confirmation: false,
    confirmation_token: null,
    approved_by:
      status === 'applied' ? { id: 1, name: 'Demo User', department: 'Performance' } : null,
  };
}

const autopilotActions = [
  autopilotAction(1, 1, 4, 'budget_increase', 'pending_approval'),
  autopilotAction(2, 3, 2, 'budget_increase', 'applied'),
  autopilotAction(3, 6, 6, 'budget_decrease', 'applied'),
  autopilotAction(4, 9, 8, 'pause_campaign', 'applied'),
  autopilotAction(5, 14, 7, 'bid_decrease', 'dismissed'),
];

const autopilotSummary: ActionsSummary = {
  days: 7,
  start_date: day(-7),
  status_counts: { queued: 0, pending_approval: 1, approved: 0, applied: 3, failed: 0, dismissed: 1 },
  type_counts: {
    budget_increase: 2,
    budget_decrease: 1,
    pause_campaign: 1,
    pause_adset: 0,
    pause_creative: 0,
    enable_campaign: 0,
    enable_adset: 0,
    enable_creative: 0,
    bid_increase: 0,
    bid_decrease: 1,
  },
  platform_counts: { meta: 1, google: 2, tiktok: 2 },
  total: autopilotActions.length,
  pending_approval: 1,
  success_rate: 100,
};

const outcomes: OutcomeSummary = {
  period_start: ago(7 * DAY),
  period_end: ago(0),
  total_value_cents: 0,
  decisions_count: 0,
  saved_cents: 0,
  earned_cents: 0,
  prevented_cents: 0,
  confidence_breakdown: { low: 0, medium: 0, high: 0 },
};

// -----------------------------------------------------------------------------
// Trust Engine and EMQ
// -----------------------------------------------------------------------------

const trustStatus: TrustStatusData = {
  date: day(0),
  overall_status: 'ok',
  automation_allowed: true,
  signal_health: null,
  attribution_variance: null,
  banners: [],
};

const trustGate: TrustGateStatusData = {
  data_available: true,
  as_of_date: day(0),
  signal_health: {
    score: HEALTH_SCORE,
    status: 'healthy',
    components: HEALTH_COMPONENTS,
    issues: ['TikTok purchase events are arriving about 40 minutes late'],
  },
  autopilot_mode: 'normal',
  mode_reason: `Signal health is ${HEALTH_SCORE}, above the pass threshold of 70.`,
  allowed_actions: ['budget_increase', 'budget_decrease', 'pause_campaign', 'bid_decrease'],
  restricted_actions: [],
  thresholds: {
    pass_threshold: 70,
    hold_threshold: 40,
    high_risk_threshold: 80,
    conservative_threshold: 60,
    high_risk_actions: ['budget_increase'],
    conservative_actions: ['budget_decrease', 'bid_decrease'],
    always_allowed_actions: ['pause_campaign'],
  },
};

const emqScore: EmqScore = {
  score: HEALTH_COMPONENTS.emq,
  previousScore: 89,
  confidenceBand: 'reliable',
  drivers: [
    { name: 'Event Match Rate', value: 94, weight: 0.3, status: 'good', trend: 'up' },
    { name: 'Pixel Coverage', value: 95, weight: 0.25, status: 'good', trend: 'flat' },
    { name: 'Conversion Latency', value: 84, weight: 0.2, status: 'warning', trend: 'down' },
    { name: 'Attribution Accuracy', value: 92, weight: 0.15, status: 'good', trend: 'up' },
    { name: 'Data Freshness', value: 93, weight: 0.1, status: 'good', trend: 'up' },
  ],
  lastUpdated: ago(0.4 * HOUR),
};

const confidence: ConfidenceData = {
  band: 'reliable',
  score: HEALTH_COMPONENTS.emq,
  thresholds: { reliable: 90, directional: 60 },
  factors: [
    { name: 'Event match rate', contribution: 26, status: 'positive' },
    { name: 'Pixel coverage', contribution: 23, status: 'positive' },
    { name: 'Conversion latency', contribution: -4, status: 'negative' },
  ],
};

const playbook: PlaybookItem[] = [
  {
    id: 'pb-1',
    title: 'Reduce TikTok event delay',
    description: 'Purchase events arrive about 40 minutes late. Send them from the server.',
    priority: 'high',
    owner: 'Data team',
    estimatedImpact: 5,
    estimatedTime: '2 hours',
    platform: 'TikTok',
    status: 'in_progress',
    actionUrl: null,
  },
  {
    id: 'pb-2',
    title: 'Add phone numbers to Snapchat events',
    description: 'Hashed phone numbers would improve the match rate.',
    priority: 'medium',
    owner: null,
    estimatedImpact: 3,
    estimatedTime: '1 hour',
    platform: 'Snapchat',
    status: 'pending',
    actionUrl: null,
  },
];

const incidents: EmqIncident[] = [
  {
    id: 'inc-1',
    type: 'degradation',
    title: 'TikTok events delayed',
    description: 'Purchase events started arriving late.',
    timestamp: ago(9 * HOUR),
    platform: 'TikTok',
    severity: 'medium',
    recoveryHours: null,
    emqImpact: -3,
  },
  {
    id: 'inc-2',
    type: 'recovery',
    title: 'Google conversions restored',
    description: 'The conversion upload is running normally again.',
    timestamp: ago(3 * DAY),
    platform: 'Google',
    severity: 'low',
    recoveryHours: 4,
    emqImpact: 4,
  },
];

const emqAutopilot: AutopilotState = {
  mode: 'normal',
  reason: null,
  budgetAtRisk: 0,
  allowedActions: trustGate.allowed_actions,
  restrictedActions: [],
};

const recommendations = {
  recommendations: [
    {
      id: 'rec-1',
      type: 'scale',
      priority: 'high',
      title: 'Raise the budget on Brand Search - GCC',
      description: 'ROAS has stayed above 7x for two weeks and the campaign is limited by budget.',
      expected_impact: 9,
    },
    {
      id: 'rec-2',
      type: 'fix',
      priority: 'medium',
      title: 'Review Performance Max - Qatar',
      description: 'ROAS is below target. Check the product feed before adding spend.',
      expected_impact: 5,
    },
  ],
  total: 2,
};

const qaPlaybook: QAFixPlaybookResponse = { items: [], total: 0, estimated_total_impact: 0 };

// -----------------------------------------------------------------------------
// Rules
// -----------------------------------------------------------------------------

/** The Rules view reads this snake_case shape, not the camelCase API type. */
const rules = [
  { id: 1, name: 'Protect ROAS', description: 'Lower the budget when ROAS falls', is_active: true, condition: { field: 'roas', operator: 'less_than', value: '2.0' }, action: { type: 'adjust_budget', config: { change_percent: -10 } }, applies_to: ['All campaigns'], trigger_count: 14, last_triggered: ago(6 * HOUR), cooldown_hours: 24, created_at: ago(60 * DAY) },
  { id: 2, name: 'High CPA alert', description: 'Tell the team when CPA rises', is_active: true, condition: { field: 'cpa', operator: 'greater_than', value: '35' }, action: { type: 'send_alert', config: {} }, applies_to: ['Meta', 'TikTok'], trigger_count: 9, last_triggered: ago(30 * HOUR), cooldown_hours: 12, created_at: ago(48 * DAY) },
  { id: 3, name: 'Pause tired creative', description: 'Pause when fatigue is high', is_active: true, condition: { field: 'fatigue_score', operator: 'greater_than', value: '80' }, action: { type: 'pause_campaign', config: {} }, applies_to: ['All campaigns'], trigger_count: 3, last_triggered: ago(9 * HOUR), cooldown_hours: 48, created_at: ago(35 * DAY) },
  { id: 4, name: 'Slack note on low CTR', description: 'Post to Slack when CTR drops', is_active: false, condition: { field: 'ctr', operator: 'less_than', value: '0.8' }, action: { type: 'notify_slack', config: {} }, applies_to: ['Snapchat'], trigger_count: 5, last_triggered: ago(12 * DAY), cooldown_hours: 24, created_at: ago(30 * DAY) },
];

// -----------------------------------------------------------------------------
// Pacing
// -----------------------------------------------------------------------------

const DAYS_IN_PERIOD = 30;
const ELAPSED = 18;

const targetSeeds = [
  { id: 'target-1', name: 'Monthly ad spend', metric_type: 'spend', target_value: 47500, actual: 28200, platform: null },
  { id: 'target-2', name: 'Monthly revenue', metric_type: 'revenue', target_value: 200000, actual: 125500, platform: null },
  { id: 'target-3', name: 'Google revenue', metric_type: 'revenue', target_value: 85000, actual: 45900, platform: 'google' },
];

const targets = targetSeeds.map(({ actual: _actual, ...t }) => ({
  ...t,
  period_type: 'monthly',
  period_start: day(-ELAPSED),
  period_end: day(DAYS_IN_PERIOD - ELAPSED),
  account_id: null,
  campaign_id: null,
  is_active: true,
}));

const pacingTargets = targetSeeds.map((t) => {
  const expected = (t.target_value * ELAPSED) / DAYS_IN_PERIOD;
  const projected = (t.actual / ELAPSED) * DAYS_IN_PERIOD;
  const pct = (t.actual / expected) * 100;
  return {
    status: 'success',
    target_id: t.id,
    target_name: t.name,
    metric_type: t.metric_type,
    target_value: t.target_value,
    status_flags: { on_track: pct >= 95, at_risk: pct < 95, will_miss: false },
    mtd: { actual: t.actual, expected: round(expected) },
    pacing: { pct: round(pct, 1), completion_pct: round((t.actual / t.target_value) * 100, 1) },
    projection: { eom: round(projected), lower: round(projected * 0.94), upper: round(projected * 1.06) },
    period: { days_elapsed: ELAPSED, days_remaining: DAYS_IN_PERIOD - ELAPSED },
    daily: {
      average: round(t.actual / ELAPSED),
      needed: round((t.target_value - t.actual) / (DAYS_IN_PERIOD - ELAPSED)),
    },
  };
});

const pacingSummary = {
  total: pacingTargets.length,
  on_track: pacingTargets.filter((t) => t.status_flags.on_track).length,
  at_risk: pacingTargets.filter((t) => t.status_flags.at_risk).length,
  will_miss: 0,
};

const pacingAll = { as_of_date: day(0), targets: pacingTargets, summary: pacingSummary };

const googlePacing = pacingTargets[2];
const pacingAlerts = [
  {
    id: 'alert-1',
    target_id: 'target-3',
    alert_type: 'revenue_below_target',
    severity: 'warning',
    status: 'active',
    title: 'Google revenue is behind plan',
    message: `Google revenue is at ${googlePacing.pacing.pct}% of the expected pace.`,
    pacing_date: day(0),
    current_value: googlePacing.mtd.actual,
    target_value: googlePacing.target_value,
    projected_value: googlePacing.projection.eom,
    deviation_pct: round(googlePacing.pacing.pct - 100, 1),
    days_remaining: DAYS_IN_PERIOD - ELAPSED,
    platform: 'google',
    campaign_id: null,
    created_at: ago(5 * HOUR),
  },
];

const pacingAlertStats = {
  total_alerts: 1,
  by_status: { active: 1 },
  by_severity: { warning: 1 },
  by_type: { revenue_below_target: 1 },
};

// -----------------------------------------------------------------------------
// Profit
// -----------------------------------------------------------------------------

const cogs = round(revenue * 0.42);
const grossProfit = revenue - cogs;
const netProfit = grossProfit - spend;

const profitSummary = {
  totalRevenue: revenue,
  totalCogs: cogs,
  grossProfit,
  adSpend: spend,
  netProfit,
  grossMarginPct: round((grossProfit / revenue) * 100, 1),
  netMarginPct: round((netProfit / revenue) * 100, 1),
  roas,
  trueRoas: round(grossProfit / spend, 2),
  profitRoas: round(netProfit / spend, 2),
};

const trueRoas = {
  standardRoas: profitSummary.roas,
  trueRoas: profitSummary.trueRoas,
  profitRoas: profitSummary.profitRoas,
  breakdown: [],
};

const productSeeds: Array<[string, string, string, number, number]> = [
  ['SKN-001', 'Hydrating Face Serum', 'Skincare', 9.5, 68],
  ['SKN-014', 'Daily Sunscreen SPF 50', 'Skincare', 7.2, 61],
  ['FRG-003', 'Oud Eau de Parfum', 'Fragrance', 24, 57],
  ['HAR-021', 'Argan Hair Oil', 'Haircare', 6.1, 64],
  ['SET-008', 'Travel Gift Set', 'Gifts', 18.4, 48],
];

const products: ProductCatalog[] = productSeeds.map(([sku, name, category, cost, margin], i) => ({
  id: `product-${i + 1}`,
  tenantId: TENANT_ID,
  sku,
  name,
  category,
  brand: 'Sample Brand',
  status: 'active',
  defaultCogs: cost,
  defaultMarginPct: margin,
  currency: 'USD',
  tags: [],
  metadata: {},
  createdAt: ago(90 * DAY),
  updatedAt: ago(5 * DAY),
}));

const marginRules: MarginRule[] = [
  { id: 'margin-1', tenantId: TENANT_ID, name: 'Default margin', description: 'Used when a product has no cost', priority: 1, isActive: true, conditions: [], marginType: 'percentage', marginValue: 58, appliesTo: 'all', targetIds: [], effectiveFrom: day(-90), createdAt: ago(90 * DAY), updatedAt: ago(90 * DAY) },
  { id: 'margin-2', tenantId: TENANT_ID, name: 'Fragrance margin', priority: 2, isActive: true, conditions: [], marginType: 'percentage', marginValue: 57, appliesTo: 'category', targetIds: ['Fragrance'], effectiveFrom: day(-60), createdAt: ago(60 * DAY), updatedAt: ago(60 * DAY) },
];

const cogsUploads: COGSUpload[] = [
  { id: 'cogs-1', tenantId: TENANT_ID, filename: 'sample-product-costs.csv', status: 'completed', rowCount: 48, successCount: 48, errorCount: 0, errors: [], uploadedAt: ago(5 * DAY), processedAt: ago(5 * DAY) },
];

// -----------------------------------------------------------------------------
// Attribution. The view reads these shapes, which differ from the API types.
// -----------------------------------------------------------------------------

const CHANNEL_SHARES: Array<[string, number]> = [
  ['Meta Ads', 0.38],
  ['Google Search', 0.24],
  ['Google Shopping', 0.17],
  ['TikTok Ads', 0.12],
  ['Snapchat Ads', 0.09],
];

/** How far each rule shifts credit between the first and last channels. */
const MODEL_TILT: Record<string, number> = {
  first_touch: 0.06,
  last_touch: -0.06,
  linear: 0,
  position_based: 0.02,
  time_decay: -0.03,
  w_shaped: 0.01,
};

const channelShare = (index: number, model: string) => {
  const tilt = MODEL_TILT[model] ?? 0;
  return CHANNEL_SHARES[index][1] + (index === 0 ? tilt : index === 1 ? -tilt : 0);
};

const attributionSummary = (model: string) => ({
  totalConversions: conversions,
  totalRevenue: revenue,
  channelBreakdown: CHANNEL_SHARES.map(([channel], i) => ({
    channel,
    conversions: round(conversions * channelShare(i, model)),
    attributedRevenue: round(revenue * channelShare(i, model)),
    attributionWeight: round(channelShare(i, model), 4),
  })),
});

const COMPARED_MODELS = ['first_touch', 'last_touch', 'linear', 'position_based', 'time_decay'];

const attributionComparison = {
  models: COMPARED_MODELS,
  channels: CHANNEL_SHARES.map(([channel], i) => ({
    channel,
    attributionByModel: Object.fromEntries(
      COMPARED_MODELS.map((model) => [model, round(revenue * channelShare(i, model))])
    ),
  })),
};

const conversionPaths = [
  { path: ['Meta Ads', 'Google Search'], conversions: 378, totalRevenue: 41300, avgTimeToConversion: 4.2 },
  { path: ['Google Search'], conversions: 301, totalRevenue: 32900, avgTimeToConversion: 1.1 },
  { path: ['TikTok Ads', 'Meta Ads', 'Google Search'], conversions: 166, totalRevenue: 18200, avgTimeToConversion: 7.8 },
  { path: ['Snapchat Ads', 'Meta Ads'], conversions: 99, totalRevenue: 10850, avgTimeToConversion: 5.6 },
];

const attributionModels = [
  { id: 'model-1', name: 'Markov chain - all channels', modelType: 'markov_chain', trainedAt: ago(4 * DAY), accuracy: 0.87, status: 'active' },
  { id: 'model-2', name: 'Shapley value - paid channels', modelType: 'shapley_value', trainedAt: ago(11 * DAY), accuracy: 0.84, status: 'archived' },
];

// -----------------------------------------------------------------------------
// Reporting
// -----------------------------------------------------------------------------

const templateSeeds: Array<[string, string, ReportTemplate['reportType'], string]> = [
  ['template-1', 'Weekly performance', 'campaign_performance', 'Spend, revenue and ROAS by campaign'],
  ['template-2', 'Executive summary', 'executive_summary', 'One page for leadership'],
  ['template-3', 'Profit report', 'profit_roas', 'ROAS after product costs'],
];

const reportTemplates: ReportTemplate[] = templateSeeds.map(([id, name, reportType, description]) => ({
  id,
  tenantId: TENANT_ID,
  name,
  description,
  reportType,
  config: { metrics: ['spend', 'revenue', 'roas'] },
  defaultFormat: 'pdf',
  availableFormats: ['pdf', 'excel', 'csv'],
  isActive: true,
  isSystem: true,
  createdAt: ago(80 * DAY),
  updatedAt: ago(10 * DAY),
}));

const reportSchedules: ScheduledReport[] = [
  {
    id: 'schedule-1',
    tenantId: TENANT_ID,
    templateId: 'template-1',
    template: reportTemplates[0],
    name: 'Monday performance email',
    frequency: 'weekly',
    timezone: 'Asia/Dubai',
    dayOfWeek: 1,
    hour: 9,
    minute: 0,
    dateRangeType: 'last_7_days',
    deliveryChannels: ['email'],
    deliveryConfig: { email: { recipients: ['team@example.com'] } },
    isActive: true,
    isPaused: false,
    lastRunAt: ago(3 * DAY),
    lastRunStatus: 'completed',
    nextRunAt: ahead(4 * DAY),
    runCount: 11,
    failureCount: 0,
    createdAt: ago(80 * DAY),
    updatedAt: ago(3 * DAY),
  },
];

const reportExecutions: ReportExecution[] = [3, 10, 17].map((days, i) => ({
  id: `execution-${i + 1}`,
  tenantId: TENANT_ID,
  templateId: 'template-1',
  scheduleId: 'schedule-1',
  executionType: 'scheduled',
  status: 'completed',
  startedAt: ago(days * DAY),
  completedAt: ago(days * DAY - 14_000),
  durationSeconds: 14,
  reportType: 'campaign_performance',
  format: 'pdf',
  dateRangeStart: day(-days - 7),
  dateRangeEnd: day(-days),
  fileSizeBytes: 248_000,
  rowCount: CAMPAIGNS.length,
}));

const deliveryChannels: DeliveryChannelConfig[] = [
  { id: 'channel-1', tenantId: TENANT_ID, channel: 'email', name: 'Team email', isActive: true, isVerified: true, config: {}, createdAt: ago(80 * DAY), updatedAt: ago(80 * DAY) },
];

// -----------------------------------------------------------------------------
// CDP
// -----------------------------------------------------------------------------

const TOTAL_PROFILES = 48_200;
const CUSTOMERS = 11_600;
const DAILY_EVENTS = Array.from({ length: 30 }, (_, i) => ({
  date: day(i - 29),
  count: 21_000 + Math.round(900 * Math.sin(i / 2.2)) + i * 90,
}));
const eventsTotal = DAILY_EVENTS.reduce((total, d) => total + d.count, 0);
const lastWeek = DAILY_EVENTS.slice(-7).reduce((total, d) => total + d.count, 0);
const previousWeek = DAILY_EVENTS.slice(-14, -7).reduce((total, d) => total + d.count, 0);

const profileStatistics: ProfileStatisticsResponse = {
  total_profiles: TOTAL_PROFILES,
  lifecycle_distribution: { anonymous: 19_400, known: 14_900, customer: CUSTOMERS, churned: 2_300 },
  new_profiles_7d: 1_640,
  active_profiles_30d: 27_300,
  profiles_with_email: 25_546,
  profiles_with_phone: 18_798,
  email_coverage_pct: 53,
  phone_coverage_pct: 39,
  total_customers: CUSTOMERS,
  customer_rate_pct: round((CUSTOMERS / TOTAL_PROFILES) * 100, 1),
  revenue: { total: 2_146_000, average: 185, max: 4_120 },
  events: { total: eventsTotal, average_per_profile: round(eventsTotal / TOTAL_PROFILES, 1) },
};

const EVENT_SHARES: Array<[string, number]> = [
  ['page_view', 0.55],
  ['product_view', 0.27],
  ['add_to_cart', 0.11],
  ['checkout_start', 0.045],
  ['purchase', 0.025],
];

const eventStatistics: EventStatisticsResponse = {
  period_days: 30,
  analysis_start: ago(30 * DAY),
  analysis_end: ago(0),
  total_events: eventsTotal,
  unique_profiles: 27_300,
  avg_emq_score: HEALTH_COMPONENTS.emq,
  events_by_name: EVENT_SHARES.map(([event_name, share]) => ({
    event_name,
    count: round(eventsTotal * share),
  })),
  daily_volume: DAILY_EVENTS,
  emq_distribution: [
    { score_range: '80-100', count: round(eventsTotal * 0.7) },
    { score_range: '60-80', count: round(eventsTotal * 0.22) },
    { score_range: '0-60', count: round(eventsTotal * 0.08) },
  ],
  events_by_source: [
    { source_name: 'Website', count: round(eventsTotal * 0.68) },
    { source_name: 'Server', count: round(eventsTotal * 0.32) },
  ],
};

const anomalySummary: AnomalySummaryResponse = {
  health_status: 'healthy',
  events_today: DAILY_EVENTS[29].count,
  events_7d: lastWeek,
  events_prev_7d: previousWeek,
  wow_change_pct: round(((lastWeek - previousWeek) / previousWeek) * 100, 1),
  volume_trend: lastWeek >= previousWeek ? 'increasing' : 'decreasing',
  avg_emq_score: HEALTH_COMPONENTS.emq,
  as_of: ago(0),
};

const segmentSeeds: Array<[string, string, string, number]> = [
  ['segment-1', 'High-value customers', 'Spent more than $300', 2_140],
  ['segment-2', 'Cart abandoners (7 days)', 'Added to cart without buying', 5_320],
  ['segment-3', 'At-risk customers', 'No purchase in 90 days', 3_075],
  ['segment-4', 'New subscribers', 'Joined in the last 30 days', 4_410],
];

const segments: CDPSegment[] = segmentSeeds.map(([id, name, description, count]) => ({
  id,
  name,
  description,
  segment_type: 'dynamic',
  status: 'active',
  rules: { logic: 'and', conditions: [] },
  profile_count: count,
  last_computed_at: ago(3 * HOUR),
  computation_duration_ms: 840,
  auto_refresh: true,
  refresh_interval_hours: 24,
  next_refresh_at: ahead(21 * HOUR),
  tags: [],
  created_at: ago(50 * DAY),
  updated_at: ago(3 * HOUR),
}));

const audienceSeeds: Array<[string, string, PlatformAudience['platform'], number, number]> = [
  ['audience-1', 'segment-1', 'meta', 2_140, 1_563],
  ['audience-2', 'segment-2', 'google', 5_320, 3_458],
  ['audience-3', 'segment-3', 'tiktok', 3_075, 1_660],
];

const audiences: PlatformAudience[] = audienceSeeds.map(([id, segmentId, platform, size, matched]) => ({
  id,
  segment_id: segmentId,
  platform,
  platform_audience_id: `sample-${id}`,
  platform_audience_name: segments.find((s) => s.id === segmentId)!.name,
  ad_account_id: `sample-${platform}-account`,
  description: null,
  auto_sync: true,
  sync_interval_hours: 24,
  is_active: true,
  last_sync_at: ago(4 * HOUR),
  last_sync_status: 'completed',
  platform_size: size,
  matched_size: matched,
  match_rate: round((matched / size) * 100, 1),
  created_at: ago(40 * DAY),
  updated_at: ago(4 * HOUR),
}));

const connectedPlatforms: ConnectedPlatform[] = PLATFORMS.map((platform) => ({
  platform,
  ad_accounts: [{ ad_account_id: `sample-${platform}-account`, ad_account_name: 'Sample account' }],
}));

const syncHistory = (audienceId: string): SyncJob[] => {
  const audience = audiences.find((a) => a.id === audienceId);
  const size = audience?.platform_size ?? 0;
  return [4, 28, 52].map((hours, i) => ({
    id: `${audienceId}-job-${i + 1}`,
    platform_audience_id: audienceId,
    operation: 'update',
    status: 'completed',
    started_at: ago(hours * HOUR),
    completed_at: ago(hours * HOUR - 9_000),
    duration_ms: 9_000,
    profiles_total: size,
    profiles_sent: size,
    profiles_added: 42,
    profiles_removed: 17,
    profiles_failed: 0,
    profiles_suppressed: 0,
    error_message: null,
    triggered_by: 'schedule',
    created_at: ago(hours * HOUR),
  }));
};

// -----------------------------------------------------------------------------
// GET responses by path
// -----------------------------------------------------------------------------

/** Backend envelope used by most endpoints. */
const ok = (data: unknown) => ({ success: true, data });

const t = `/tenant/${TENANT_ID}`;
const ts = `/tenants/${TENANT_ID}`;

const RESPONSES: Record<string, unknown> = {
  '/dashboard/overview': ok(dashboardOverview),
  '/dashboard/signal-health': ok(signalHealth),
  '/campaigns': ok(campaignList),
  [`${t}/dashboard/overview`]: ok(tenantOverview),
  [`${t}/command-center`]: ok(commandCenter),
  [`${t}/autopilot/actions`]: ok({ actions: autopilotActions, count: autopilotActions.length }),
  [`${t}/autopilot/actions/summary`]: ok(autopilotSummary),
  [`${t}/autopilot/outcomes/summary`]: ok(outcomes),
  [`${t}/autopilot/enforcement/settings`]: ok({
    settings: { enforcement_enabled: true, autopilot_frozen: false, default_mode: 'soft_block' },
  }),
  [`/trust${t}/trust-status`]: ok(trustStatus),
  [`/trust${t}/trust-gate`]: ok(trustGate),
  [`${ts}/emq/score`]: ok(emqScore),
  [`${ts}/emq/confidence`]: ok(confidence),
  [`${ts}/emq/playbook`]: ok(playbook),
  [`${ts}/emq/incidents`]: ok(incidents),
  [`${ts}/emq/autopilot-state`]: ok(emqAutopilot),
  [`/insights${t}/recommendations`]: ok(recommendations),
  [`/qa-fixes/${TENANT_ID}/playbook`]: ok(qaPlaybook),
  [`/qa-fixes/${TENANT_ID}/history`]: ok({ history: [], total: 0, skip: 0, limit: 20 }),
  '/rules': ok({ items: rules, total: rules.length, skip: 0, limit: 50 }),
  '/pacing/targets': { targets },
  '/pacing/status': pacingAll,
  '/pacing/summary': pacingAll,
  '/pacing/alerts': { alerts: pacingAlerts },
  '/pacing/alerts/stats': pacingAlertStats,
  '/profit/products': ok({ items: products, total: products.length, skip: 0, limit: 50 }),
  '/profit/margin-rules': ok(marginRules),
  '/profit/metrics/summary': ok(profitSummary),
  '/profit/true-roas': ok(trueRoas),
  '/profit/cogs/uploads': ok(cogsUploads),
  '/attribution/compare': ok(attributionComparison),
  '/attribution/journeys/top-paths': ok(conversionPaths),
  '/attribution/data-driven/models': ok(attributionModels),
  '/reporting/templates': ok(reportTemplates),
  '/reporting/schedules': ok(reportSchedules),
  '/reporting/executions': ok(reportExecutions),
  '/reporting/delivery-channels': ok(deliveryChannels),
  '/cdp/health': { status: 'healthy', module: 'cdp', version: 'demo' },
  '/cdp/profiles/statistics': profileStatistics,
  '/cdp/events/statistics': eventStatistics,
  '/cdp/anomalies/summary': anomalySummary,
  '/cdp/segments': ok({ segments, total: segments.length }),
  '/cdp/audience-sync/platforms': ok(connectedPlatforms),
  '/cdp/audience-sync/audiences': ok({ audiences, total: audiences.length }),
  '/subscription/status': ok({
    tenant_id: TENANT_ID,
    plan: 'enterprise',
    tier: 'enterprise',
    status: 'active',
    is_access_restricted: false,
  }),
};

/** The sample response for a GET, or undefined when the demo has none. */
export function sampleResponse(path: string, params: URLSearchParams): unknown {
  if (path === '/attribution/summary') {
    return ok(attributionSummary(params.get('model') ?? 'linear'));
  }
  const campaign = path.match(/^\/campaigns\/(\d+)$/);
  if (campaign) {
    const row = campaignRows.find((c) => c.id === Number(campaign[1]));
    return row && ok({ ...row, id: String(row.id) });
  }
  const history = path.match(/^\/cdp\/audience-sync\/audiences\/([\w-]+)\/history$/);
  if (history) return ok({ jobs: syncHistory(history[1]) });
  return RESPONSES[path];
}
