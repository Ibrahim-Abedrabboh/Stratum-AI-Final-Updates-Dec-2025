/**
 * useOverviewData — single data adapter for the Overview composition.
 *
 * Fans out to the existing API hooks and maps their responses to the shapes
 * the Overview sub-components consume. It only ever returns the tenant's own
 * data: when an endpoint has none, or fails, that block is null or empty and
 * the UI says so. Never fill a gap with sample figures here.
 */

import { useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useDashboardOverview, useDashboardSignalHealth } from '@/api/dashboard';
import type { SignalHealthSummary } from '@/api/dashboard';
import { useTrustStatus } from '@/api/trustLayer';
import type { SignalHealthData } from '@/api/trustLayer';
import { useAllPacingStatus, usePacingSummary } from '@/api/pacing';
import { useAutopilotActions } from '@/api/autopilot';
import type { AutopilotAction } from '@/api/autopilot';
import { changePercent } from '@/lib/dashboardMetrics';
import { toUiAction } from './actionLabels';
import { trustGateStatus } from './trustGateStatus';
import type {
  AlertSummary,
  AutopilotDecisionRow,
  OverviewKpis,
  PacingBreachRow,
  SignalDetail,
  TrustHoldRow,
} from './types';
import { dateLocale } from '@/i18n/tx';

export interface OverviewData {
  kpis: OverviewKpis;
  alertSummaries: AlertSummary[];
  autopilotDecisions: AutopilotDecisionRow[];
  trustHolds: TrustHoldRow[];
  trustHoldsError: string | null;
  pacingBreaches: PacingBreachRow[];
  pacingError: string | null;
  signal: SignalDetail | null;
  /** True only when the gate, signals and pacing are all confirmed good. */
  nominal: boolean;
  isLoading: boolean;
  error: string | null;
  /** False when the user has no workspace, so there is nothing to load. */
  hasTenant: boolean;
}

const NO_TENANT: OverviewData = {
  kpis: { trustGate: null, signalHealth: null, roas: null, pacing: null },
  alertSummaries: [],
  autopilotDecisions: [],
  trustHolds: [],
  trustHoldsError: null,
  pacingBreaches: [],
  pacingError: null,
  signal: null,
  nominal: false,
  isLoading: false,
  error: null,
  hasTenant: false,
};

/** Most the actions endpoint returns in one request. */
const MAX_HELD_ACTIONS = 200;

const STATUS_TO_RESULT: Record<string, AutopilotDecisionRow['result']> = {
  applied: 'executed',
  executed: 'executed',
  pending: 'pending',
  pending_approval: 'held',
  approved: 'pending',
  queued: 'pending',
  blocked: 'blocked',
  rejected: 'blocked',
  failed: 'blocked',
  held: 'held',
  dismissed: 'held',
};

function formatTime(iso: string | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString(dateLocale('en-US'), {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '—';
  }
}

/** Mean of the measured values, or null when none were measured. */
function mean(values: Array<number | null | undefined>): number | null {
  const measured = values.filter((v): v is number => typeof v === 'number');
  return measured.length > 0 ? measured.reduce((sum, v) => sum + v, 0) / measured.length : null;
}

function entityName(a: AutopilotAction): string {
  return a.entity_name ?? `${a.entity_type} ${a.entity_id}`;
}

function toDecision(a: AutopilotAction): AutopilotDecisionRow {
  const { trust_score: trust } = a as { trust_score?: unknown };
  return {
    id: a.id,
    time: formatTime(a.created_at),
    campaign: entityName(a),
    action: toUiAction(a.action_type),
    result: STATUS_TO_RESULT[a.status] ?? 'pending',
    trust: typeof trust === 'number' ? trust : null,
    acceptedBy: a.approved_by
      ? { name: a.approved_by.name, department: a.approved_by.department }
      : null,
  };
}

function toTrustHold(a: AutopilotAction): TrustHoldRow {
  return {
    id: a.id,
    campaign: entityName(a),
    platform: a.platform,
    reason: a.error,
    heldAt: a.created_at ?? null,
    action: toUiAction(a.action_type),
    canConfirm: a.requires_confirmation,
  };
}

const SUMMARY_STATUS: Record<SignalHealthSummary['status'], SignalDetail['status']> = {
  healthy: 'ok',
  degraded: 'degraded',
  critical: 'critical',
  unknown: 'no_data',
};

function toSignalDetail(
  measured: SignalHealthData | null | undefined,
  summary: SignalHealthSummary | undefined
): SignalDetail | null {
  if (!measured && !summary) return null;
  const rows = measured?.platform_rows ?? [];
  // Only the trust layer measures EMQ and event loss per platform. The
  // dashboard summary adds its own issues, which the alert chip counts.
  return {
    status: rows.length > 0 && measured ? measured.status : SUMMARY_STATUS[summary?.status ?? 'unknown'],
    emqScore: mean(rows.map((r) => r.emq_score)),
    eventLossPct: mean(rows.map((r) => r.event_loss_pct)),
    affectedPlatforms: [
      ...new Set(rows.filter((r) => r.status !== 'ok').map((r) => r.platform)),
    ],
    issues: [...new Set([...(summary?.issues ?? []), ...(measured?.issues ?? [])])],
  };
}

const LOAD_FAILED = "Couldn't load";

/** Text for a failed request, without the noisy axios prefix. */
function errorText(err: unknown): string | null {
  if (!err) return null;
  const msg = (err as { message?: string }).message;
  return msg?.replace(/^Request failed with status code \d+$/i, LOAD_FAILED) || LOAD_FAILED;
}

/** As errorText, but a 404 (endpoint not deployed) raises no page-wide banner. */
function bannerError(err: unknown): string | null {
  const status =
    (err as { response?: { status?: number } } | null)?.response?.status ??
    (err as { status?: number } | null)?.status;
  return status === 404 ? null : errorText(err);
}

export function useOverviewData(): OverviewData {
  const { user } = useAuth();
  const tenantId = user?.tenant_id ?? 0;
  const enabled = tenantId > 0;

  const overviewQuery = useDashboardOverview('today', enabled);
  const signalHealthQuery = useDashboardSignalHealth(enabled);
  const trustQuery = useTrustStatus(tenantId);
  const pacingQuery = usePacingSummary();
  const pacingDetailQuery = useAllPacingStatus();
  const autopilotQuery = useAutopilotActions(tenantId, { limit: 12 });
  const heldQuery = useAutopilotActions(tenantId, {
    status: 'pending_approval',
    limit: MAX_HELD_ACTIONS,
  });

  const queries = [
    overviewQuery,
    signalHealthQuery,
    trustQuery,
    pacingQuery,
    autopilotQuery,
    heldQuery,
  ];
  const isLoading = queries.some((q) => q.isPending);
  const error = queries.map((q) => bannerError(q.error)).find(Boolean) ?? null;

  const overview = overviewQuery.data;
  const signalHealth = signalHealthQuery.data;
  const trust = trustQuery.data;
  const pacing = pacingQuery.data;
  const pacingDetail = pacingDetailQuery.data;
  const recent = autopilotQuery.data;
  const held = heldQuery.data;
  const trustHoldsError = held ? null : errorText(heldQuery.error);
  const pacingError = pacingDetail ? null : errorText(pacingDetailQuery.error);

  return useMemo<OverviewData>(() => {
    if (!enabled) return NO_TENANT;

    const trustHolds = (held?.actions ?? []).map(toTrustHold);
    const autopilotDecisions = (recent?.actions ?? []).map(toDecision);
    const pacingBreaches = (pacingDetail ?? [])
      .filter((p) => p.status !== 'on_track')
      .map((p) => ({
        id: p.targetId,
        target: p.targetName,
        metric: p.metricType,
        actual: p.currentValue,
        targetValue: p.targetValue,
        pacingPct: p.pacingPct,
        daysRemaining: p.daysRemaining,
      }));

    const roas = overview?.metrics?.roas;
    const kpis: OverviewKpis = {
      trustGate: trust ? { status: trustGateStatus(trust), holds: trustHolds.length } : null,
      // "unknown" comes with a score of 0, which is a missing value, not a 0.
      signalHealth:
        signalHealth && signalHealth.status !== 'unknown'
          ? { score: signalHealth.overall_score, status: signalHealth.status }
          : null,
      // ROAS is undefined without spend; the API sends 0 for it.
      roas:
        roas && overview.metrics.spend?.value > 0
          ? { value: roas.value, changePercent: changePercent(roas) }
          : null,
      // "Breaches" is at risk + will miss.
      pacing: pacing
        ? { onTrack: pacing.onTrack, breaches: pacing.atRisk + pacing.willMiss }
        : null,
    };

    const alertSummaries: AlertSummary[] = [];
    // A failed request must not read as "0 holds".
    if (held) {
      alertSummaries.push({
        count: trustHolds.length,
        severity: 'critical',
        focus: 'trust-holds',
        label: 'Trust holds',
      });
    }
    if (signalHealth) {
      alertSummaries.push({
        count: signalHealth.issues?.length ?? (signalHealth.status === 'healthy' ? 0 : 1),
        severity: 'warning',
        focus: 'signal-drops',
        label: 'Signal drops',
      });
    }
    if (recent) {
      alertSummaries.push({
        count: autopilotDecisions.filter((r) => r.result === 'pending').length,
        severity: 'info',
        focus: 'autopilot-pending',
        label: 'Autopilot pending',
      });
    }

    return {
      kpis,
      alertSummaries,
      autopilotDecisions,
      trustHolds,
      trustHoldsError,
      pacingBreaches,
      pacingError,
      signal: toSignalDetail(trust?.signal_health, signalHealth),
      nominal:
        kpis.trustGate?.status === 'pass' &&
        kpis.signalHealth?.status === 'healthy' &&
        kpis.pacing?.breaches === 0 &&
        held !== undefined &&
        trustHolds.length === 0,
      isLoading,
      error,
      hasTenant: true,
    };
  }, [
    enabled,
    overview,
    signalHealth,
    trust,
    pacing,
    pacingDetail,
    recent,
    held,
    trustHoldsError,
    pacingError,
    isLoading,
    error,
  ]);
}
