/**
 * KpiStrip — 4 compact KPI cards across the top of the Overview.
 *
 * Real Stratum metrics, not LLM-playground placeholders:
 *   1. Trust Gate (gate decision + holds count)
 *   2. Signal Health (composite 0-100)
 *   3. ROAS (today)
 *   4. Pacing (today)
 *
 * The most-attention-needing card uses Card variant=glow for emphasis.
 */

import { Activity, TrendingUp, Target } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { KPI } from '@/components/primitives/KPI';
import type { OverviewKpis } from './types';
import { tx } from '@/i18n/tx';

interface KpiStripProps {
  /** A null block has no data: its card shows a dash and no change figure. */
  kpis: OverviewKpis;
  loading?: boolean;
  error?: string;
}

const GATE_LABEL = { pass: 'Pass', hold: 'Hold', block: 'Block' } as const;

export function KpiStrip({ kpis, loading, error }: KpiStripProps) {
  const { t } = useTranslation();
  const { trustGate, signalHealth, roas, pacing } = kpis;
  const noData = t('overviewPage.noData');

  // Decide which card gets the "glow" emphasis treatment — typically the
  // most-attention-needing surface. If trust gate is degraded or has holds,
  // it leads. Else signal health if degraded.
  const trustNeedsAttention =
    trustGate !== null && (trustGate.status !== 'pass' || trustGate.holds > 0);
  const signalNeedsAttention = signalHealth !== null && signalHealth.score < 70;
  const trustBlocked = trustGate?.status === 'block';
  const holds = trustGate?.holds ?? 0;
  const targets = pacing ? pacing.onTrack + pacing.breaches : 0;

  const trustFootnote = () => {
    if (!trustGate) return t('overviewPage.kpi.trustUnavailable');
    if (trustBlocked) return tx('Automation blocked');
    if (holds > 0) return tx('{{holds}} hold{{s}} active', { holds, s: holds === 1 ? '' : 's' });
    return trustGate.status === 'hold'
      ? t('overviewPage.kpi.automationOnHold')
      : tx('All automations clear');
  };

  const pacingFootnote = () => {
    if (!pacing) return noData;
    if (targets === 0) return t('overviewPage.kpi.noTargets');
    return pacing.breaches > 0
      ? tx('{{breaches}} breach{{s}} active', { breaches: pacing.breaches, s: pacing.breaches === 1 ? '' : 'es' })
      : tx('On track across all targets');
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <KPI
        label={tx('Trust Gate')}
        value={trustGate ? tx(GATE_LABEL[trustGate.status]) : undefined}
        delta={holds > 0 ? { value: holds, format: 'absolute', invert: true } : undefined}
        footnote={trustFootnote()}
        status={
          trustGate
            ? {
                label: trustNeedsAttention ? tx('Action needed') : tx('Operational'),
                variant: trustBlocked ? 'unhealthy' : trustNeedsAttention ? 'degraded' : 'healthy',
                pulse: !trustNeedsAttention,
              }
            : undefined
        }
        emphasis={trustNeedsAttention ? 'glow' : 'default'}
        loading={loading}
        error={tx(error)}
      />

      <KPI
        label={tx('Signal Health')}
        value={signalHealth?.score.toString()}
        footnote={signalHealth ? tx('Composite EMQ + API + event-loss') : noData}
        icon={<Activity className="w-4 h-4" />}
        emphasis={!trustNeedsAttention && signalNeedsAttention ? 'glow' : 'default'}
        loading={loading}
        error={tx(error)}
      />

      <KPI
        label={tx('ROAS · today')}
        value={roas ? `${roas.value.toFixed(1)}×` : undefined}
        delta={
          roas && roas.changePercent !== null
            ? { value: roas.changePercent, format: 'percent' }
            : undefined
        }
        footnote={
          roas ? tx('Spend-weighted across active accounts') : t('overviewPage.kpi.noSpendToday')
        }
        icon={<TrendingUp className="w-4 h-4" />}
        loading={loading}
        error={tx(error)}
      />

      <KPI
        label={tx('Pacing · today')}
        value={pacing && targets > 0 ? `${pacing.onTrack}/${targets}` : undefined}
        footnote={pacingFootnote()}
        icon={<Target className="w-4 h-4" />}
        loading={loading}
        error={tx(error)}
      />
    </div>
  );
}

export default KpiStrip;
