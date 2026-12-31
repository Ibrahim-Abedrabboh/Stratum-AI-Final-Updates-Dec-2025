import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { CTA } from '../components/landing/CTA';
import { Features } from '../components/landing/Features';
import { Footer } from '../components/landing/Footer';
import { GateStatus, type GateResult } from '../components/landing/GateScale';
import { Hero } from '../components/landing/Hero';
import { MktSectionHeader } from '../components/landing/marketing';
import { PublicHeader } from '../components/landing/PublicHeader';
import { useLandingPages } from '@/api/landingCms';
import { tx } from '@/i18n/tx';

const GATE: { result: GateResult; range: string; title: string; description: string }[] = [
  {
    result: 'PASS',
    range: '70–100',
    title: 'It runs',
    description:
      'The data is healthy. The action runs once permissions, policy and audit checks pass too.',
  },
  {
    result: 'HOLD',
    range: '40–69',
    title: 'It waits',
    description: 'The data is weaker than it should be. You get an alert, and a person decides.',
  },
  {
    result: 'BLOCK',
    range: '0–39',
    title: 'It stops',
    description: 'The data can\'t be trusted, or there isn\'t any. Nothing changes until it is fixed.',
  },
];

const SOLUTIONS = [
  {
    name: 'Trust Engine',
    href: '/solutions/trust-engine',
    description: 'Score every signal before you act on it.',
  },
  {
    name: 'Customer data',
    href: '/solutions/cdp',
    description: 'One profile for each customer, with consent built in.',
  },
  {
    name: 'Audience sync',
    href: '/solutions/audience-sync',
    description: 'Send segments to Meta, Google, TikTok and Snapchat.',
  },
  {
    name: 'Predictions',
    href: '/solutions/predictions',
    description: 'See churn, lifetime value and next best action early.',
  },
];

export default function Landing() {
  const { data: pagesData } = useLandingPages({ navigation_only: true });

  const navLinks = useMemo(() => {
    const cmsLinks = (pagesData?.pages || [])
      .filter((p) => p.show_in_navigation)
      .sort((a, b) => a.navigation_order - b.navigation_order)
      .map((p) => ({ name: p.navigation_label || p.title, href: `/${p.slug}` }));
    if (cmsLinks.length > 0) return cmsLinks;
    return [
      { name: 'Product', href: '#product' },
      { name: 'Solutions', href: '#solutions' },
      { name: 'Pricing', href: '/pricing' },
      { name: 'Docs', href: '/docs' },
    ];
  }, [pagesData]);

  return (
    <div className="mkt-page light min-h-screen bg-background text-foreground">
      <PublicHeader links={navLinks} />

      <main className="pb-[clamp(64px,7vw,120px)]">
        <Hero />
        <Features />

        <section id="gate" className="mkt-night dark">
          <div className="mkt-wrap mkt-section">
            <MktSectionHeader
              eyebrow="Trust gate"
              title="Three answers"
              subtitle="Every automated action gets a signal health score from 0 to 100. The score decides what happens next."
            />
            <ol className="grid gap-4 lg:grid-cols-3">
              {GATE.map(({ result, range, title, description }) => (
                <li key={result} className="mkt-tile flex flex-col p-5 lg:p-6">
                  <div className="flex items-center justify-between gap-3">
                    <GateStatus result={result} />
                    <span className="text-sm tabular-nums text-muted-foreground" dir="ltr">
                      {range}
                    </span>
                  </div>
                  <h3 className="mkt-md mt-8">{tx(title)}</h3>
                  <p className="mkt-lead mt-3">{tx(description)}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="solutions" className="pt-[clamp(64px,7vw,120px)]">
          <div className="mkt-wrap">
            <MktSectionHeader eyebrow="Solutions" title="Start anywhere" />
            <ul className="border-t border-border">
              {SOLUTIONS.map(({ name, href, description }) => (
                <li key={href} className="border-b border-border">
                  <Link
                    to={href}
                    className="group grid grid-cols-[1fr_auto] items-center gap-x-5 gap-y-2 py-5 lg:grid-cols-[1fr_minmax(0,42ch)_auto] lg:py-6"
                  >
                    <span className="mkt-md transition-colors duration-300 group-hover:text-primary">
                      {tx(name)}
                    </span>
                    <span className="mkt-lead col-span-2 row-start-2 lg:col-span-1 lg:row-start-auto">
                      {tx(description)}
                    </span>
                    <ArrowRight className="rtl-flip h-6 w-6" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <CTA />
      </main>

      <Footer />
    </div>
  );
}
