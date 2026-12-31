/**
 * Case Studies Page — landing-themed (ink + ember).
 * Success stories from industry leaders.
 */

import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { usePageContent, type CaseStudiesPageContent } from '@/api/cms';
import { PageLayout } from '@/components/landing/PageLayout';
import { CTA } from '@/components/landing/CTA';
import { MktHero, MktCard, MktStat } from '@/components/landing/marketing';
import {
  ShoppingBagIcon,
} from '@heroicons/react/24/outline';
import { tx } from '@/i18n/tx';

export default function CaseStudiesPage() {
  const { content } = usePageContent<CaseStudiesPageContent>('case-studies');

  // Customers, quotes and figures come only from the CMS, once they are real and
  // the customer has approved them. There is no built-in example to fall back on.
  const caseStudies = (content?.studies ?? []).map((s, i) => ({
        id: `study-${i}`,
        company: s.company,
        industry: s.industry,
        icon: ShoppingBagIcon,
        logo: s.logo,
        headline: s.challenge,
        description: s.solution,
        metrics: s.results.map((r) => ({ label: r.metric, value: r.value })),
        quote: s.quote || '',
        author: s.quotee || '',
        role: '',
      }));

  const stats = content?.stats ?? [];

  return (
    <PageLayout>
      <MktHero
        badge={tx('Case Studies')}
        title={tx('Customer Stories')}
        subtitle={tx('Real results from real accounts, published with permission.')}
      />

      {stats.length > 0 && (
        <section>
          <div className="mkt-wrap">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              {stats.map((stat, i) => (
                <MktStat
                  key={stat.label}
                  value={stat.value}
                  label={tx(stat.label)}
                  delay={(i % 4) * 0.05}
                />
              ))}
            </div>
          </div>
        </section>
      )}

      {caseStudies.length > 0 ? (
        <section className="mkt-top">
          <div className="mkt-wrap">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {caseStudies.map((study, i) => (
                <MktCard key={study.id} delay={(i % 3) * 0.05} className="group p-6 flex flex-col">
                  {/* Header */}
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-xl bg-muted flex items-center justify-center">
                        <span className="text-body font-semibold text-secondary">{study.logo}</span>
                      </div>
                      <div>
                        <h3 className="text-h3 text-foreground font-semibold">{study.company}</h3>
                        <span className="text-micro uppercase text-muted-foreground">
                          {tx(study.industry)}
                        </span>
                      </div>
                    </div>
                    <study.icon className="w-5 h-5 text-muted-foreground" />
                  </div>
  
                  {/* Headline */}
                  <h4 className="text-h3 text-foreground font-semibold mb-3 group-hover:text-secondary transition-colors">
                    {tx(study.headline)}
                  </h4>
  
                  <p className="text-body text-muted-foreground mb-5">{tx(study.description)}</p>
  
                  {/* Metrics */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-5">
                    {study.metrics.map((metric) => (
                      <div
                        key={metric.label}
                        className="p-2 rounded-xl bg-card border border-border text-center"
                      >
                        <div className="text-lg font-bold tabular-nums">
                          {tx(metric.value)}
                        </div>
                        <div className="mt-1 text-micro uppercase text-muted-foreground">
                          {tx(metric.label)}
                        </div>
                      </div>
                    ))}
                  </div>
  
                  {/* Quote */}
                  {study.quote ? (
                    <div className="rounded-xl bg-secondary/5 p-4 mb-5">
                      <p className="text-body text-muted-foreground italic">"{tx(study.quote)}"</p>
                      <p className="mt-2 text-meta uppercase text-muted-foreground">
                        {study.author}
                        {study.role ? `, ${tx(study.role)}` : ''}
                      </p>
                    </div>
                  ) : null}
  
                  {/* Read more */}
                  <Link
                    to={`/case-studies/${study.id}`}
                    className="mt-auto inline-flex items-center gap-2 text-body font-medium text-secondary hover:gap-3 transition-all"
                  >
                    <span>{tx('Read Full Story')}</span>
                    <ArrowRight className="rtl-flip w-4 h-4" />
                  </Link>
                </MktCard>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <section>
          <div className="mkt-wrap">
            <MktCard className="max-w-3xl p-6">
              <h2 className="mkt-md">{tx('No stories yet')}</h2>
              <p className="mkt-lead mt-3">
                {tx('We publish a customer story only when the customer has approved it and the numbers are confirmed.')}
              </p>
              <Link to="/solutions/trust-engine" className="mkt-btn mkt-btn-outline mt-5">
                {tx('See how the trust engine works')}
              </Link>
            </MktCard>
          </div>
        </section>
      )}

      <CTA />
    </PageLayout>
  );
}
