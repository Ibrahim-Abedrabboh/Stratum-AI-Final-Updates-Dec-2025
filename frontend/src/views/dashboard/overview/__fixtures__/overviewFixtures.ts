/**
 * Test fixtures for the Overview composition. Tests only: production code
 * must never import this file, because these numbers are not customer data.
 */

import type { AlertSummary, AutopilotDecisionRow, OverviewKpis } from '../types';

export const mockAlertSummaries: AlertSummary[] = [
  { count: 3, severity: 'critical', focus: 'trust-holds', label: 'Trust holds' },
  { count: 2, severity: 'warning', focus: 'signal-drops', label: 'Signal drops' },
  { count: 5, severity: 'info', focus: 'autopilot-pending', label: 'Autopilot pending' },
];

export const mockAutopilotDecisions: AutopilotDecisionRow[] = [
  {
    id: 'ap-1',
    time: '12:42',
    campaign: 'Summer Sale — Prospecting',
    action: 'pause',
    result: 'held',
    trust: 62,
    acceptedBy: null,
  },
  {
    id: 'ap-2',
    time: '12:31',
    campaign: 'Q2 Promo — Retargeting',
    action: 'budget_increase',
    result: 'executed',
    trust: 91,
    acceptedBy: { name: 'Sara Kim', department: 'Media Buying' },
  },
  {
    id: 'ap-3',
    time: '12:15',
    campaign: 'Spring Lookalikes',
    action: 'bid_adjust',
    result: 'executed',
    trust: 87,
    acceptedBy: { name: 'Omar Haddad', department: 'Performance' },
  },
  {
    id: 'ap-4',
    time: '11:58',
    campaign: 'Brand EU — Search',
    action: 'budget_decrease',
    result: 'pending',
    trust: 74,
    acceptedBy: null,
  },
  {
    id: 'ap-5',
    time: '11:41',
    campaign: 'Cold Audiences — TikTok',
    action: 'pause',
    result: 'blocked',
    trust: 38,
    acceptedBy: null,
  },
];

export const mockKpis: OverviewKpis = {
  trustGate: { status: 'pass', holds: 3 },
  signalHealth: { score: 87, status: 'healthy' },
  roas: { value: 4.2, changePercent: 0.3 },
  pacing: { onTrack: 12, breaches: 2 },
};
