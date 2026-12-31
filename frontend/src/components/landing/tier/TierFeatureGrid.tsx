import { useNavigate } from 'react-router-dom';
import {
  AdjustmentsHorizontalIcon,
  ArrowsRightLeftIcon,
  ChartBarIcon,
  CheckIcon,
  CogIcon,
  CpuChipIcon,
  DocumentTextIcon,
  FingerPrintIcon,
  GlobeAltIcon,
  LifebuoyIcon,
  LockClosedIcon,
  ShieldCheckIcon,
  UsersIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SmartTooltip } from '@/components/guide/SmartTooltip';
import type { TierContent, TierFeatureCategory } from '@/config/tierLandingContent';
import { MktEyebrow } from '../marketing';
import { PlatformLogo } from '@/components/primitives/PlatformLogo';
import { tx } from '@/i18n/tx';

// Tooltip content for key Stratum features (kept under 150 chars)
const featureTooltips: Record<string, string> = {
  'EMQ Signal Scoring':
    'Event Match Quality score (0-100) measuring data reliability across platforms.',
  'RFM Analysis': 'Recency, Frequency, Monetary - classic customer segmentation framework.',
  'Segment Builder': 'Visual tool to create dynamic customer segments with behavioral rules.',
  'Meta Custom Audiences': 'Push CDP segments directly to Meta Ads for targeting.',
  'Google Customer Match': 'Sync customer lists to Google Ads for personalized campaigns.',
  'Funnel Builder': 'Create step-by-step conversion funnels to track drop-off points.',
  'Predictive Churn Modeling': 'ML model that identifies customers likely to stop purchasing.',
  'Identity Graph': 'Visual map of how anonymous and known identities connect.',
  'Custom Autopilot Rules': 'Define your own automation logic with if/then conditions.',
  'API Access': 'REST API for integrating Stratum data into your own systems.',
  'Trust Gate Audit Logs': 'Complete history of why automations were allowed or blocked.',
};

interface TierFeatureGridProps {
  content: TierContent;
}

const iconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  shield: ShieldCheckIcon,
  users: UsersIcon,
  chart: ChartBarIcon,
  document: DocumentTextIcon,
  target: AdjustmentsHorizontalIcon,
  sync: ArrowsRightLeftIcon,
  funnel: ChartBarIcon,
  plug: CogIcon,
  brain: CpuChipIcon,
  fingerprint: FingerPrintIcon,
  globe: GlobeAltIcon,
  cog: CogIcon,
  lock: LockClosedIcon,
  headset: LifebuoyIcon,
};

function CategoryCard({
  category,
  tierId,
}: {
  category: TierFeatureCategory;
  tierId: string;
}) {
  const navigate = useNavigate();
  const IconComponent = iconMap[category.icon] || ShieldCheckIcon;
  const hasUnavailableFeatures = category.features.some((f) => !f.included);

  return (
    <div className="mkt-tile p-5">

      {/* Icon and Title */}
      <div className="flex items-center gap-3 mb-4">
        <IconComponent className="h-6 w-6 shrink-0 text-primary" />
        <h3 className="mkt-card-title">{tx(category.name)}</h3>
      </div>

      {/* Features List */}
      <ul className="space-y-3">
        {category.features.map((feature) => {
          const hasTooltip = featureTooltips[feature.name];

          return (
            <li key={feature.name} className="flex items-start gap-3">
              {feature.included ? (
                <div className="mt-0.5 p-1 rounded-full bg-success/15">
                  <CheckIcon className="w-3 h-3 text-success" />
                </div>
              ) : (
                <div className="mt-0.5 p-1 rounded-full bg-muted">
                  <XMarkIcon className="w-3 h-3 text-muted-foreground" />
                </div>
              )}
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  {hasTooltip ? (
                    <SmartTooltip
                      content={featureTooltips[feature.name]}
                      position="top"
                      showIcon
                      iconType="help"
                    >
                      <span
                        className={`text-sm ${feature.included ? 'text-foreground' : 'text-muted-foreground'} cursor-help`}
                      >
                        {tx(feature.name)}
                      </span>
                    </SmartTooltip>
                  ) : (
                    <span
                      className={`text-sm ${feature.included ? 'text-foreground' : 'text-muted-foreground'}`}
                    >
                      {tx(feature.name)}
                    </span>
                  )}
                  {feature.highlight && feature.included && (
                    <Badge
                      className="text-[10px] px-1.5 py-0 bg-primary text-primary-foreground border-0"
                    >
                      {tx('Key')}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">{tx(feature.description)}</p>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Upgrade Prompt for Unavailable Features */}
      {hasUnavailableFeatures && tierId !== 'enterprise' && (
        <div className="mt-4 pt-4 border-t border-border">
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-primary hover:bg-foreground/5"
            onClick={() => {
              const nextTier = tierId === 'starter' ? 'professional' : 'enterprise';
              navigate(`/plans/${nextTier}`);
            }}
          >
            {tx('Unlock more in {{tierId}}', { tierId: tierId === 'starter' ? tx('Professional') : tx('Enterprise') })}
          </Button>
        </div>
      )}
    </div>
  );
}

export function TierFeatureGrid({ content }: TierFeatureGridProps) {
  const { featureCategories, name } = content;

  const includedCount = featureCategories.reduce(
    (acc, cat) => acc + cat.features.filter((f) => f.included).length,
    0
  );

  const highlightCount = featureCategories.reduce(
    (acc, cat) => acc + cat.features.filter((f) => f.highlight && f.included).length,
    0
  );

  return (
    <section className="mkt-top">
      <div className="mkt-wrap">
        {/* Section Header */}
        <div className="mb-7">
          <MktEyebrow>{tx('What\'s Included')}</MktEyebrow>
          <h2 className="mkt-lg mb-4 mt-4">
            {tx('Everything in')}{' '}
            <span className="mkt-em">
              {name}
            </span>
          </h2>
          <p className="mkt-lead">
            {tx('{{includedCount}} features included with {{highlightCount}} key differentiators{{id}}', { includedCount, highlightCount, id: content.id !== 'starter' && tx(' — plus everything from the previous tier') })}
          </p>
        </div>

        {/* Feature Grid */}
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {featureCategories.map((category) => (
            <CategoryCard
              key={category.name}
              category={category}
              tierId={content.id}
            />
          ))}
        </div>

        {/* All Features Summary */}
        <div className="mt-16 text-center">
          <div className="inline-flex items-center gap-4 px-6 py-4 rounded-2xl bg-card border border-border">
            <div className="flex gap-1">
              {['Meta', 'Google Ads', 'TikTok', 'Snapchat'].map((name) => (
                <PlatformLogo key={name} platform={name} className="h-6 w-6 rounded-full" />
              ))}
            </div>
            <div className="text-start">
              <div className="text-sm text-foreground font-medium">{tx('Works with all major platforms')}</div>
              <div className="text-xs text-muted-foreground">{tx('Meta, Google, TikTok, Snapchat + GA4')}</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
