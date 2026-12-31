/**
 * Glossary Page — landing-themed (ink + ember).
 * Platform terminology & values.
 */

import { useState } from 'react';
import { usePageContent, type GlossaryPageContent } from '@/api/cms';
import { PageLayout } from '@/components/landing/PageLayout';
import { CTA } from '@/components/landing/CTA';
import { MktHero, MktCard } from '@/components/landing/marketing';
import {
  ArrowPathIcon,
  BeakerIcon,
  BoltIcon,
  BookOpenIcon,
  ChartBarIcon,
  Cog6ToothIcon,
  CpuChipIcon,
  CurrencyDollarIcon,
  MagnifyingGlassIcon,
  ShieldCheckIcon,
  SignalIcon,
  UserGroupIcon,
} from '@heroicons/react/24/outline';
import { tx } from '@/i18n/tx';

interface GlossaryTerm {
  term: string;
  definition: string;
  values?: { value: string; description: string }[];
  example?: string;
}

interface GlossaryCategory {
  id: string;
  title: string;
  icon: typeof BookOpenIcon;
  description: string;
  terms: GlossaryTerm[];
}

const glossaryIconMap: Record<string, typeof BookOpenIcon> = {
  ShieldCheckIcon,
  UserGroupIcon,
  ArrowPathIcon,
  BoltIcon,
  ChartBarIcon,
  SignalIcon,
  CurrencyDollarIcon,
  BeakerIcon,
  Cog6ToothIcon,
  CpuChipIcon,
  BookOpenIcon,
};

const fallbackGlossaryData: GlossaryCategory[] = [
  {
    id: 'trust-engine',
    title: 'Trust Engine',
    icon: ShieldCheckIcon,
    description:
      'Core decision-making component that evaluates signal health before automation execution.',
    terms: [
      {
        term: 'Signal Health',
        definition:
          'Composite score (0-100) measuring the reliability and quality of incoming data signals.',
        values: [
          {
            value: 'HEALTHY (70-100)',
            description: 'Full autopilot enabled, automation executes normally',
          },
          {
            value: 'DEGRADED (40-69)',
            description: 'Alert only, manual intervention may be needed',
          },
          {
            value: 'CRITICAL (0-39)',
            description: 'Manual intervention required, automation blocked',
          },
        ],
      },
      {
        term: 'Trust Gate',
        definition:
          'Decision checkpoint that evaluates whether automation should execute based on signal health thresholds.',
        values: [
          { value: 'PASS', description: 'Signal health meets threshold, automation executes' },
          { value: 'HOLD', description: 'Signal health marginal, requires confirmation' },
          { value: 'BLOCK', description: 'Signal health below threshold, automation blocked' },
        ],
      },
      {
        term: 'Autopilot',
        definition:
          'Automated actions that execute when trust gates pass. Includes budget adjustments, campaign pausing, and optimization.',
        values: [
          { value: 'ADVISORY', description: 'Recommend only, never run an action' },
          { value: 'SOFT_BLOCK', description: 'Warn and require user confirmation' },
          { value: 'HARD_BLOCK', description: 'Prevent action entirely, log overrides' },
        ],
      },
      {
        term: 'HEALTHY_THRESHOLD',
        definition:
          'Minimum signal health score (70.0) required for autopilot to execute automatically.',
        example: 'If signal health is 72, autopilot proceeds. If 68, it holds for review.',
      },
      {
        term: 'EMQ (Event Match Quality)',
        definition:
          'Score measuring how well conversion events match platform requirements for attribution.',
        values: [
          {
            value: 'emq_healthy: 90+',
            description: 'Excellent match quality, optimal attribution',
          },
          { value: 'emq_risk: 80-89', description: 'Good quality, minor optimization needed' },
          { value: 'Below 80', description: 'Poor quality, attribution accuracy impacted' },
        ],
      },
    ],
  },
  {
    id: 'cdp',
    title: 'CDP (Customer Data Platform)',
    icon: UserGroupIcon,
    description:
      'Unified customer data infrastructure for profiles, segments, and identity resolution.',
    terms: [
      {
        term: 'Profile',
        definition:
          'Unified customer record combining all known identifiers, traits, and event history.',
      },
      {
        term: 'Lifecycle Stage',
        definition: 'Customer journey stage based on behavior and purchase history.',
        values: [
          { value: 'ANONYMOUS', description: 'Unknown visitor, no identifying information' },
          { value: 'KNOWN', description: 'Identified user (email/phone collected)' },
          { value: 'CUSTOMER', description: 'Has completed at least one purchase' },
          { value: 'CHURNED', description: 'Inactive for defined period (typically 90 days)' },
        ],
      },
      {
        term: 'Identity Resolution',
        definition:
          'Process of merging multiple identifiers into a single customer profile across devices and channels.',
        values: [
          {
            value: 'external_id (100)',
            description: 'Highest priority - customer ID from your system',
          },
          { value: 'email (80)', description: 'High priority - verified email address' },
          { value: 'phone (70)', description: 'High priority - verified phone number' },
          { value: 'device_id (40)', description: 'Medium priority - device fingerprint' },
          { value: 'anonymous_id (10)', description: 'Lowest priority - cookie/session ID' },
        ],
      },
      {
        term: 'Segment',
        definition:
          'Dynamic or static group of profiles based on traits, behaviors, or computed attributes.',
        values: [
          { value: 'STATIC', description: 'Manually defined membership list' },
          { value: 'DYNAMIC', description: 'Rule-based, automatically updated' },
          { value: 'COMPUTED', description: 'ML/algorithm-based grouping' },
        ],
      },
      {
        term: 'Computed Trait',
        definition: 'Derived attribute calculated from profile events and properties.',
        values: [
          { value: 'count', description: 'Count of events (e.g., total_purchases)' },
          { value: 'sum', description: 'Sum of values (e.g., lifetime_revenue)' },
          { value: 'average', description: 'Average value (e.g., avg_order_value)' },
          {
            value: 'first/last',
            description: 'First or last occurrence (e.g., first_purchase_date)',
          },
          {
            value: 'unique_count',
            description: 'Count of unique values (e.g., products_purchased)',
          },
        ],
      },
      {
        term: 'RFM Analysis',
        definition: 'Recency, Frequency, Monetary scoring model for customer value segmentation.',
        values: [
          { value: 'VIP', description: 'Highest value - recent, frequent, high spend' },
          { value: 'HIGH_VALUE', description: 'High value customers' },
          { value: 'MEDIUM_VALUE', description: 'Average value customers' },
          { value: 'LOW_VALUE', description: 'Lower value, opportunity for growth' },
          { value: 'AT_RISK', description: 'Previously active, now showing churn signals' },
        ],
      },
      {
        term: 'Consent Type',
        definition: 'User permission categories for data processing compliance.',
        values: [
          { value: 'analytics', description: 'Permission for analytics/tracking' },
          { value: 'ads', description: 'Permission for advertising targeting' },
          { value: 'email', description: 'Permission for email marketing' },
          { value: 'sms', description: 'Permission for SMS marketing' },
        ],
      },
      {
        term: 'Identity Graph',
        definition:
          'Map of how the identifiers of one customer connect across devices and channels.',
      },
    ],
  },
  {
    id: 'audience-sync',
    title: 'Audience Sync',
    icon: ArrowPathIcon,
    description: 'Push CDP segments to ad platforms for targeting and suppression.',
    terms: [
      {
        term: 'Platform Audience',
        definition:
          'Audience created on ad platform (Meta, Google, TikTok, Snapchat) from CDP segment.',
      },
      {
        term: 'Sync Status',
        definition: 'Current state of audience synchronization job.',
        values: [
          { value: 'PENDING', description: 'Queued for sync' },
          { value: 'PROCESSING', description: 'Currently syncing to platform' },
          { value: 'COMPLETED', description: 'Successfully synchronized' },
          { value: 'FAILED', description: 'Sync failed, check error logs' },
          { value: 'PARTIAL', description: 'Some records failed to sync' },
        ],
      },
      {
        term: 'Match Rate',
        definition:
          'Percentage of hashed identifiers that the ad platform successfully matched to users (0-100%).',
        example:
          'A 65% match rate means 65% of emails sent were matched to platform user accounts.',
      },
      {
        term: 'Sync Operation',
        definition: 'Type of sync action being performed.',
        values: [
          { value: 'CREATE', description: 'Create new audience on platform' },
          { value: 'UPDATE', description: 'Add/remove users from existing audience' },
          { value: 'REPLACE', description: 'Replace entire audience membership' },
          { value: 'DELETE', description: 'Remove audience from platform' },
        ],
      },
      {
        term: 'Auto-Sync Interval',
        definition:
          'Frequency of automatic audience updates. Range: 1 hour to 1 week. Default: 24 hours.',
      },
    ],
  },
  {
    id: 'capi',
    title: 'CAPI (Conversions API)',
    icon: BoltIcon,
    description: 'Server-side event delivery to ad platforms for improved attribution.',
    terms: [
      {
        term: 'Conversions API',
        definition:
          'Server-to-server connection sending conversion events directly to ad platforms, bypassing browser limitations.',
      },
      {
        term: 'PII Hashing',
        definition:
          'SHA256 one-way hashing of personally identifiable information (email, phone) before sending to platforms.',
      },
      {
        term: 'Delivery Status',
        definition: 'Result of sending event to platform.',
        values: [
          { value: 'success', description: 'Event delivered successfully' },
          { value: 'failed', description: 'Delivery failed' },
          { value: 'retrying', description: 'Retry in progress' },
          { value: 'rate_limited', description: 'Platform rate limit exceeded' },
        ],
      },
      {
        term: 'Dead Letter Queue (DLQ)',
        definition:
          'Storage for failed events awaiting retry. Events are retained for 7 days by default.',
        values: [
          { value: 'pending', description: 'Awaiting retry attempt' },
          { value: 'retrying', description: 'Currently being retried' },
          { value: 'recovered', description: 'Successfully delivered after retry' },
          { value: 'expired', description: 'Retry window expired' },
        ],
      },
      {
        term: 'Event Deduplication',
        definition:
          'Prevention of duplicate event processing using event IDs. Default TTL: 24 hours.',
      },
      {
        term: 'EMQ Score Components',
        definition: 'Breakdown of Event Match Quality scoring (total 100 points).',
        values: [
          {
            value: 'Identifier Quality (40pts)',
            description: 'Quality of user identifiers (email, phone, etc.)',
          },
          { value: 'Data Completeness (25pts)', description: 'Completeness of event data fields' },
          { value: 'Timeliness (20pts)', description: 'Recency of event delivery' },
          {
            value: 'Context Richness (15pts)',
            description: 'Additional context (geo, device, campaign)',
          },
        ],
      },
    ],
  },
  {
    id: 'analytics',
    title: 'Analytics & Metrics',
    icon: ChartBarIcon,
    description: 'Performance metrics, KPIs, and calculated values for campaign optimization.',
    terms: [
      {
        term: 'ROAS',
        definition:
          'Return on Ad Spend. Revenue divided by ad spend. A ROAS of 3.0 means $3 revenue per $1 spent.',
        example: 'ROAS = Revenue / Spend = $30,000 / $10,000 = 3.0x',
      },
      {
        term: 'CPA',
        definition: 'Cost Per Acquisition. Total spend divided by number of conversions.',
        example: 'CPA = Spend / Conversions = $10,000 / 200 = $50',
      },
      {
        term: 'CAC',
        definition:
          'Customer Acquisition Cost. Total marketing spend divided by new customers acquired.',
      },
      {
        term: 'LTV',
        definition:
          'Lifetime Value. Predicted total revenue a customer will generate over their relationship.',
      },
      {
        term: 'CVR',
        definition: 'Conversion Rate. Percentage of clicks that result in conversions.',
        example: 'CVR = Conversions / Clicks = 200 / 5000 = 4%',
      },
      {
        term: 'CTR',
        definition: 'Click-Through Rate. Percentage of impressions that result in clicks.',
        example: 'CTR = Clicks / Impressions = 5000 / 100000 = 5%',
      },
      {
        term: 'CPM',
        definition:
          'Cost Per Mille (thousand impressions). Spend divided by impressions, multiplied by 1000.',
        example: 'CPM = (Spend / Impressions) × 1000 = ($10,000 / 100,000) × 1000 = $100',
      },
      {
        term: 'Frequency',
        definition:
          'Average number of times each user sees your ad. High frequency can indicate ad fatigue.',
      },
      {
        term: 'Creative Fatigue',
        definition: 'Decline in performance as audiences see the same creative repeatedly.',
        values: [
          { value: 'HEALTHY (<0.45)', description: 'Creative performing well' },
          { value: 'WATCH (0.45-0.65)', description: 'Monitor for declining performance' },
          { value: 'REFRESH (>0.65)', description: 'Creative needs refresh or replacement' },
        ],
      },
      {
        term: 'CPC',
        definition: 'Cost Per Click. Average cost of each click on your ads. CPC = Spend / Clicks.',
      },
      {
        term: 'Engagement Rate',
        definition:
          'Interactions divided by reach or impressions. Engagement rate = Engagements / Reach × 100.',
      },
      {
        term: 'Creative Lifecycle',
        definition:
          'Stages an ad creative moves through: testing, scaling, mature, fatigued and retired.',
      },
    ],
  },
  {
    id: 'pacing',
    title: 'Pacing & Forecasting',
    icon: SignalIcon,
    description: 'Budget tracking, spend pacing, and performance forecasting.',
    terms: [
      {
        term: 'Pacing',
        definition:
          'Comparison of actual spend/performance vs. target for the period. Expressed as percentage.',
        example:
          "If target is $30k/month and you've spent $20k by day 20, pacing is 100% (on track).",
      },
      {
        term: 'Target Period',
        definition: 'Time frame for pacing targets.',
        values: [
          { value: 'MONTHLY', description: 'Calendar month targets' },
          { value: 'QUARTERLY', description: 'Quarter targets (Q1-Q4)' },
          { value: 'YEARLY', description: 'Annual targets' },
          { value: 'CUSTOM', description: 'Custom date range' },
        ],
      },
      {
        term: 'Pacing Alerts',
        definition: 'Notifications when spend or performance deviates from targets.',
        values: [
          { value: 'UNDERPACING_SPEND', description: 'Behind on spend target' },
          { value: 'OVERPACING_SPEND', description: 'Ahead of spend target' },
          { value: 'ROAS_BELOW_TARGET', description: 'ROAS falling short' },
          { value: 'BUDGET_EXHAUSTION', description: 'Budget running out early' },
        ],
      },
      {
        term: 'Scaling Actions',
        definition: 'Recommended actions based on campaign performance score.',
        values: [
          { value: 'SCALE', description: 'Increase budget - strong performance (score >0.25)' },
          { value: 'WATCH', description: 'Monitor closely - moderate performance' },
          { value: 'FIX', description: 'Troubleshoot issues - poor performance (score <-0.25)' },
          { value: 'PAUSE', description: 'Pause campaign - critical issues' },
        ],
      },
    ],
  },
  {
    id: 'crm',
    title: 'CRM Integration',
    icon: CurrencyDollarIcon,
    description: 'Customer relationship management sync and pipeline attribution.',
    terms: [
      {
        term: 'Writeback',
        definition: 'Syncing Stratum AI data (ad performance, attribution) back to CRM records.',
      },
      {
        term: 'Identity Matching',
        definition: 'Linking CRM contacts to ad platform audiences using email/phone matching.',
      },
      {
        term: 'Pipeline ROAS',
        definition:
          'Return on ad spend calculated using CRM pipeline value instead of just revenue.',
      },
      {
        term: 'Deal Stages',
        definition: 'CRM pipeline stages for tracking sales progression.',
        values: [
          { value: 'LEAD', description: 'New lead entered' },
          { value: 'MQL', description: 'Marketing Qualified Lead' },
          { value: 'SQL', description: 'Sales Qualified Lead' },
          { value: 'OPPORTUNITY', description: 'Active sales opportunity' },
          { value: 'PROPOSAL', description: 'Proposal sent' },
          { value: 'WON/LOST', description: 'Deal closed' },
        ],
      },
      {
        term: 'Attribution Model',
        definition: 'Method for assigning conversion credit to marketing touchpoints.',
        values: [
          { value: 'LAST_TOUCH', description: 'Last touchpoint gets 100% credit' },
          { value: 'FIRST_TOUCH', description: 'First touchpoint gets 100% credit' },
          { value: 'LINEAR', description: 'Equal credit to all touchpoints' },
          { value: 'POSITION_BASED', description: '40% first, 40% last, 20% middle' },
          { value: 'TIME_DECAY', description: 'More credit to recent touchpoints' },
          { value: 'DATA_DRIVEN', description: 'ML-based credit allocation' },
        ],
      },
      {
        term: 'MQL',
        definition:
          'Marketing Qualified Lead. A lead that meets the marketing criteria for handing over to sales.',
      },
      {
        term: 'SQL',
        definition:
          'Sales Qualified Lead. A lead that sales has checked and considers ready for direct contact.',
      },
    ],
  },
  {
    id: 'experiments',
    title: 'A/B Testing & Experiments',
    icon: BeakerIcon,
    description: 'Controlled experiments for testing campaign variations.',
    terms: [
      {
        term: 'Experiment Status',
        definition: 'Current state of an A/B test or experiment.',
        values: [
          { value: 'DRAFT', description: 'Experiment configured but not started' },
          { value: 'RUNNING', description: 'Experiment actively collecting data' },
          { value: 'PAUSED', description: 'Temporarily stopped' },
          { value: 'COMPLETED', description: 'Finished, results available' },
          { value: 'CANCELLED', description: 'Terminated without results' },
        ],
      },
      {
        term: 'Statistical Significance',
        definition:
          'Confidence level that results are not due to random chance. Typically 95% threshold.',
      },
      {
        term: 'Control/Variant',
        definition:
          'Control is the baseline (original), Variant is the test version being compared.',
      },
      {
        term: 'Bayesian A/B Testing',
        definition:
          'Testing method that reports the probability that a variant is the best, rather than only a p-value.',
      },
    ],
  },
  {
    id: 'system',
    title: 'System & Configuration',
    icon: Cog6ToothIcon,
    description: 'System status, configuration values, and operational parameters.',
    terms: [
      {
        term: 'Service Status',
        definition: 'Operational state of platform services.',
        values: [
          { value: 'operational', description: 'Service running normally' },
          { value: 'degraded', description: 'Reduced performance or partial outage' },
          { value: 'outage', description: 'Service unavailable' },
          { value: 'maintenance', description: 'Scheduled maintenance window' },
        ],
      },
      {
        term: 'Alert Severity',
        definition: 'Priority level for system and performance alerts.',
        values: [
          { value: 'INFO', description: 'Informational, no action needed' },
          { value: 'LOW', description: 'Minor issue, low priority' },
          { value: 'MEDIUM', description: 'Moderate issue, should address' },
          { value: 'HIGH', description: 'Significant issue, address soon' },
          { value: 'CRITICAL', description: 'Critical, immediate action required' },
        ],
      },
      {
        term: 'Data Freshness',
        definition:
          'How recently data was last updated. Stale data (>48 hours) may impact accuracy.',
      },
      {
        term: 'Webhook',
        definition: 'HTTP callback that sends real-time notifications when events occur.',
        values: [
          { value: 'campaign.updated', description: 'Campaign settings changed' },
          { value: 'alert.triggered', description: 'Performance alert fired' },
          { value: 'trust_gate.block', description: 'Automation blocked by trust gate' },
          { value: 'sync.completed', description: 'Data sync finished' },
        ],
      },
      {
        term: 'API',
        definition:
          'Application Programming Interface. Rules that let one piece of software communicate with another.',
      },
      {
        term: 'Multi-Tenancy',
        definition:
          'One running system that serves many customers while keeping the data of each one separate.',
      },
      {
        term: 'Row-Level Security (RLS)',
        definition:
          'Database rules that limit which rows each user or customer can read and change.',
      },
      {
        term: 'OAuth',
        definition:
          'Open Authorization. Lets you give an app limited access to an account without sharing your password.',
      },
      {
        term: 'JWT',
        definition:
          'JSON Web Token. A compact, signed token that carries claims, often used to prove that a user is signed in.',
      },
    ],
  },
  {
    id: 'platforms',
    title: 'Ad Platforms',
    icon: CpuChipIcon,
    description: 'Supported advertising platforms and their specific terminology.',
    terms: [
      {
        term: 'Supported Platforms',
        definition: 'Ad networks integrated with Stratum AI.',
        values: [
          { value: 'META', description: 'Facebook, Instagram, Messenger, WhatsApp' },
          { value: 'GOOGLE', description: 'Google Ads, YouTube, Display Network' },
          { value: 'TIKTOK', description: 'TikTok Ads Manager' },
          { value: 'SNAPCHAT', description: 'Snapchat Ads' },
        ],
      },
      {
        term: 'Entity Hierarchy',
        definition: 'Structural levels within ad platforms.',
        values: [
          { value: 'ACCOUNT', description: 'Top-level ad account' },
          { value: 'CAMPAIGN', description: 'Campaign containing ad sets/groups' },
          { value: 'ADSET/ADGROUP', description: 'Targeting and budget groups' },
          { value: 'CREATIVE/AD', description: 'Individual ad creative' },
        ],
      },
      {
        term: 'Conversion Window',
        definition: 'Time period after click/view during which conversions are attributed.',
        values: [
          { value: 'Meta', description: '1-day view, 7-day click typical' },
          { value: 'Google', description: '30-day click window' },
          { value: 'TikTok', description: '7-day click, 1-day view' },
          { value: 'Snapchat', description: '28-day click window' },
        ],
      },
      {
        term: 'Custom Audience',
        definition: 'Platform audience created from your customer data (email, phone lists).',
      },
      {
        term: 'Lookalike/Similar Audience',
        definition: 'Platform-generated audience of users similar to your custom audience.',
      },
    ],
  },
  {
    id: 'business',
    title: 'Business & Revenue',
    icon: CurrencyDollarIcon,
    description: 'Subscription revenue, retention, and margin metrics.',
    terms: [
      {
        term: 'ARR',
        definition:
          'Annual Recurring Revenue. Yearly value of active subscriptions. ARR = MRR × 12.',
      },
      {
        term: 'MRR',
        definition:
          'Monthly Recurring Revenue. Monthly value of all active subscriptions, with annual plans divided by 12.',
      },
      {
        term: 'Churn Rate',
        definition:
          'Percentage of customers or revenue lost over a period. Churn = Lost / Starting × 100.',
      },
      {
        term: 'NRR',
        definition:
          'Net Revenue Retention. Share of recurring revenue kept from existing customers, including upgrades. NRR = (Starting + Expansion − Downgrades − Churn) / Starting × 100.',
      },
      {
        term: 'ARPU',
        definition:
          'Average Revenue Per User. Average monthly revenue per active user. ARPU = MRR / Active users.',
      },
      {
        term: 'CAC Payback Period',
        definition:
          'Months needed to recover the cost of acquiring a customer. Payback = CAC / (ARPU × Gross margin).',
      },
      {
        term: 'Gross Margin',
        definition:
          'Share of revenue left after the cost of goods sold. Gross margin = (Revenue − Cost of goods sold) / Revenue × 100.',
      },
    ],
  },
  {
    id: 'ai',
    title: 'AI & Machine Learning',
    icon: CpuChipIcon,
    description: 'How predictions are made, measured, and explained.',
    terms: [
      {
        term: 'Model Accuracy',
        definition:
          'Percentage of predictions that a model gets right. Accuracy = Correct / Total × 100.',
      },
      {
        term: 'Precision',
        definition:
          'Of the cases predicted positive, the share that really were. Precision = TP / (TP + FP).',
      },
      {
        term: 'Recall',
        definition:
          'Also called sensitivity. Of the cases that really were positive, the share the model found. Recall = TP / (TP + FN).',
      },
      {
        term: 'F1 Score',
        definition:
          'Harmonic mean of precision and recall. F1 = 2 × (Precision × Recall) / (Precision + Recall).',
      },
      {
        term: 'AUC-ROC',
        definition:
          'Area Under the ROC Curve. How well a model separates two classes: 0.5 is no better than chance, 1.0 is perfect.',
      },
      {
        term: 'RMSE',
        definition:
          'Root Mean Square Error. Typical size of the errors in predicted numbers. Lower is better.',
      },
      {
        term: 'SHAP',
        definition: 'Method that shows how much each input pushed a prediction up or down.',
      },
      {
        term: 'Anomaly Detection',
        definition:
          'Finding results far outside the usual pattern, measured in standard deviations from the average. Z = (Value − Mean) / Standard deviation.',
      },
      {
        term: 'LTV Prediction',
        definition:
          'Machine learning estimate of the revenue a customer will bring over the whole relationship.',
      },
    ],
  },
];

export default function GlossaryPage() {
  const { content } = usePageContent<GlossaryPageContent>('glossary');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  // Use CMS data if available, otherwise fallback
  const glossaryData: GlossaryCategory[] = content?.categories?.length
    ? content.categories.map((cat) => ({
        id: cat.id,
        title: cat.name,
        icon: glossaryIconMap[cat.iconName] || BookOpenIcon,
        description: '',
        terms: cat.terms.map((t) => ({
          term: t.term,
          definition: t.definition,
        })),
      }))
    : fallbackGlossaryData;

  const filteredCategories = glossaryData
    .map((category) => ({
      ...category,
      terms: category.terms.filter(
        (term) =>
          term.term.toLowerCase().includes(searchQuery.toLowerCase()) ||
          term.definition.toLowerCase().includes(searchQuery.toLowerCase())
      ),
    }))
    .filter((category) => category.terms.length > 0);

  const totalTerms = glossaryData.reduce((acc, cat) => acc + cat.terms.length, 0);

  return (
    <PageLayout>
      <MktHero
        badge={tx('Glossary')}
        title={tx('Platform')}
        highlight={tx('Terminology')}
        subtitle={tx('Complete reference of {{totalTerms}}+ terms, metrics, and values used across Stratum AI.', { totalTerms })}
      >
        <div
          className="relative mt-6 max-w-xl"
          style={{ animationDelay: '0.35s' }}
        >
          <MagnifyingGlassIcon className="absolute start-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
          <input
            type="text"
            placeholder={tx('Search terms...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full ps-12 pe-4 py-4 rounded-xl bg-card border border-border text-foreground placeholder:text-muted-foreground transition-colors focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
        </div>
      </MktHero>

      {/* Category Navigation */}
      <section className="sticky top-[88px] z-10 bg-background py-3">
        <div className="mkt-wrap">
          <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
            <button
              onClick={() => setActiveCategory(null)}
              className={`px-4 py-2 rounded-full text-meta uppercase whitespace-nowrap transition-colors ${
                activeCategory === null
                  ? 'bg-secondary/10 text-secondary border border-secondary/20'
                  : 'bg-foreground/5 text-muted-foreground hover:text-secondary'
              }`}
            >
              {tx('All Categories')}
            </button>
            {glossaryData.map((category) => (
              <button
                key={category.id}
                onClick={() => setActiveCategory(category.id)}
                className={`px-4 py-2 rounded-full text-meta uppercase whitespace-nowrap transition-colors flex items-center gap-2 ${
                  activeCategory === category.id
                    ? 'bg-secondary/10 text-secondary border border-secondary/20'
                    : 'bg-foreground/5 text-muted-foreground hover:text-secondary'
                }`}
              >
                <category.icon className="w-4 h-4" />
                {tx(category.title)}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Glossary Content */}
      <section className="py-12">
        <div className="max-w-5xl mx-auto px-6 lg:px-8">
          <div className="space-y-16">
            {(activeCategory
              ? filteredCategories.filter((c) => c.id === activeCategory)
              : filteredCategories
            ).map((category) => (
              <div key={category.id} id={category.id}>
                {/* Category Header */}
                <div className="flex items-center gap-4 mb-6">
                  <div className="w-12 h-12 rounded-xl bg-muted flex items-center justify-center">
                    <category.icon className="w-6 h-6 text-secondary" />
                  </div>
                  <div>
                    <h2 className="text-h1 text-foreground font-semibold">{tx(category.title)}</h2>
                    {category.description ? (
                      <p className="text-body text-muted-foreground">{tx(category.description)}</p>
                    ) : null}
                  </div>
                </div>

                {/* Terms */}
                <div className="space-y-4">
                  {category.terms.map((term, index) => (
                    <MktCard key={index} className="p-5">
                      <h3 className="text-h3 text-foreground font-semibold mb-2">{tx(term.term)}</h3>
                      <p className="text-body text-muted-foreground mb-3">{tx(term.definition)}</p>

                      {term.values && (
                        <div className="space-y-2 mt-4">
                          <span className="text-micro uppercase tracking-wide text-muted-foreground">
                            {tx('Values')}
                          </span>
                          <div className="grid gap-2">
                            {term.values.map((value, vIndex) => (
                              <div
                                key={vIndex}
                                className="flex flex-col items-start gap-3 p-3 rounded-lg bg-foreground/[0.03] sm:flex-row"
                              >
                                <code className="px-2 py-1 rounded text-body font-mono flex-shrink-0 bg-secondary/10 text-secondary">
                                  {value.value}
                                </code>
                                <span className="text-body text-muted-foreground">
                                  {tx(value.description)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {term.example && (
                        <div className="mt-4 p-3 rounded-lg bg-muted">
                          <span className="text-micro uppercase tracking-wide text-secondary">
                            {tx('Example')}
                          </span>
                          <p className="text-body text-muted-foreground mt-1">{tx(term.example)}</p>
                        </div>
                      )}
                    </MktCard>
                  ))}
                </div>
              </div>
            ))}

            {filteredCategories.length === 0 && (
              <div className="text-center py-12">
                <p className="text-body text-muted-foreground">
                  {tx('No terms found matching "{{searchQuery}}"', { searchQuery })}
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      <CTA />
    </PageLayout>
  );
}
