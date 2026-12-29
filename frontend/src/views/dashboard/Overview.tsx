/**
 * Overview — Stratum dashboard home.
 *
 * Composition (top → bottom):
 *   1. KpiStrip       — 4 compact cards (Trust / Signal / ROAS / Pacing)
 *   2. SignalStrip    — alert chips + bulk-acknowledge
 *   3. FocusPane      — URL-driven adaptive surface (?focus=…)
 *   4. RecentAutopilot — last 24h decisions, always present
 *
 * Selected focus is URL-driven so the page is shareable, refreshable,
 * and honors the browser back button. Default focus = highest-severity
 * alert if any, otherwise 'all-clear'.
 */

import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useTranslation } from 'react-i18next';

import { KpiStrip } from './overview/KpiStrip';
import { SignalStrip } from './overview/SignalStrip';
import { FocusPane } from './overview/FocusPane';
import { RecentAutopilot } from './overview/RecentAutopilot';
import { useOverviewData } from './overview/useOverviewData';
import { OutcomeNudge } from '@/components/billing/OutcomeNudge';
import { CommandCenterPanel } from './overview/CommandCenterPanel';
import { useAuth } from '@/contexts/AuthContext';
import type { AlertSummary, FocusKey } from './overview/types';
import { tx } from '@/i18n/tx';

const SEVERITY_RANK: Record<AlertSummary['severity'], number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

const VALID_FOCUS: FocusKey[] = [
  'trust-holds',
  'signal-drops',
  'pacing-breaches',
  'autopilot-pending',
  'all-clear',
];

function isValidFocus(value: string | null): value is FocusKey {
  return value !== null && (VALID_FOCUS as string[]).includes(value);
}

function pickDefaultFocus(summaries: AlertSummary[]): FocusKey {
  const withCount = summaries.filter((s) => s.count > 0);
  if (withCount.length === 0) return 'all-clear';
  const sorted = [...withCount].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
  );
  return sorted[0].focus;
}

export default function Overview() {
  const [searchParams, setSearchParams] = useSearchParams();

  const { t } = useTranslation();

  const {
    kpis,
    alertSummaries,
    autopilotDecisions,
    trustHolds,
    trustHoldsError,
    pacingBreaches,
    pacingError,
    signal,
    nominal,
    isLoading,
    error,
    hasTenant,
  } = useOverviewData();
  const { user } = useAuth();
  const tenantId = user?.tenant_id ?? 0;
  const summaries = alertSummaries;
  const autopilotPending = useMemo(
    () => autopilotDecisions.filter((r) => r.result === 'pending'),
    [autopilotDecisions]
  );

  const requestedFocus = searchParams.get('focus');
  const selectedFocus: FocusKey = isValidFocus(requestedFocus)
    ? requestedFocus
    : pickDefaultFocus(summaries);

  const setFocus = useCallback(
    (focus: FocusKey) => {
      const next = new URLSearchParams(searchParams);
      next.set('focus', focus);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const handleAcknowledgeAll = useCallback(() => {
    // TODO: wire to bulk-acknowledge mutation with confirmation drawer.
    // ConfirmDrawer primitive exists; the mutation endpoint is the
    // gating piece. Intentional no-op until backend ships.
  }, []);

  const handleAutopilotRowClick = useCallback((_row: (typeof autopilotDecisions)[number]) => {
    // TODO: navigate to /dashboard/autopilot/:id detail. Deferred to
    // route-wiring follow-up.
  }, []);

  return (
    <>
      <Helmet>
        <title>{tx('Overview · Stratum AI')}</title>
      </Helmet>

      <div className="space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-h1 font-medium tracking-tight text-foreground">{tx('Overview')}</h1>
            <p className="text-body text-muted-foreground mt-1">
              {tx('What needs your attention right now.')}
            </p>
          </div>
        </header>

        {!hasTenant && (
          <p role="status" className="text-body text-muted-foreground">
            {t('overviewPage.noWorkspace')}
          </p>
        )}

        <KpiStrip kpis={kpis} loading={isLoading} error={tx(error) ?? undefined} />

        <SignalStrip
          summaries={summaries}
          selectedFocus={selectedFocus}
          onSelectFocus={setFocus}
          onAcknowledgeAll={handleAcknowledgeAll}
          loading={isLoading}
          nominal={nominal}
        />

        {/* Outcome-triggered upgrade nudge — renders only when the
            tenant is on Starter/trial AND autopilot has delivered
            ≥ MIN_VALUE_CENTS over the last 7 days AND frequency cap
            allows it. Phase A: stub estimator returns 0 so this is
            invisible in production until Phase B lands. */}
        <OutcomeNudge />

        <FocusPane
          focus={selectedFocus}
          autopilotPending={autopilotPending}
          trustHolds={trustHolds}
          trustHoldsError={trustHoldsError}
          pacingBreaches={pacingBreaches}
          pacingError={pacingError}
          signal={signal}
          nominal={nominal}
          loading={isLoading}
        />

        {/* Campaign actions from the nightly stored scaling scores. Needs a
            real tenant. */}
        {hasTenant && tenantId > 0 && <CommandCenterPanel tenantId={tenantId} />}

        <RecentAutopilot
          rows={autopilotDecisions}
          loading={isLoading}
          error={tx(error) ?? undefined}
          onRowClick={handleAutopilotRowClick}
        />
      </div>
    </>
  );
}
