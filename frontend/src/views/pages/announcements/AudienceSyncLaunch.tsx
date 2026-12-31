/**
 * Audience Sync Launch Announcement Page — landing-themed (ink + ember).
 */

import { PageLayout } from '@/components/landing/PageLayout';
import { CTA } from '@/components/landing/CTA';
import {
  MktHero,
  MktSectionHeader,
  MktFeatureCard,
  MktCard,
} from '@/components/landing/marketing';
import { SEO } from '@/components/common/SEO';
import {
  ChartBarIcon,
  ClockIcon,
  CloudArrowUpIcon,
  ShieldCheckIcon,
  UserGroupIcon,
} from '@heroicons/react/24/outline';
import { PlatformLogo } from '@/components/primitives/PlatformLogo';
import { tx } from '@/i18n/tx';

const platforms = [
  {
    name: 'Meta',
    description: 'Custom Audiences API',
  },
  {
    name: 'Google',
    description: 'Customer Match API',
  },
  {
    name: 'TikTok',
    description: 'DMP Custom Audience API',
  },
  {
    name: 'Snapchat',
    description: 'Audience Match SAM API',
  },
];

const features = [
  {
    icon: CloudArrowUpIcon,
    title: 'One-Click Sync',
    description:
      'Push your CDP segments to all ad platforms with a single click. No manual exports or uploads required.',
  },
  {
    icon: ClockIcon,
    title: 'Auto-Refresh',
    description:
      'Keep audiences fresh with configurable sync intervals from 1 hour to 1 week. Set it and forget it.',
  },
  {
    icon: UserGroupIcon,
    title: 'Smart Matching',
    description:
      'Hashed identifier matching for emails, phones, and MAIDs ensures privacy while maximizing match rates.',
  },
  {
    icon: ChartBarIcon,
    title: 'Match Rate Analytics',
    description:
      'Track match rates, profiles synced, and audience health across all platforms in one dashboard.',
  },
  {
    icon: ShieldCheckIcon,
    title: 'Privacy-First',
    description: 'All PII is hashed before transmission. GDPR and CCPA compliant by design.',
  },
];

const steps = [
  {
    step: '1',
    title: 'Connect Your Ad Accounts',
    description:
      'Authorize Stratum to access your Meta, Google, TikTok, and Snapchat ad accounts with secure OAuth.',
  },
  {
    step: '2',
    title: 'Select a CDP Segment',
    description:
      'Choose from your existing segments or create a new one with our powerful segment builder.',
  },
  {
    step: '3',
    title: 'Configure Sync Settings',
    description:
      'Set your sync frequency, choose identifier types (email, phone, MAID), and enable auto-refresh.',
  },
  {
    step: '4',
    title: 'Launch & Monitor',
    description:
      'Hit sync and watch your audiences populate across platforms. Track match rates and audience health in real-time.',
  },
];

export default function AudienceSyncLaunch() {
  return (
    <PageLayout>
      <SEO
        title={tx('Audience Sync Launch')}
        description={tx('Push your CDP segments to Meta, Google, TikTok, and Snapchat with one click. Keep your audiences fresh with automated syncing and maximize ad targeting precision.')}
        url="https://stratumai.app/announcements/audience-sync-launch"
      />

      <MktHero
        badge={tx('New Feature')}
        title={tx('Multi-Platform')}
        highlight={tx('Audience Sync')}
        subtitle={tx('Push your CDP segments to Meta, Google, TikTok, and Snapchat with one click. Keep your audiences fresh with automated syncing and maximize your ad targeting precision.')}
        primary={{ label: 'Start Free Trial', href: '/signup' }}
        secondary={{ label: 'Learn More', href: '/solutions/audience-sync' }}
      >
        <div className="mt-7 grid grid-cols-2 lg:grid-cols-4 gap-4">
          {platforms.map((platform, i) => (
            <MktCard key={platform.name} delay={i * 0.05} className="p-5">
              <PlatformLogo platform={platform.name} className="mb-4 h-[52px] w-[52px]" />
              <p className="text-h3 text-foreground font-semibold">{tx(platform.name)}</p>
              <p className="mt-1 text-meta uppercase text-muted-foreground">
                {tx(platform.description)}
              </p>
            </MktCard>
          ))}
        </div>
      </MktHero>

      {/* Features */}
      <section>
        <div className="mkt-wrap">
          <MktSectionHeader
            eyebrow={tx('Why Audience Sync')}
            title={tx('Targeting that stays')}
            highlight={tx('fresh')}
            subtitle={tx('Stop wasting time with manual exports and CSV uploads. Stratum\'s Audience Sync keeps your targeting fresh and your campaigns optimized.')}
          />
          <div className="mkt-bento">
            {features.map((feature, i) => (
              <MktFeatureCard
                lead={i === 0}
                key={feature.title}
                icon={feature.icon}
                title={tx(feature.title)}
                description={tx(feature.description)}
                delay={(i % 3) * 0.05}
              />
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="mkt-top">
        <div className="mkt-wrap">
          <MktSectionHeader eyebrow={tx('How it works')} title={tx('Live in')} highlight={tx('four steps')} />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {steps.map((item, i) => (
              <MktCard key={item.step} delay={i * 0.05} className="p-6">
                <div className="w-11 h-11 rounded-full bg-muted flex items-center justify-center mb-5">
                  <span className="text-h3 font-semibold text-secondary">{item.step}</span>
                </div>
                <h3 className="text-h3 text-foreground font-semibold mb-2">{tx(item.title)}</h3>
                <p className="text-body text-muted-foreground leading-relaxed">
                  {tx(item.description)}
                </p>
              </MktCard>
            ))}
          </div>
        </div>
      </section>

      <CTA />
    </PageLayout>
  );
}
