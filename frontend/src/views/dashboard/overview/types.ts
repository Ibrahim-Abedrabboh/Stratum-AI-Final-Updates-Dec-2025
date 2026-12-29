/**
 * Shared types for the Overview composition.
 *
 * Real API hooks shape the source data; these intermediate types are what
 * the UI sub-components consume. Keeping them centralized here means the
 * sub-components stay agnostic of which hook fed them, which makes mocking
 * + future API swaps trivial.
 */

import type { InsightItem } from '@/components/primitives/InsightsPanel';
import type { TargetMetric } from '@/api/pacing';
import type { SignalHealthStatus } from '@/api/trustLayer';
import type { TrustGateKpiStatus } from './trustGateStatus';

export type FocusKey =
  | 'trust-holds'
  | 'signal-drops'
  | 'pacing-breaches'
  | 'autopilot-pending'
  | 'all-clear';

export type AlertSeverity = 'critical' | 'warning' | 'info';

export interface AlertSummary {
  /** Total alerts that match this focus key. */
  count: number;
  severity: AlertSeverity;
  /** Stable focus key — clicking the chip drives the FocusPane. */
  focus: FocusKey;
  /** Human label for the chip. */
  label: string;
}

/** An autopilot action the backend is holding for manual review. */
export interface TrustHoldRow {
  id: string;
  campaign: string;
  platform: string;
  /** Why it is held, when the backend recorded a reason. */
  reason: string | null;
  heldAt: string | null;
  action: AutopilotDecisionRow['action'];
  /** True when an operator may confirm it (a soft block with a live token). */
  canConfirm: boolean;
}

/** An active target whose pacing is at risk or will miss. */
export interface PacingBreachRow {
  id: string;
  target: string;
  metric: TargetMetric;
  actual: number;
  targetValue: number;
  /** Actual as a % of what was expected by today. */
  pacingPct: number;
  daysRemaining: number;
}

export interface AutopilotDecisionRow {
  id: string;
  time: string;
  campaign: string;
  action: 'budget_increase' | 'budget_decrease' | 'pause' | 'enable' | 'bid_adjust' | 'other';
  result: 'executed' | 'held' | 'blocked' | 'pending';
  /** Trust score at decision time; null when the backend sent none. */
  trust: number | null;
  /** Who accepted the action; null when unapproved or auto-executed. */
  acceptedBy: { name: string | null; department: string | null } | null;
}

/** Measured signal health. A null figure was not measured. */
export interface SignalDetail {
  status: SignalHealthStatus;
  emqScore: number | null;
  eventLossPct: number | null;
  affectedPlatforms: string[];
  issues: string[];
}

/** The four overview KPIs. A null block has no data and shows as a dash. */
export interface OverviewKpis {
  trustGate: { status: TrustGateKpiStatus; holds: number } | null;
  signalHealth: { score: number; status: 'healthy' | 'degraded' | 'critical' } | null;
  roas: { value: number; changePercent: number | null } | null;
  pacing: { onTrack: number; breaches: number } | null;
}

export type Insight = InsightItem;
