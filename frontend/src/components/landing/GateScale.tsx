/**
 * A signal health score on the trust gate's scale: below 40 blocks, 40 to 69
 * holds, 70 and above passes.
 */

import { tx } from '@/i18n/tx';

export type GateResult = 'PASS' | 'HOLD' | 'BLOCK';

const TONE: Record<GateResult, { text: string; fill: string }> = {
  PASS: { text: 'text-success', fill: 'bg-success' },
  HOLD: { text: 'text-warning', fill: 'bg-warning' },
  BLOCK: { text: 'text-danger', fill: 'bg-danger' },
};

export const gateResult = (score: number): GateResult =>
  score >= 70 ? 'PASS' : score >= 40 ? 'HOLD' : 'BLOCK';

export function GateStatus({ result }: { result: GateResult }) {
  return (
    <span className={`inline-flex items-center gap-2 text-sm font-semibold ${TONE[result].text}`}>
      <span className={`h-2 w-2 rounded-full ${TONE[result].fill}`} />
      {tx(result)}
    </span>
  );
}

export function GateScale({ score }: { score: number }) {
  return (
    <div className="grid grid-cols-[40fr_30fr_30fr] gap-1" aria-hidden="true">
      {[
        [0, 40],
        [40, 70],
        [70, 100],
      ].map(([from, to]) => (
        <span key={from} className="h-1.5 overflow-hidden rounded-full bg-foreground/15">
          <span
            className={`block h-full rounded-full ${TONE[gateResult(score)].fill}`}
            style={{
              width: `${Math.min(100, Math.max(0, ((score - from) / (to - from)) * 100))}%`,
            }}
          />
        </span>
      ))}
    </div>
  );
}
