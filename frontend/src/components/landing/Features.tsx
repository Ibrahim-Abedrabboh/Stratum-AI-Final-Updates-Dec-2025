import { useMemo } from 'react';
import {
  Brain,
  ShieldCheck,
  TrendingUp,
  RefreshCw,
  Activity,
  PieChart,
  Sparkles,
  Zap,
  Target,
  BarChart3,
  Layers,
  Globe,
  type LucideIcon,
} from 'lucide-react';
import { useFeatureLayers } from '@/api/cms';
import { PlatformLogo } from '@/components/primitives/PlatformLogo';
import { MktFeatureCard, MktSectionHeader } from './marketing';

const PLATFORMS = ['Meta', 'Google Ads', 'TikTok', 'Snapchat'];

const ICON_MAP: Record<string, LucideIcon> = {
  BrainIcon: Brain,
  ShieldCheckIcon: ShieldCheck,
  TrendingUpIcon: TrendingUp,
  RefreshCwIcon: RefreshCw,
  ActivityIcon: Activity,
  PieChartIcon: PieChart,
  SparklesIcon: Sparkles,
  ZapIcon: Zap,
  TargetIcon: Target,
  BarChart3Icon: BarChart3,
  LayersIcon: Layers,
  GlobeIcon: Globe,
  ChartBarIcon: BarChart3,
};

const DEFAULT_FEATURES = [
  {
    icon: Layers,
    title: 'Unified Intelligence',
    description:
      'A single command center that unifies your data across every ad platform. No more fragmented dashboards.',
  },
  {
    icon: ShieldCheck,
    title: 'Trust-Gated Automation',
    description:
      'We only automate what the data supports. Built-in guardrails ensure every action is grounded in trust.',
  },
  {
    icon: TrendingUp,
    title: 'Predictive Optimization',
    description:
      'Partner with AI that forecasts performance trends and surfaces opportunities before they peak.',
  },
  {
    icon: RefreshCw,
    title: 'Cross-Platform Sync',
    description:
      'Seamlessly synchronize audiences, creatives, and budgets across Meta, Google, TikTok, and Snapchat.',
  },
  {
    icon: Activity,
    title: 'Real-Time Signals',
    description:
      'Instant alerts on spend anomalies, creative fatigue, and performance shifts that demand attention.',
  },
  {
    icon: PieChart,
    title: 'Revenue Attribution',
    description:
      'Understand exactly how every touchpoint contributes to revenue with transparent, reliable attribution.',
  },
];

export function Features() {
  const { data: layers } = useFeatureLayers();

  const features = useMemo(() => {
    if (!layers || layers.length === 0) return DEFAULT_FEATURES;
    // Flatten all features from all layers
    const cmsFeatures = layers.flatMap((layer) =>
      layer.features.map((f) => ({
        icon: ICON_MAP[f.iconName] || Sparkles,
        title: f.title,
        description: f.description,
      }))
    );
    return cmsFeatures.length > 0 ? cmsFeatures : DEFAULT_FEATURES;
  }, [layers]);

  return (
    <section id="product" className="mkt-section">
      <div className="mkt-wrap">
        <MktSectionHeader
          eyebrow="Product"
          title="Know why"
          subtitle="Every feature is designed around partnership — giving you control, transparency, and confidence at every step."
        />
        <div className="mkt-bento">
          {features.map((feature, index) => (
            <MktFeatureCard key={feature.title} {...feature} lead={index === 0}>
              {index === 0 ? (
                <ul className="mt-6 flex flex-wrap gap-2">
                  {PLATFORMS.map((name) => (
                    <li key={name} className="flex items-center gap-2 rounded-full border border-border py-1.5 pe-4 ps-1.5 text-sm font-medium">
                      <PlatformLogo platform={name} className="h-[30px] w-[30px] rounded-full" />
                      {name}
                    </li>
                  ))}
                </ul>
              ) : null}
            </MktFeatureCard>
          ))}
        </div>
      </div>
    </section>
  );
}
