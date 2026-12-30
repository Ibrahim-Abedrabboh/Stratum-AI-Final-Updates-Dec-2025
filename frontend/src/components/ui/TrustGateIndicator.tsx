/**
 * Trust Gate Indicator
 *
 * Floating status chip on every dashboard page. Shows the tenant's real trust
 * gate from GET /trust/tenant/{id}/trust-gate. With no signal data it reads
 * BLOCK with no score, and while the status is unknown it shows nothing: it
 * must never suggest automation is safe without a measurement.
 */

import { memo, useState } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useTrustGateStatus, type TrustGateStatusData } from '@/api/trustLayer';
import { cn } from '@/lib/utils';
import { tx } from '@/i18n/tx';

interface TrustGateIndicatorProps {
  tenantId: number;
  className?: string;
}

type GateStatus = 'PASS' | 'HOLD' | 'BLOCK';

const TONE: Record<GateStatus, { border: string; text: string; dot: string }> = {
  PASS: { border: 'border-success', text: 'text-success', dot: 'bg-success' },
  HOLD: { border: 'border-warning', text: 'text-warning', dot: 'bg-warning' },
  BLOCK: { border: 'border-danger', text: 'text-danger', dot: 'bg-danger' },
};

function gateStatus({ data_available, signal_health, thresholds }: TrustGateStatusData): GateStatus {
  if (!data_available) return 'BLOCK';
  if (signal_health.score >= thresholds.pass_threshold) return 'PASS';
  return signal_health.score >= thresholds.hold_threshold ? 'HOLD' : 'BLOCK';
}

const DISMISS_STORAGE_KEY = 'stratum-trust-gate-dismissed';

export const TrustGateIndicator = memo(function TrustGateIndicator({
  tenantId,
  className,
}: TrustGateIndicatorProps) {
  const { t } = useTranslation();
  const { data } = useTrustGateStatus(tenantId);
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
  };

  if (dismissed || !data) return null;

  const status = gateStatus(data);
  const tone = TONE[status];
  // Round down, so a score just under a threshold never reads as reaching it.
  const score = data.data_available ? String(Math.floor(data.signal_health.score)) : '—';
  // The API sends null for a component it did not measure.
  const components = data.data_available
    ? Object.entries(data.signal_health.components).filter(
        (entry): entry is [string, number] => typeof entry[1] === 'number'
      )
    : [];

  return (
    <div
      className={cn(
        // Bottom-right corner, top of the floating-widget stack:
        //   bottom-4   OnboardingChatButton  (56×56)
        //   bottom-20  CopilotChat button    (56×56)
        //   bottom-36  FeedbackWidget button (48×48)
        //   bottom-52  TrustGateIndicator    ← here
        // Each row leaves a ~16-24px gap above the row below.
        'fixed bottom-52 end-6 z-50',
        'flex flex-col rounded-2xl border-2 bg-card shadow-lg',
        tone.border,
        className
      )}
    >
      {/* Close button — dismisses for the rest of the session */}
      <button
        type="button"
        onClick={handleDismiss}
        aria-label={t('trustGateIndicator.dismiss')}
        className={cn(
          'absolute -top-2 -end-2 z-10',
          'w-6 h-6 rounded-full bg-card border-2 flex items-center justify-center',
          'text-muted-foreground hover:text-foreground transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          tone.border
        )}
      >
        <X className="w-3 h-3" aria-hidden="true" />
      </button>

      {expanded && (
        <div className="px-4 pt-3 pb-2 space-y-2 min-w-56 text-xs">
          {components.map(([name, value]) => (
            <div key={name} className="flex items-center justify-between gap-3">
              <span className="capitalize text-muted-foreground">{name}</span>
              <span className="font-mono font-medium text-foreground">{Math.floor(value)}</span>
            </div>
          ))}
          <p className="text-muted-foreground">
            {t('trustGateIndicator.autopilot', {
              mode: t(`trustGateIndicator.mode.${data.autopilot_mode}`),
            })}
          </p>
        </div>
      )}

      <button
        type="button"
        className={cn(
          'flex items-center gap-3 px-4 py-3 rounded-2xl',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        )}
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        aria-label={t('trustGateIndicator.label', { status, score })}
      >
        <span className={cn('h-3 w-3 rounded-full', tone.dot)} aria-hidden="true" />
        <span className="flex flex-col items-start">
          <span className="flex items-center gap-2">
            <span className="text-sm font-semibold font-mono text-foreground">{score}</span>
            <span className={cn('text-xs font-bold', tone.text)}>{tx(status)}</span>
          </span>
          <span className="text-xs text-muted-foreground">
            {data.data_available
              ? t('trustGateIndicator.signalHealth')
              : t('trustGateIndicator.noData')}
          </span>
        </span>
      </button>
    </div>
  );
});

export default TrustGateIndicator;
