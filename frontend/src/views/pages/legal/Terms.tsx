/**
 * Terms of Service Page
 */

import { usePublicPage } from '@/api/cms';
import { PageLayout } from '@/components/landing/PageLayout';
import { ArabicTranslationNotice } from '@/components/landing/ArabicTranslationNotice';
import { MktHero, MktCard } from '@/components/landing/marketing';
import { pageSEO, SEO } from '@/components/common/SEO';
import { sanitizeHtml } from '@/lib/sanitize';
import { DocumentTextIcon } from '@heroicons/react/24/outline';
import { isArabic, tx } from '@/i18n/tx';

export default function Terms() {
  const { data: page } = usePublicPage('terms');
  // The CMS copy is English only, so Arabic uses the translated page below.
  const hasCMSContent = !isArabic() && !!(page?.content && page.content.length > 0);

  const seoTitle = page?.meta_title || pageSEO.terms.title;
  const seoDescription = page?.meta_description || pageSEO.terms.description;

  return (
    <PageLayout>
      <SEO {...pageSEO.terms} title={tx(seoTitle)} description={tx(seoDescription)} url="https://stratum-ai.com/terms" />
      {/* Hero Section */}
      <MktHero
        badge={tx('Legal')}
        badgeIcon={DocumentTextIcon}
        title={tx('Terms of')}
        highlight={tx('Service')}
        subtitle={tx('Last updated: December 29, 2026')}
      />

      {/* Content */}
      {hasCMSContent ? (
        <section className="pb-24">
          <div className="max-w-4xl mx-auto px-6">
            <MktCard className="p-8 md:p-10">
              <div
                className="space-y-4 text-body text-muted-foreground [&_h2]:text-h2 [&_h2]:text-foreground [&_h2]:font-semibold [&_h2]:mt-6 [&_h2]:mb-3 [&_h3]:text-h3 [&_h3]:text-foreground [&_h3]:font-semibold [&_ul]:list-disc [&_ul]:ps-6 [&_a]:text-secondary"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(page!.content!) }}
              />
            </MktCard>
          </div>
        </section>
      ) : (
        <section className="pb-24">
          <div className="max-w-4xl mx-auto px-6">
            <MktCard className="p-8 md:p-10">
              <div className="space-y-8">
                <ArabicTranslationNotice />
                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('1. Acceptance of Terms')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('By accessing or using Stratum AI\'s services, you agree to be bound by these Terms of Service. If you do not agree to these terms, please do not use our services.')}
                  </p>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('2. Description of Services')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('Stratum AI provides a revenue operating system with trust-gated automation, customer data platform, and marketing intelligence capabilities. Our services include but are not limited to signal health monitoring, audience synchronization, predictive analytics, and automated campaign optimization.')}
                  </p>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('3. Account Registration')}</h2>
                  <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                    <li>{tx('You must provide accurate and complete registration information')}</li>
                    <li>{tx('You are responsible for maintaining the security of your account')}</li>
                    <li>{tx('You must notify us immediately of any unauthorized access')}</li>
                    <li>{tx('You may not share your account credentials with others')}</li>
                  </ul>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('4. Acceptable Use')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">{tx('You agree not to:')}</p>
                  <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                    <li>{tx('Violate any applicable laws or regulations')}</li>
                    <li>{tx('Infringe on the rights of others')}</li>
                    <li>{tx('Transmit harmful code or interfere with our services')}</li>
                    <li>{tx('Attempt to gain unauthorized access to our systems')}</li>
                    <li>{tx('Use our services for spam or unsolicited communications')}</li>
                    <li>{tx('Reverse engineer or decompile our software')}</li>
                  </ul>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('5. Payment Terms')}</h2>
                  <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                    <li>{tx('Subscription fees are billed monthly in advance; Enterprise plans are billed under a separate written agreement')}</li>
                    <li>{tx('Fees are non-refundable except as set out in our Refund & Cancellation Policy')}</li>
                    <li>{tx('We may change pricing with 30 days notice')}</li>
                    <li>{tx('You are responsible for all applicable taxes')}</li>
                  </ul>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('6. Intellectual Property')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('All intellectual property rights in our services remain with Stratum AI. You are granted a limited, non-exclusive license to use our services for your internal business purposes. You retain ownership of your data.')}
                  </p>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('7. Data Processing')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('Our processing of personal data is governed by our Privacy Policy and Data Processing Agreement. You represent that you have the right to provide us with any data you submit and that such data complies with applicable laws.')}
                  </p>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('8. Limitation of Liability')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('TO THE MAXIMUM EXTENT PERMITTED BY LAW, STRATUM AI SHALL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES. OUR TOTAL LIABILITY SHALL NOT EXCEED THE AMOUNTS PAID BY YOU IN THE TWELVE MONTHS PRECEDING THE CLAIM.')}
                  </p>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('9. Indemnification')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('You agree to indemnify and hold harmless Stratum AI from any claims, damages, or expenses arising from your use of our services or violation of these terms.')}
                  </p>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('10. Termination')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('You may cancel at any time as described in our Refund & Cancellation Policy. We may terminate this agreement with 30 days written notice, and may suspend or terminate your access immediately for violation of these terms. Upon termination, you may request export of your data within 30 days.')}
                  </p>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('11. Governing Law')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('These terms are governed by the laws of the State of California. Any disputes shall be resolved in the courts of San Francisco County, California.')}
                  </p>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('12. Contact')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('For questions about these terms, please contact us at:')}
                    <br />
                    <strong className="text-foreground">{tx('Email:')}</strong> legal@stratumai.app
                  </p>
                </section>
              </div>
            </MktCard>
          </div>
        </section>
      )}
    </PageLayout>
  );
}
