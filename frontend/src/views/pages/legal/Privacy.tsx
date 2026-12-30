/**
 * Privacy Policy Page
 */

import { usePublicPage } from '@/api/cms';
import { PageLayout } from '@/components/landing/PageLayout';
import { ArabicTranslationNotice } from '@/components/landing/ArabicTranslationNotice';
import { MktHero, MktCard } from '@/components/landing/marketing';
import { pageSEO, SEO } from '@/components/common/SEO';
import { sanitizeHtml } from '@/lib/sanitize';
import { ShieldCheckIcon } from '@heroicons/react/24/outline';
import { isArabic, tx } from '@/i18n/tx';

export default function Privacy() {
  const { data: page } = usePublicPage('privacy');
  // The CMS copy is English only, so Arabic uses the translated page below.
  const hasCMSContent = !isArabic() && !!(page?.content && page.content.length > 0);

  const seoTitle = page?.meta_title || pageSEO.privacy.title;
  const seoDescription = page?.meta_description || pageSEO.privacy.description;

  return (
    <PageLayout>
      <SEO {...pageSEO.privacy} title={tx(seoTitle)} description={tx(seoDescription)} url="https://stratum-ai.com/privacy" />
      {/* Hero Section */}
      <MktHero
        badge={tx('Legal')}
        badgeIcon={ShieldCheckIcon}
        // Arabic puts these two words the other way round.
        title={isArabic() ? 'سياسة' : 'Privacy'}
        highlight={isArabic() ? 'الخصوصية' : 'Policy'}
        subtitle={tx('Last updated: January 15, 2026')}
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
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('1. Introduction')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('Stratum AI, Inc. ("Stratum AI," "we," "us," or "our") respects your privacy and is committed to protecting your personal data. This privacy policy explains how we collect, use, disclose, and safeguard your information when you use our services.')}
                  </p>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('2. Information We Collect')}</h2>
                  <h3 className="text-h3 text-foreground font-semibold mb-2 mt-4">
                    {tx('2.1 Information You Provide')}
                  </h3>
                  <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                    <li>{tx('Account registration information (name, email, company)')}</li>
                    <li>{tx('Payment and billing information')}</li>
                    <li>{tx('Communications with our support team')}</li>
                    <li>{tx('Survey responses and feedback')}</li>
                  </ul>
                  <h3 className="text-h3 text-foreground font-semibold mb-2 mt-4">
                    {tx('2.2 Information Collected Automatically')}
                  </h3>
                  <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                    <li>{tx('Device and browser information')}</li>
                    <li>{tx('IP address and location data')}</li>
                    <li>{tx('Usage data and analytics')}</li>
                    <li>{tx('Cookies and similar technologies')}</li>
                  </ul>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">
                    {tx('3. How We Use Your Information')}
                  </h2>
                  <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                    <li>{tx('Provide and maintain our services')}</li>
                    <li>{tx('Process transactions and send billing information')}</li>
                    <li>{tx('Send technical notices and security alerts')}</li>
                    <li>{tx('Respond to your comments and questions')}</li>
                    <li>{tx('Analyze usage patterns to improve our services')}</li>
                    <li>{tx('Detect and prevent fraud and abuse')}</li>
                  </ul>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('4. Data Sharing')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">{tx('We may share your information with:')}</p>
                  <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                    <li>{tx('Service providers who assist in our operations')}</li>
                    <li>{tx('Business partners with your consent')}</li>
                    <li>{tx('Legal authorities when required by law')}</li>
                    <li>{tx('Parties involved in a business transaction (merger, acquisition)')}</li>
                  </ul>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('5. Data Security')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('We implement industry-standard security measures to protect your data, including encryption at rest and in transit, access controls, and regular security audits. However, no method of transmission over the internet is 100% secure.')}
                  </p>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('6. Your Rights')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">{tx('Depending on your location, you may have the right to:')}</p>
                  <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                    <li>{tx('Access your personal data')}</li>
                    <li>{tx('Correct inaccurate data')}</li>
                    <li>{tx('Delete your data')}</li>
                    <li>{tx('Object to or restrict processing')}</li>
                    <li>{tx('Data portability')}</li>
                    <li>{tx('Withdraw consent')}</li>
                  </ul>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('7. International Transfers')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('Your data may be transferred to and processed in countries other than your own. We ensure appropriate safeguards are in place, including Standard Contractual Clauses approved by the European Commission.')}
                  </p>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('8. Data Retention')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('We retain your data for as long as your account is active or as needed to provide services. We may retain certain information as required by law or for legitimate business purposes.')}
                  </p>
                </section>

                <section>
                  <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('9. Contact Us')}</h2>
                  <p className="text-body text-muted-foreground leading-relaxed">
                    {tx('For questions about this privacy policy or our data practices, please contact our Data Protection Officer at:')}
                  </p>
                  <p className="mt-4 text-body text-muted-foreground leading-relaxed">
                    <strong className="text-foreground">{tx('Email:')}</strong> privacy@stratumai.app
                    <br />
                    <strong className="text-foreground">{tx('Address:')}</strong> {tx('548 Market Street, Suite 35000, San Francisco, CA 94104')}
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
