/**
 * FocusPane — URL-driven adaptive surface.
 *
 * The selected focus key (?focus= query param) drives which sub-view is
 * rendered. Each sub-view is a different *kind* of detail — Trust holds
 * need a table; Signal drops need an EMQ pipeline view; Pacing breaches
 * need a budget chart. Forcing them into the same widget would muddy
 * each.
 *
 * Sub-views are intentionally simple compositions of primitives (Card,
 * DataTable, Chart) — no bespoke layout logic, so each is reviewable
 * and replaceable in isolation.
 */

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  PlayCircle,
  X,
} from 'lucide-react';
import { Card } from '@/components/primitives/Card';
import { DataTable, type DataTableColumn } from '@/components/primitives/DataTable';
import { LineChart } from '@/components/primitives/Chart';
import { StatusPill } from '@/components/primitives/StatusPill';
import { ConfirmDrawer } from '@/components/primitives/ConfirmDrawer';
import { useConfirmAction, useDismissAction } from '@/api/autopilot';
import { useDailyKPIs } from '@/api/pacing';
import { meetsRoleRequirement } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/contexts/AuthContext';
import { cn, formatCompactNumber } from '@/lib/utils';
import { ACTION_LABEL } from './actionLabels';
import { TrustScore } from './TrustScore';
import type {
  AutopilotDecisionRow,
  FocusKey,
  PacingBreachRow,
  SignalDetail,
  TrustHoldRow,
} from './types';
import { tx } from '@/i18n/tx';

interface FocusPaneProps {
  focus: FocusKey;
  /** Optional autopilot pending list (for the autopilot-pending sub-view). */
  autopilotPending?: AutopilotDecisionRow[];
  trustHolds?: TrustHoldRow[];
  /** Set when holds could not be loaded, so the table does not read as empty. */
  trustHoldsError?: string | null;
  pacingBreaches?: PacingBreachRow[];
  pacingError?: string | null;
  signal?: SignalDetail | null;
  /** Trust gate, signals and pacing are all confirmed good. */
  nominal?: boolean;
  loading?: boolean;
}

function FocusHeader({
  icon: Icon,
  title,
  description,
  tone = 'neutral',
}: {
  icon: typeof AlertCircle;
  title: string;
  description?: string;
  tone?: 'critical' | 'warning' | 'info' | 'success' | 'neutral';
}) {
  const toneClass = {
    critical: 'text-danger',
    warning: 'text-warning',
    info: 'text-info',
    success: 'text-success',
    neutral: 'text-muted-foreground',
  }[tone];
  return (
    <div className="flex items-start gap-3 mb-5">
      <Icon className={cn('w-5 h-5 mt-0.5 flex-shrink-0', toneClass)} aria-hidden="true" />
      <div>
        <h2 className="text-h2 font-medium tracking-tight text-foreground">{tx(title)}</h2>
        {description && <p className="text-body text-muted-foreground mt-1">{tx(description)}</p>}
      </div>
    </div>
  );
}

// ───────────────────────── Trust holds ─────────────────────────

function formatHeldAt(iso: string | null, locale: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function TrustHoldsView({
  rows,
  loading,
  error,
}: {
  rows: TrustHoldRow[];
  loading?: boolean;
  error?: string;
}) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const tenantId = user?.tenant_id ?? 0;
  const confirm = useConfirmAction(tenantId);
  const dismiss = useDismissAction(tenantId);

  // Hide what the backend would refuse, as AutopilotPanel does: managers may
  // dismiss, only admins may override a hold. The backend enforces both.
  const role = user?.role;
  const canDismiss = role === undefined || meetsRoleRequirement(role, 'manager');
  const canOverride = role === undefined || meetsRoleRequirement(role, 'admin');

  // Confirm-drawer state. Set when the user reviews a row; null when the
  // drawer is closed. The drawer previews the action because running it
  // affects live ad spend.
  const [pending, setPending] = useState<TrustHoldRow | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Inline dismiss has no preview drawer — it's the safe default
  // ("don't fire this autopilot decision") and the row goes from the
  // table on success via React Query invalidation. We track loading
  // per-row so the dismiss button shows a spinner without blocking
  // other rows.
  const [dismissingId, setDismissingId] = useState<string | null>(null);

  const handleDismiss = async (row: TrustHoldRow) => {
    setDismissingId(row.id);
    setErrorMsg(null);
    try {
      await dismiss.mutateAsync(row.id);
    } catch (err) {
      setErrorMsg(extractError(err));
    } finally {
      setDismissingId(null);
    }
  };

  const handleOverride = async () => {
    if (!pending) return;
    setErrorMsg(null);
    try {
      // Held actions run only through /confirm, which logs the override and
      // keeps hard blocks and the emergency stop in force.
      await confirm.mutateAsync({ actionId: pending.id });
      setPending(null);
    } catch (err) {
      setErrorMsg(extractError(err));
    }
  };

  const columns: DataTableColumn<TrustHoldRow>[] = [
    {
      id: 'campaign',
      header: t('overviewPage.holds.campaign'),
      cell: (r) => (
        <div className="min-w-0">
          <p className="text-foreground font-medium truncate">{r.campaign}</p>
          <p className="text-meta text-muted-foreground mt-0.5 capitalize">{r.platform}</p>
        </div>
      ),
      className: 'w-1/3',
    },
    {
      id: 'reason',
      header: t('overviewPage.holds.reason'),
      cell: (r) => (
        <span className="text-body text-foreground">
          {tx(r.reason) ?? t('overviewPage.holds.noReason')}
        </span>
      ),
    },
    {
      id: 'action',
      header: t('overviewPage.holds.action'),
      cell: (r) => (
        <span className="text-meta text-muted-foreground font-mono uppercase tracking-[0.06em]">
          {tx(ACTION_LABEL[r.action])}
        </span>
      ),
      hideOnMobile: true,
      className: 'w-28',
    },
    {
      id: 'held',
      header: t('overviewPage.holds.created'),
      cell: (r) => (
        <span className="text-meta text-muted-foreground font-mono tabular-nums">
          {formatHeldAt(r.heldAt, i18n.language)}
        </span>
      ),
      hideOnMobile: true,
      className: 'w-36',
    },
    {
      id: 'actions',
      header: '',
      cell: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          {/* Dismiss — safe path, no drawer. */}
          {canDismiss && (
            <button
              type="button"
              onClick={() => handleDismiss(r)}
              disabled={dismissingId === r.id || dismiss.isPending}
              aria-label={t('overviewPage.holds.dismissLabel', { name: r.campaign })}
              className={cn(
                'inline-flex items-center justify-center w-6 h-6 rounded-full',
                'text-muted-foreground hover:text-foreground hover:bg-muted transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                'disabled:opacity-50 disabled:cursor-not-allowed'
              )}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          {/* Override — affects live spend, so it opens the drawer. */}
          {canOverride && r.canConfirm && (
            <button
              type="button"
              onClick={() => setPending(r)}
              aria-label={t('overviewPage.holds.reviewLabel', { name: r.campaign })}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full',
                'text-meta font-medium',
                'bg-card border border-border text-foreground',
                'hover:border-primary/50 hover:bg-muted transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              )}
            >
              {t('overviewPage.holds.review')}
            </button>
          )}
        </div>
      ),
      className: 'w-40 text-end',
    },
  ];

  return (
    <>
      <FocusHeader
        icon={AlertCircle}
        title={tx('Trust holds')}
        description={tx('Automations the trust gate is holding for manual review.')}
        tone={rows.length > 0 ? 'critical' : 'neutral'}
      />

      {errorMsg && (
        <div
          role="alert"
          className="mb-4 px-4 py-2 rounded-xl border border-danger/30 bg-danger/8 text-meta text-foreground"
        >
          <span className="font-medium text-danger">{tx('Action failed.')}</span> {errorMsg}
        </div>
      )}

      <DataTable
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        loading={loading}
        error={tx(error)}
        emptyMessage={t('overviewPage.holds.empty')}
        ariaLabel={tx('Trust holds')}
      />

      <ConfirmDrawer
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPending(null);
            setErrorMsg(null);
          }
        }}
        title={t('overviewPage.holds.drawerTitle', { name: pending?.campaign ?? '' })}
        description={t('overviewPage.holds.drawerDescription')}
        variant="destructive"
        confirmLabel={t('overviewPage.holds.override')}
        cancelLabel={t('overviewPage.holds.keep')}
        onConfirm={handleOverride}
        loading={confirm.isPending}
      >
        {pending && (
          <Card className="p-4 space-y-2">
            {[
              [t('overviewPage.holds.campaign'), pending.campaign],
              [t('overviewPage.holds.platform'), pending.platform],
              [
                t('overviewPage.holds.reason'),
                pending.reason ?? t('overviewPage.holds.noReason'),
              ],
              [t('overviewPage.holds.action'), ACTION_LABEL[pending.action]],
            ].map(([label, value]) => (
              <div key={label} className="flex items-start justify-between gap-3">
                <span className="text-meta uppercase tracking-[0.06em] text-muted-foreground font-mono pt-0.5">
                  {tx(label)}
                </span>
                <span className="text-body text-foreground text-end">{tx(value)}</span>
              </div>
            ))}
          </Card>
        )}
      </ConfirmDrawer>
    </>
  );
}

function extractError(err: unknown): string {
  const e = err as { response?: { data?: { detail?: string } }; message?: string };
  return e?.response?.data?.detail ?? e?.message ?? 'Unknown error';
}

// ───────────────────────── Signal drops ─────────────────────────

const SIGNAL_VARIANT = {
  ok: 'healthy',
  risk: 'degraded',
  degraded: 'degraded',
  critical: 'unhealthy',
  no_data: 'neutral',
} as const;

function SignalDropsView({
  signal,
  loading,
}: {
  signal: SignalDetail | null;
  loading?: boolean;
}) {
  const { t } = useTranslation();
  if (loading) {
    return (
      <>
        <FocusHeader icon={AlertTriangle} title={tx('Signal drops')} tone="warning" />
        <div className="grid grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-muted/40 animate-pulse" />
          ))}
        </div>
      </>
    );
  }

  const hasDrop = signal?.status === 'degraded' || signal?.status === 'critical';
  const measured = signal !== null && signal.status !== 'no_data';

  return (
    <>
      <FocusHeader
        icon={AlertTriangle}
        title={tx('Signal drops')}
        description={
          hasDrop
            ? tx('Event-quality fell below the trust gate threshold. Investigate before resuming.')
            : measured
              ? t('overviewPage.signal.noDrop')
              : t('overviewPage.signal.noData')
        }
        tone={hasDrop ? 'warning' : 'neutral'}
      />
      {signal && signal.issues.length > 0 && (
        <ul className="mb-5 list-disc ps-5 space-y-1 text-body text-foreground">
          {signal.issues.map((issue) => (
            <li key={issue}>{tx(issue)}</li>
          ))}
        </ul>
      )}
      {measured && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-5">
          <Card className="p-5">
            <p className="text-meta uppercase tracking-[0.06em] text-muted-foreground font-mono mb-2">
              {tx('EMQ score')}
            </p>
            <p className="text-display-xs font-medium tabular-nums text-foreground">
              {signal.emqScore === null ? '—' : Math.round(signal.emqScore)}
            </p>
          </Card>
          <Card className="p-5">
            <p className="text-meta uppercase tracking-[0.06em] text-muted-foreground font-mono mb-2">
              {tx('Event loss')}
            </p>
            <p className="text-display-xs font-medium tabular-nums text-foreground">
              {signal.eventLossPct === null ? '—' : `${signal.eventLossPct.toFixed(1)}%`}
            </p>
          </Card>
          <Card className="p-5">
            <p className="text-meta uppercase tracking-[0.06em] text-muted-foreground font-mono mb-2">
              {tx('Pipeline')}
            </p>
            <StatusPill
              variant={SIGNAL_VARIANT[signal.status]}
              size="md"
              pulse={signal.status !== 'ok'}
            >
              {t(`overviewPage.signal.status.${signal.status}`)}
            </StatusPill>
            {signal.affectedPlatforms.length > 0 && (
              <p className="text-meta text-muted-foreground mt-3 capitalize">
                {signal.affectedPlatforms.join(' · ')}
              </p>
            )}
          </Card>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary text-primary-foreground text-meta font-medium hover:brightness-110 transition-all"
        >
          {tx('View pipeline')}
          <ArrowRight className="rtl-flip w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-card text-foreground text-meta font-medium hover:bg-muted transition-colors"
        >
          {tx('Rerun diagnostics')}
        </button>
      </div>
    </>
  );
}

// ───────────────────────── Pacing breaches ─────────────────────

function PacingBreachesView({
  rows,
  loading,
  error,
}: {
  rows: PacingBreachRow[];
  loading?: boolean;
  error?: string;
}) {
  const { t, i18n } = useTranslation();
  // Targets can be money, counts or ratios, so values show without a unit,
  // as on the Pacing page.
  const fmt = (value: number) =>
    value.toLocaleString(i18n.language, { maximumFractionDigits: 2 });

  const columns: DataTableColumn<PacingBreachRow>[] = [
    {
      id: 'target',
      header: 'Target',
      cell: (r) => (
        <div className="min-w-0">
          <p className="text-foreground font-medium truncate">{r.target}</p>
          <p className="text-meta text-muted-foreground mt-0.5">
            {t(`pacing.newTarget.metrics.${r.metric}`)}
          </p>
        </div>
      ),
    },
    {
      id: 'actual',
      header: t('overviewPage.pacing.actualVsTarget'),
      cell: (r) => (
        <span className="text-foreground tabular-nums font-mono">
          {fmt(r.actual)}
          <span className="text-muted-foreground ms-1.5">/ {fmt(r.targetValue)}</span>
        </span>
      ),
    },
    {
      id: 'pct',
      header: t('overviewPage.pacing.pctOfPlan'),
      cell: (r) => (
        <span className="tabular-nums font-mono text-warning">{Math.round(r.pacingPct)}%</span>
      ),
      sortable: true,
      sortAccessor: (r) => r.pacingPct,
      className: 'w-36',
    },
    {
      id: 'days',
      header: 'Days left',
      cell: (r) => (
        <span className="text-muted-foreground tabular-nums font-mono">{r.daysRemaining}d</span>
      ),
      hideOnMobile: true,
      className: 'w-24',
    },
  ];

  return (
    <>
      <FocusHeader
        icon={AlertTriangle}
        title={tx('Pacing breaches')}
        description={tx('Targets either over- or under-pacing relative to the period plan.')}
        tone={rows.length > 0 ? 'warning' : 'neutral'}
      />
      <DataTable
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        loading={loading}
        error={tx(error)}
        emptyMessage={t('overviewPage.pacing.empty')}
        ariaLabel={tx('Pacing breaches')}
      />
    </>
  );
}

// ───────────────────────── Autopilot pending ───────────────────

function AutopilotPendingView({
  rows,
  loading,
}: {
  rows: AutopilotDecisionRow[];
  loading?: boolean;
}) {
  const columns: DataTableColumn<AutopilotDecisionRow>[] = useMemo(
    () => [
      {
        id: 'time',
        header: 'Time',
        cell: (r) => (
          <span className="text-meta text-muted-foreground font-mono tabular-nums">{r.time}</span>
        ),
        className: 'w-20',
      },
      {
        id: 'campaign',
        header: 'Campaign',
        cell: (r) => <span className="text-foreground">{r.campaign}</span>,
      },
      {
        id: 'action',
        header: 'Action',
        cell: (r) => (
          <span className="text-meta text-muted-foreground font-mono uppercase tracking-[0.06em]">
            {tx(ACTION_LABEL[r.action])}
          </span>
        ),
        hideOnMobile: true,
      },
      {
        id: 'trust',
        header: 'Trust',
        cell: (r) => <TrustScore value={r.trust} />,
        className: 'w-20',
      },
    ],
    []
  );

  return (
    <>
      <FocusHeader
        icon={PlayCircle}
        title={tx('Autopilot pending')}
        description={tx('Decisions queued for soft-block approval.')}
        tone="info"
      />
      <DataTable
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        loading={loading}
        emptyMessage={tx('No pending decisions.')}
        ariaLabel={tx('Autopilot pending')}
      />
    </>
  );
}

// ───────────────────────── All clear ───────────────────────────

/** Daily rollups are keyed by UTC calendar day. */
function lastThirtyDays() {
  const day = (offset: number) =>
    new Date(Date.now() - offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return { startDate: day(29), endDate: day(0) };
}

function AllClearView({ nominal, loading }: { nominal: boolean; loading?: boolean }) {
  const { t, i18n } = useTranslation();
  const { startDate, endDate } = lastThirtyDays();
  const daily = useDailyKPIs({ startDate, endDate });

  return (
    <>
      {nominal ? (
        <FocusHeader
          icon={CheckCircle2}
          title={tx('System nominal')}
          description={tx('All signals operational. Recent revenue vs. spend.')}
          tone="success"
        />
      ) : (
        <FocusHeader
          icon={AlertCircle}
          title={t('overviewPage.noAlerts.title')}
          description={t('overviewPage.noAlerts.description')}
        />
      )}
      <LineChart
        data={daily.data ?? []}
        series={[
          { dataKey: 'revenue', name: 'Revenue' },
          { dataKey: 'spend', name: 'Spend' },
        ]}
        xKey="date"
        loading={loading || daily.isLoading}
        error={daily.isError ? t('overviewPage.daily.error') : undefined}
        emptyMessage={t('overviewPage.daily.empty')}
        height={260}
        xFormat={(v) => {
          if (typeof v !== 'string') return String(v);
          return new Date(v).toLocaleDateString(i18n.language, {
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC',
          });
        }}
        yFormat={(v) => `$${formatCompactNumber(v)}`}
        tooltipFormat={(v) => `$${v.toLocaleString()}`}
      />
    </>
  );
}

// ───────────────────────── Router ──────────────────────────────

export function FocusPane({
  focus,
  autopilotPending = [],
  trustHolds = [],
  trustHoldsError,
  pacingBreaches = [],
  pacingError,
  signal = null,
  nominal = false,
  loading,
}: FocusPaneProps) {
  return (
    <Card className="p-6">
      {focus === 'trust-holds' && (
        <TrustHoldsView rows={trustHolds} loading={loading} error={tx(trustHoldsError) ?? undefined} />
      )}
      {focus === 'signal-drops' && <SignalDropsView signal={signal} loading={loading} />}
      {focus === 'pacing-breaches' && (
        <PacingBreachesView
          rows={pacingBreaches}
          loading={loading}
          error={tx(pacingError) ?? undefined}
        />
      )}
      {focus === 'autopilot-pending' && (
        <AutopilotPendingView rows={autopilotPending} loading={loading} />
      )}
      {focus === 'all-clear' && <AllClearView nominal={nominal} loading={loading} />}
    </Card>
  );
}

export default FocusPane;
