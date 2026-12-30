/**
 * Contact Page — landing-themed (ink + ember).
 * Contact form and information - submits to CMS API.
 */

import { useState } from 'react';
import { PageLayout } from '@/components/landing/PageLayout';
import { MktHero, MktCard } from '@/components/landing/marketing';
import { pageSEO, SEO } from '@/components/common/SEO';
import {
  ChatBubbleLeftRightIcon,
  CheckCircleIcon,
  EnvelopeIcon,
  ExclamationCircleIcon,
  MapPinIcon,
} from '@heroicons/react/24/outline';
import { useSubmitContact } from '@/api/cms';
import { tx } from '@/i18n/tx';

const inputClass =
  'w-full px-4 py-3 rounded-xl bg-card border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-secondary focus:ring-2 focus:ring-secondary/30 transition-colors';

export default function Contact() {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    company: '',
    subject: '',
    message: '',
  });
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitContact = useSubmitContact();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    try {
      await submitContact.mutateAsync(formData);
      setSubmitted(true);
      setFormData({
        name: '',
        email: '',
        company: '',
        subject: '',
        message: '',
      });
    } catch (err) {
      setError(tx('Failed to submit your message. Please try again.'));
    }
  };

  if (submitted) {
    return (
      <PageLayout>
        <div className="py-32 px-6">
          <div className="max-w-xl mx-auto text-center">
            <div className="w-20 h-20 rounded-full mx-auto mb-6 flex items-center justify-center bg-success/10 border border-success/20">
              <CheckCircleIcon className="w-10 h-10 text-success" />
            </div>
            <h1 className="text-display-xs md:text-display-sm text-foreground mb-4">{tx('Message sent!')}</h1>
            <p className="text-body text-muted-foreground mb-8">
              {tx('Thank you for reaching out. We\'ll get back to you as soon as possible.')}
            </p>
            <button
              onClick={() => setSubmitted(false)}
              className="bg-stratum-500 text-primary-foreground font-semibold rounded-full px-7 py-3.5 hover:brightness-110 hover:shadow-glow transition-all"
            >
              {tx('Send Another Message')}
            </button>
          </div>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout>
      <SEO {...pageSEO.contact} url="https://stratum-ai.com/contact" />

      <MktHero
        badge={tx('Contact Us')}
        badgeIcon={ChatBubbleLeftRightIcon}
        title={tx('Get in')}
        highlight={tx('touch')}
        subtitle={tx('Have questions? We\'d love to hear from you. Send us a message and we\'ll respond as soon as possible.')}
      />

      {/* Contact Info + Form */}
      <section className="pb-24 lg:pb-28">
        <div className="max-w-7xl mx-auto px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Contact Info */}
            <div className="space-y-6">
              <MktCard className="p-6">
                <EnvelopeIcon className="w-8 h-8 mb-4 text-secondary" />
                <h3 className="text-h3 text-foreground font-semibold mb-2">{tx('Email Us')}</h3>
                <p className="text-body text-muted-foreground">
                  <a href="mailto:hello@stratumai.app" className="hover:text-foreground transition-colors">
                    hello@stratumai.app
                  </a>
                </p>
                <p className="text-meta uppercase text-muted-foreground mt-2">{tx('For sales inquiries')}</p>
                <p className="text-body text-muted-foreground">
                  <a href="mailto:sales@stratumai.app" className="hover:text-foreground transition-colors">
                    sales@stratumai.app
                  </a>
                </p>
              </MktCard>

              <MktCard className="p-6">
                <MapPinIcon className="w-8 h-8 mb-4 text-secondary" />
                <h3 className="text-h3 text-foreground font-semibold mb-2">{tx('Headquarters')}</h3>
                <p className="text-body text-muted-foreground">
                  {tx('548 Market Street')}
                  <br />
                  {tx('Suite 35000')}
                  <br />
                  {tx('San Francisco, CA 94104')}
                </p>
              </MktCard>

              <MktCard className="p-6">
                <ChatBubbleLeftRightIcon className="w-8 h-8 mb-4 text-secondary" />
                <h3 className="text-h3 text-foreground font-semibold mb-2">{tx('Support')}</h3>
                <p className="text-body text-muted-foreground">
                  {tx('For existing customers, visit our')}{' '}
                  <a href="/help" className="text-secondary hover:underline">
                    {tx('Help Center')}
                  </a>{' '}
                  {tx('or email')}{' '}
                  <a href="mailto:support@stratumai.app" className="text-secondary hover:underline">
                    support@stratumai.app
                  </a>
                </p>
              </MktCard>
            </div>

            {/* Contact Form */}
            <div className="lg:col-span-2">
              <MktCard className="p-8">
                <form onSubmit={handleSubmit}>
                  <h2 className="text-h1 text-foreground font-semibold mb-6">{tx('Send us a Message')}</h2>

                  {error && (
                    <div className="flex items-center gap-3 p-4 rounded-xl mb-6 bg-destructive/10 border border-destructive/30">
                      <ExclamationCircleIcon className="w-5 h-5 text-destructive flex-shrink-0" />
                      <p className="text-body text-destructive">{tx(error)}</p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                    <div>
                      <label className="text-meta uppercase text-muted-foreground mb-2 block">{tx('Name')}</label>
                      <input
                        type="text"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className={inputClass}
                        placeholder={tx('Your name')}
                        required
                      />
                    </div>
                    <div>
                      <label className="text-meta uppercase text-muted-foreground mb-2 block">{tx('Email')}</label>
                      <input
                        type="email"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className={inputClass}
                        placeholder="your@email.com"
                        required
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                    <div>
                      <label className="text-meta uppercase text-muted-foreground mb-2 block">{tx('Company')}</label>
                      <input
                        type="text"
                        value={formData.company}
                        onChange={(e) => setFormData({ ...formData, company: e.target.value })}
                        className={inputClass}
                        placeholder={tx('Your company')}
                      />
                    </div>
                    <div>
                      <label className="text-meta uppercase text-muted-foreground mb-2 block">{tx('Subject')}</label>
                      <select
                        value={formData.subject}
                        onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                        className={inputClass}
                        required
                      >
                        <option value="">{tx('Select a topic')}</option>
                        <option value="sales">{tx('Sales Inquiry')}</option>
                        <option value="support">{tx('Support')}</option>
                        <option value="partnership">{tx('Partnership')}</option>
                        <option value="press">{tx('Press')}</option>
                        <option value="other">{tx('Other')}</option>
                      </select>
                    </div>
                  </div>
                  <div className="mb-6">
                    <label className="text-meta uppercase text-muted-foreground mb-2 block">{tx('Message')}</label>
                    <textarea
                      value={formData.message}
                      onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                      className={`${inputClass} min-h-[9.375rem]`}
                      placeholder={tx('How can we help you?')}
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitContact.isPending}
                    className="w-full bg-stratum-500 text-primary-foreground font-semibold rounded-full px-7 py-3.5 hover:brightness-110 hover:shadow-glow transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submitContact.isPending ? tx('Sending...') : tx('Send Message')}
                  </button>
                </form>
              </MktCard>
            </div>
          </div>
        </div>
      </section>
    </PageLayout>
  );
}
