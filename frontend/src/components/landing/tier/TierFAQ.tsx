import { useState } from 'react';
import { ChevronDownIcon } from '@heroicons/react/24/outline';
import { ContextualHelp } from '@/components/guide/SmartTooltip';
import type { TierContent, TierFAQ as TierFAQType } from '@/config/tierLandingContent';
import { MktEyebrow } from '../marketing';
import { tx } from '@/i18n/tx';

// Technical terms with definitions for contextual help
const termDefinitions: Record<string, { definition: string; example?: string }> = {
  EMQ: {
    definition: 'Event Match Quality - a score from 0-100 measuring data reliability.',
    example: 'EMQ of 85 means 85% of events are being tracked accurately.',
  },
  ROAS: {
    definition: 'Return on Ad Spend - revenue generated per dollar spent on ads.',
    example: 'ROAS of 4.0 means $4 revenue for every $1 spent.',
  },
  CDP: {
    definition: 'Customer Data Platform - unified customer database for marketing.',
  },
  'Trust Gate': {
    definition: 'Safety checkpoint that validates data quality before automation.',
  },
  Autopilot: {
    definition: 'Automated actions that execute when signal health passes thresholds.',
  },
};

interface TierFAQProps {
  content: TierContent;
}

// Helper to render answer with contextual help for known terms
function renderAnswerWithTerms(answer: string): React.ReactNode {
  // Split by terms we want to highlight
  const terms = Object.keys(termDefinitions);
  const regex = new RegExp(`\\b(${terms.join('|')})\\b`, 'g');

  const parts = answer.split(regex);

  return parts.map((part, index) => {
    if (termDefinitions[part]) {
      const term = termDefinitions[part];
      return (
        <ContextualHelp
          key={index}
          term={part}
          definition={term.definition}
          example={term.example}
        />
      );
    }
    return part;
  });
}

function FAQItem({
  faq,
  isOpen,
  onToggle,
}: {
  faq: TierFAQType;
  isOpen: boolean;
  onToggle: () => void;
}) {

  return (
    <div className="border-b border-border last:border-0">
      <button
        className="w-full py-6 flex items-start justify-between gap-4 text-start group"
        onClick={onToggle}
        aria-expanded={isOpen}
      >
        <span className="text-foreground font-medium group-hover:text-primary transition-colors">
          {tx(faq.question)}
        </span>
        <span
          className={`flex-shrink-0 p-1 rounded-full ${isOpen ? `bg-primary` : 'bg-foreground/10'} transition-colors`}
        >
          <ChevronDownIcon
            className={`w-4 h-4 ${isOpen ? 'text-primary-foreground rotate-180' : 'text-muted-foreground'} transition-transform duration-200`}
          />
        </span>
      </button>
      <div
        className={`overflow-hidden transition-colors duration-300 ${
          isOpen ? 'max-h-96 pb-6' : 'max-h-0'
        }`}
      >
        <p className="text-muted-foreground leading-relaxed pe-12">{renderAnswerWithTerms(tx(faq.answer))}</p>
      </div>
    </div>
  );
}

export function TierFAQ({ content }: TierFAQProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const { faqs, name } = content;

  if (faqs.length === 0) return null;

  return (
    <section className="mkt-top">
      <div className="max-w-3xl mx-auto px-6">
        {/* Section Header */}
        <div className="mb-7">
          <MktEyebrow>{tx('FAQs')}</MktEyebrow>
          <h2 className="mkt-lg mb-4 mt-4">
            {tx('Questions about')}{' '}
            <span className="mkt-em">
              {name}
            </span>
            ?
          </h2>
          <p className="mkt-lead">
            {tx('Everything you need to know about the {{name}} plan.', { name })}
          </p>
        </div>

        {/* FAQ List */}
        <div className="bg-card rounded-2xl border border-border px-6">
          {faqs.map((faq, index) => (
            <FAQItem
              key={index}
              faq={faq}
              isOpen={openIndex === index}
              onToggle={() => setOpenIndex(openIndex === index ? null : index)}
            />
          ))}
        </div>

        {/* Contact CTA */}
        <div className="mt-12 text-center">
          <p className="text-muted-foreground mb-4">{tx('Still have questions? We\'re here to help.')}</p>
          <a
            href="/contact"
            className="inline-flex items-center gap-2 text-primary hover:underline"
          >
            {tx('Contact our team')}
            <ChevronDownIcon className="w-4 h-4 -rotate-90" />
          </a>
        </div>
      </div>
    </section>
  );
}
