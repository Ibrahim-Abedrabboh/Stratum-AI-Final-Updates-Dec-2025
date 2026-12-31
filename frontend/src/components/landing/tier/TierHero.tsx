import { Link } from 'react-router-dom';
import { CheckIcon } from '@heroicons/react/24/outline';
import { SmartTooltip } from '@/components/guide/SmartTooltip';
import type { TierContent } from '@/config/tierLandingContent';
import { tx } from '@/i18n/tx';
import { MktEyebrow, MktPrimaryButton, MktSecondaryButton } from '../marketing';

// Tooltip content for tier metrics
const metricTooltips: Record<string, string> = {
  'Ad Accounts': 'Number of ad platform accounts you can connect (Meta, Google, TikTok, Snapchat).',
  'Monthly Spend': 'Maximum combined monthly ad spend across all connected accounts.',
  'Avg ROI Lift': 'Average ROAS improvement seen by customers on this tier.',
};

interface TierHeroProps {
  content: TierContent;
}

export function TierHero({ content }: TierHeroProps) {
  const { hero, visuals } = content;

  return (
    <section className="mkt-night dark !rounded-t-none">
      <div className="mkt-wrap pb-[clamp(40px,5vw,80px)] pt-[clamp(128px,14vw,216px)]">
        <div className="mkt-reveal flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
          <div className="min-w-0 lg:max-w-[62%]">
            <MktEyebrow>
              {tx(hero.tagline)}
              {visuals.badgeText ? ` · ${tx(visuals.badgeText)}` : ''}
            </MktEyebrow>
            <h1 className="mkt-lg mt-4">
              {tx(hero.headline)} <span className="mkt-em">{tx(hero.highlightedText)}</span>
            </h1>
          </div>
          <div className="lg:w-[min(46ch,34%)] lg:shrink-0">
            <p className="text-lg font-semibold">{tx(hero.subheadline)}</p>
            <p className="mkt-lead mt-3">{tx(hero.description)}</p>
            <div className="mt-5 flex flex-wrap gap-3">
              <MktPrimaryButton
                label={hero.primaryCta}
                href={content.id === 'enterprise' ? '/contact' : `/signup?tier=${content.id}`}
              />
              <MktSecondaryButton label={hero.secondaryCta} href="/contact" />
            </div>
          </div>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {hero.metrics.map((metric) => (
            <div key={metric.label} className="mkt-tile p-5">
              <p className="mkt-md tabular-nums">{tx(metric.value)}</p>
              <SmartTooltip
                content={metricTooltips[metric.label] || tx(metric.description)}
                position="bottom"
                showIcon
                iconType="info"
              >
                <span className="mt-2 cursor-help text-sm font-medium">{tx(metric.label)}</span>
              </SmartTooltip>
              <p className="mt-1 text-sm text-muted-foreground">{tx(metric.description)}</p>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-5">
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {hero.trustBadges.map((badge) => (
              <li key={badge} className="flex items-center gap-2 text-sm text-muted-foreground">
                <CheckIcon className="h-4 w-4 text-primary" />
                {tx(badge)}
              </li>
            ))}
          </ul>
          <nav aria-label={tx('Compare plans:')} className="flex flex-wrap gap-1 rounded-full border border-border p-1">
            {[
              { id: 'starter', name: 'Starter' },
              { id: 'professional', name: 'Professional' },
              { id: 'enterprise', name: 'Enterprise' },
            ].map(({ id, name }) => (
              <Link
                key={id}
                to={`/plans/${id}`}
                aria-current={id === content.id ? 'page' : undefined}
                className={`rounded-full px-4 py-2 text-sm font-medium transition-colors duration-300 ${
                  id === content.id
                    ? 'bg-foreground text-background'
                    : 'text-foreground/80 hover:text-foreground'
                }`}
              >
                {tx(name)}
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </section>
  );
}
