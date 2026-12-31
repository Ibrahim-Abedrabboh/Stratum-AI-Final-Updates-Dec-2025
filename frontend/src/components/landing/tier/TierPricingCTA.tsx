import { useNavigate } from 'react-router-dom';
import { ArrowRightIcon, CheckIcon } from '@heroicons/react/24/outline';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { SmartTooltip } from '@/components/guide/SmartTooltip';
import type { TierContent } from '@/config/tierLandingContent';
import { MktEyebrow } from '../marketing';
import { tx } from '@/i18n/tx';

// Tooltip content for pricing terms
const pricingTooltips = {
  adSpendLimit: 'Total monthly ad spend across all connected accounts. Upgrade when you exceed.',
  accountLimit: 'Number of ad platform accounts (Meta, Google, TikTok, Snapchat) you can connect.',
  soc2: 'SOC 2 Type II certified. Your data security is audited annually.',
  gdpr: 'Full GDPR compliance with consent management and data deletion.',
  noCard: "Start your trial instantly. Add payment only when you're ready to continue.",
  cancel: 'No contracts or commitments. Downgrade or cancel with one click.',
};

interface TierPricingCTAProps {
  content: TierContent;
}

export function TierPricingCTA({ content }: TierPricingCTAProps) {
  const navigate = useNavigate();
  const { pricing, name, id, hero, featureCategories } = content;

  // Get key features for pricing card
  const keyFeatures = featureCategories
    .flatMap((cat) => cat.features)
    .filter((f) => f.highlight && f.included)
    .slice(0, 5);

  const handlePrimaryCta = () => {
    if (id === 'enterprise') {
      navigate('/contact');
    } else {
      navigate(`/signup?tier=${id}`);
    }
  };

  const trustBadges = [
    { icon: '🔒', text: 'SOC 2 Compliant', tooltip: pricingTooltips.soc2 },
    { icon: '🛡️', text: 'GDPR Ready', tooltip: pricingTooltips.gdpr },
    { icon: '💳', text: 'No Card for Trial', tooltip: pricingTooltips.noCard },
    { icon: '🔄', text: 'Cancel Anytime', tooltip: pricingTooltips.cancel },
  ];

  return (
    <section className="mkt-top" id="pricing">
      <div className="mkt-wrap">
        {/* Section Header */}
        <div className="mb-7">
          <MktEyebrow>{tx('Pricing')}</MktEyebrow>
          <h2 className="mkt-lg mb-4 mt-4">
            {tx('Ready to')}{' '}
            <span className="mkt-em">
              {tx('get started')}
            </span>
            ?
          </h2>
          <p className="mkt-lead">
            {id === 'enterprise'
              ? tx('Custom pricing tailored to your organization\'s needs.')
              : tx('Start your 14-day free trial today. No credit card required.')}
          </p>
        </div>

        {/* Pricing Card */}
        <Card className="relative overflow-hidden bg-card border-2 border-border">

          <CardContent className="p-5 md:p-7">
            <div className="grid md:grid-cols-2 gap-8 items-center">
              {/* Left: Pricing Info */}
              <div>
                <div className="mb-6">
                  <div className="text-sm text-muted-foreground mb-2">{tx('{{name}} Plan', { name })}</div>
                  <div className="flex items-baseline gap-2">
                    <span
                      className="text-6xl font-bold text-foreground tabular-nums"
                    >
                      {tx(pricing.price)}
                    </span>
                    {pricing.period && (
                      <span className="text-xl text-muted-foreground">{tx(pricing.period)}</span>
                    )}
                  </div>
                  <div className="mt-3 flex flex-col items-start gap-2">
                  <SmartTooltip
                    content={pricingTooltips.adSpendLimit}
                    position="right"
                    showIcon
                    iconType="info"
                  >
                    <span className="text-sm text-muted-foreground mt-2 cursor-help">
                      {tx(pricing.adSpendLimit)}
                    </span>
                  </SmartTooltip>
                  <SmartTooltip
                    content={pricingTooltips.accountLimit}
                    position="right"
                    showIcon
                    iconType="info"
                  >
                    <span className="text-sm text-muted-foreground cursor-help">
                      {tx(pricing.accountLimit)}
                    </span>
                  </SmartTooltip>
                  </div>
                </div>

                {/* CTAs */}
                <div className="flex flex-col sm:flex-row gap-3">
                  <Button
                    onClick={handlePrimaryCta}
                    size="lg"
                    className="group bg-primary hover:bg-secondary text-primary-foreground font-semibold text-lg"
                  >
                    {tx(hero.primaryCta)}
                    <ArrowRightIcon className="rtl-flip w-5 h-5 ms-2 group-hover:translate-x-1 transition-transform" />
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    className="border-border text-foreground hover:bg-foreground/10"
                    onClick={() => navigate('/contact')}
                  >
                    {tx('Talk to Sales')}
                  </Button>
                </div>
              </div>

              {/* Right: Key Features */}
              <div>
                <div className="text-sm text-muted-foreground mb-4">{tx('Key features:')}</div>
                <ul className="space-y-3">
                  {keyFeatures.map((feature) => (
                    <li key={feature.name} className="flex items-start gap-3">
                      <div
                        className="mt-0.5 p-1 rounded-full bg-primary"
                      >
                        <CheckIcon className="w-3 h-3 text-primary-foreground" />
                      </div>
                      <div>
                        <span className="text-sm text-foreground font-medium">{tx(feature.name)}</span>
                        <p className="text-xs text-muted-foreground">{tx(feature.description)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <Separator className="my-8 bg-foreground/10" />

            {/* Trust Badges */}
            <div className="flex flex-wrap justify-center gap-4">
              {trustBadges.map((badge, i) => (
                <SmartTooltip key={i} content={tx(badge.tooltip)} position="top">
                  <Badge
                    variant="outline"
                    className="px-4 py-2 text-sm bg-card border-border text-muted-foreground cursor-help"
                  >
                    <span className="me-2">{badge.icon}</span>
                    {tx(badge.text)}
                  </Badge>
                </SmartTooltip>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Next Tier Prompt */}
        {pricing.nextTier && (
          <div className="mt-12 text-center">
            <Card className="inline-block bg-card border-border px-8 py-6">
              <div className="flex flex-col sm:flex-row items-center gap-4">
                <div className="text-start">
                  <p className="text-foreground font-medium">{tx(pricing.nextTier.teaser)}</p>
                  <p className="text-sm text-muted-foreground">
                    {tx('See what\'s included in {{name}}.', { name: pricing.nextTier.name })}
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="text-primary border-border hover:bg-foreground/5"
                  onClick={() => navigate(pricing.nextTier!.link)}
                >
                  {tx('View {{name}}', { name: pricing.nextTier.name })}
                </Button>
              </div>
            </Card>
          </div>
        )}

        {/* Compare All Plans */}
        <div className="mt-8 text-center">
          <Button
            variant="link"
            className="text-muted-foreground hover:text-foreground"
            onClick={() => navigate('/pricing')}
          >
            {tx('Compare all plans')}
          </Button>
        </div>
      </div>
    </section>
  );
}
