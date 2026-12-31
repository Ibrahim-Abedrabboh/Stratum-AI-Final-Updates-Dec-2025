import { tx } from '@/i18n/tx';
import { PlatformLogo } from '@/components/primitives/PlatformLogo';
import { GateScale, GateStatus, gateResult } from './GateScale';
import { MktEyebrow, MktPrimaryButton, MktSecondaryButton } from './marketing';

/** Sample decisions, labelled as sample data where they show. */
const SAMPLE_DECISIONS = [
  {
    action: 'Raise budget by 12%',
    platform: 'Meta',
    score: 86,
    reason: 'Signals are healthy. It runs, and the change is logged.',
  },
  {
    action: 'Move spend to Search',
    platform: 'Google Ads',
    score: 58,
    reason: 'The last data is 30 hours old. It waits for a person.',
  },
  {
    action: 'Pause an ad set',
    platform: 'TikTok',
    score: 31,
    reason: 'Events are not matching. Fix tracking first.',
  },
];

export function Hero() {
  return (
    <section className="mkt-night dark !rounded-t-none">
      <div className="mkt-wrap grid min-h-[100svh] items-end gap-7 pb-7 pt-[128px] lg:grid-cols-[1.15fr_1fr] lg:pb-8">
        <div className="mkt-reveal">
          <MktEyebrow>{tx('Your AI Partner for Ad Growth')}</MktEyebrow>
          <h1 className="mkt-hero mt-5">
            {tx('Trust,')}
            <br />
            <span className="mkt-em">{tx('then act.')}</span>
          </h1>
          <p className="mkt-lead mt-6">
            {tx('Stratum AI runs your Meta, Google, TikTok and Snapchat ads. It acts only when your data is healthy, and tells you why when it doesn\'t.')}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <MktPrimaryButton label="Start free trial" href="/signup" />
            <MktSecondaryButton label="See how it decides" href="#gate" />
          </div>
        </div>

        <div className="mkt-tile mkt-reveal" style={{ animationDelay: '0.12s' }}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <p className="mkt-card-title">{tx('Trust gate')}</p>
            <span className="rounded-full border border-border px-3 py-1 text-[13px] text-muted-foreground">
              {tx('Sample data')}
            </span>
          </div>
          <ul className="divide-y divide-border">
            {SAMPLE_DECISIONS.map(({ action, platform, score, reason }) => (
              <li key={platform} className="grid grid-cols-[1fr_auto] gap-x-5 gap-y-3 px-5 py-5">
                <div className="flex min-w-0 items-center gap-3">
                  <PlatformLogo platform={platform} className="h-[44px] w-[44px]" />
                  <div className="min-w-0">
                    <p className="text-[17px] font-semibold leading-snug">{tx(action)}</p>
                    <p className="text-sm text-muted-foreground">{platform}</p>
                  </div>
                </div>
                <div className="text-end">
                  <p className="text-[28px] font-bold leading-none tabular-nums">{score}</p>
                  <GateStatus result={gateResult(score)} />
                </div>
                <div className="col-span-2 space-y-3">
                  <GateScale score={score} />
                  <p className="text-sm text-muted-foreground">{tx(reason)}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
