/**
 * Data Processing Agreement Page
 */

import { usePublicPage } from '@/api/cms';
import { PageLayout } from '@/components/landing/PageLayout';
import { ArabicTranslationNotice } from '@/components/landing/ArabicTranslationNotice';
import { MktHero, MktCard, MktPrimaryButton, MktSecondaryButton } from '@/components/landing/marketing';
import { pageSEO, SEO } from '@/components/common/SEO';
import { sanitizeHtml } from '@/lib/sanitize';
import { DocumentCheckIcon } from '@heroicons/react/24/outline';
import { isArabic, tx } from '@/i18n/tx';

export default function DPA() {
  const { data: page } = usePublicPage('dpa');
  // The CMS copy is English only, so Arabic uses the translated page below.
  const hasCMSContent = !isArabic() && !!(page?.content && page.content.length > 0);

  const seoTitle = page?.meta_title || pageSEO.dpa.title;
  const seoDescription = page?.meta_description || pageSEO.dpa.description;

  return (
    <PageLayout>
      <SEO {...pageSEO.dpa} title={tx(seoTitle)} description={tx(seoDescription)} url="https://stratum-ai.com/dpa" />
      {/* Hero Section */}
      <MktHero
        badge={tx('Legal')}
        badgeIcon={DocumentCheckIcon}
        title={tx('Data Processing')}
        highlight={tx('Agreement')}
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
        <>
          <section className="pb-12 px-6">
            <div className="max-w-4xl mx-auto">
              <MktCard className="p-8 md:p-10">
                <div className="space-y-8">
                  <ArabicTranslationNotice />
                  <section>
                    <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('1. Introduction')}</h2>
                    <p className="text-body text-muted-foreground leading-relaxed">
                      {tx('This Data Processing Agreement ("DPA") forms part of the Terms of Service between Stratum AI, Inc. ("Processor") and the Customer ("Controller") and governs the processing of personal data by Processor on behalf of Controller.')}
                    </p>
                  </section>

                  <section>
                    <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('2. Definitions')}</h2>
                    <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                      <li>
                        <strong className="text-foreground">{tx('"Personal Data"')}</strong> {tx('means any information relating to an identified or identifiable natural person.')}
                      </li>
                      <li>
                        <strong className="text-foreground">{tx('"Processing"')}</strong> {tx('means any operation performed on Personal Data.')}
                      </li>
                      <li>
                        <strong className="text-foreground">{tx('"Data Subject"')}</strong> {tx('means the individual to whom Personal Data relates.')}
                      </li>
                      <li>
                        <strong className="text-foreground">{tx('"Sub-processor"')}</strong> {tx('means any third party engaged by Processor to process Personal Data.')}
                      </li>
                    </ul>
                  </section>

                  <section>
                    <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('3. Scope of Processing')}</h2>
                    <h3 className="text-h3 text-foreground font-semibold mb-2 mt-4">{tx('3.1 Subject Matter')}</h3>
                    <p className="text-body text-muted-foreground leading-relaxed">
                      {tx('Processor processes Personal Data to provide the services described in the Terms of Service, including customer data platform, audience synchronization, and marketing automation.')}
                    </p>
                    <h3 className="text-h3 text-foreground font-semibold mb-2 mt-4">
                      {tx('3.2 Categories of Data')}
                    </h3>
                    <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                      <li>{tx('Contact information (name, email, phone)')}</li>
                      <li>{tx('Identifiers (customer IDs, device IDs)')}</li>
                      <li>{tx('Behavioral data (events, page views, purchases)')}</li>
                      <li>{tx('Marketing data (campaign interactions, conversions)')}</li>
                    </ul>
                    <h3 className="text-h3 text-foreground font-semibold mb-2 mt-4">
                      {tx('3.3 Categories of Data Subjects')}
                    </h3>
                    <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                      <li>{tx('Controller\'s customers and prospects')}</li>
                      <li>{tx('Controller\'s website visitors')}</li>
                      <li>{tx('Controller\'s employees (if applicable)')}</li>
                    </ul>
                  </section>

                  <section>
                    <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('4. Processor Obligations')}</h2>
                    <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                      <li>{tx('Process Personal Data only on documented instructions from Controller')}</li>
                      <li>{tx('Ensure personnel are bound by confidentiality obligations')}</li>
                      <li>{tx('Implement appropriate technical and organizational security measures')}</li>
                      <li>{tx('Assist Controller with Data Subject requests')}</li>
                      <li>{tx('Assist Controller with security incident notifications')}</li>
                      <li>{tx('Delete or return Personal Data upon termination')}</li>
                      <li>{tx('Make available information necessary for compliance audits')}</li>
                    </ul>
                  </section>

                  <section>
                    <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('5. Sub-processors')}</h2>
                    <p className="text-body text-muted-foreground leading-relaxed">
                      {tx('Controller provides general authorization for Processor to engage Sub-processors. Processor maintains a list of current Sub-processors at stratum.ai/legal/subprocessors. Processor will notify Controller of any new Sub-processors 30 days in advance.')}
                    </p>
                  </section>

                  <section>
                    <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('6. International Transfers')}</h2>
                    <p className="text-body text-muted-foreground leading-relaxed">
                      {tx('For transfers of Personal Data outside the EEA, Processor ensures appropriate safeguards through:')}
                    </p>
                    <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                      <li>{tx('Standard Contractual Clauses (SCCs)')}</li>
                      <li>{tx('Data Privacy Framework certification (where applicable)')}</li>
                      <li>{tx('Other lawful transfer mechanisms')}</li>
                    </ul>
                  </section>

                  <section>
                    <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('7. Security Measures')}</h2>
                    <p className="text-body text-muted-foreground leading-relaxed">
                      {tx('Processor implements the following security measures:')}
                    </p>
                    <ul className="list-disc ps-6 space-y-2 text-body text-muted-foreground">
                      <li>{tx('Encryption of data at rest and in transit')}</li>
                      <li>{tx('Access controls and authentication')}</li>
                      <li>{tx('Regular security testing and audits')}</li>
                      <li>{tx('Incident response procedures')}</li>
                      <li>{tx('Employee security training')}</li>
                      <li>{tx('Physical security of data centers')}</li>
                    </ul>
                  </section>

                  <section>
                    <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('8. Data Subject Rights')}</h2>
                    <p className="text-body text-muted-foreground leading-relaxed">
                      {tx('Processor will assist Controller in responding to Data Subject requests for access, rectification, erasure, restriction, portability, and objection, taking into account the nature of the processing.')}
                    </p>
                  </section>

                  <section>
                    <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('9. Data Breach Notification')}</h2>
                    <p className="text-body text-muted-foreground leading-relaxed">
                      {tx('Processor will notify Controller without undue delay, and in any event within 48 hours, after becoming aware of a Personal Data breach. Notification will include the nature of the breach, categories of data affected, and recommended mitigation measures.')}
                    </p>
                  </section>

                  <section>
                    <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('10. Audit Rights')}</h2>
                    <p className="text-body text-muted-foreground leading-relaxed">
                      {tx('Controller may audit Processor\'s compliance with this DPA once per year with reasonable notice. Processor will provide SOC 2 Type II reports and other compliance documentation upon request.')}
                    </p>
                  </section>

                  <section>
                    <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('11. Term and Termination')}</h2>
                    <p className="text-body text-muted-foreground leading-relaxed">
                      {tx('This DPA remains in effect for the duration of the Terms of Service. Upon termination, Processor will delete all Personal Data within 90 days unless retention is required by law.')}
                    </p>
                  </section>

                  <section>
                    <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('12. Contact')}</h2>
                    <p className="text-body text-muted-foreground leading-relaxed">
                      {tx('For questions about this DPA, please contact our Data Protection Officer at:')}
                    </p>
                    <p className="mt-4 text-body text-muted-foreground leading-relaxed">
                      <strong className="text-foreground">{tx('Email:')}</strong> dpo@stratumai.app
                      <br />
                      <strong className="text-foreground">{tx('Address:')}</strong> {tx('548 Market Street, Suite 35000, San Francisco, CA 94104')}
                    </p>
                  </section>
                </div>
              </MktCard>
            </div>
          </section>

          {/* Download CTA */}
          <section className="py-12 pb-24 px-6">
            <div className="max-w-4xl mx-auto text-center">
              <MktCard className="p-8 md:p-12">
                <h2 className="text-h2 text-foreground font-semibold mb-4">{tx('Need a Signed Copy?')}</h2>
                <p className="text-body text-muted-foreground leading-relaxed mb-6">
                  {tx('Request a pre-signed DPA for your records or contact us for a custom agreement.')}
                </p>
                <div className="flex flex-col sm:flex-row gap-4 justify-center">
                  <MktPrimaryButton label={tx('Download DPA (PDF)')} href="/dpa" />
                  <MktSecondaryButton label={tx('Contact Legal Team')} href="/contact" />
                </div>
              </MktCard>
            </div>
          </section>
        </>
      )}
    </PageLayout>
  );
}
