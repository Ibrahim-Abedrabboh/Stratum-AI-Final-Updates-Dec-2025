import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import arabic from '@/i18n/locales/ar/ui.json';
import type { GlossaryPageContent } from '@/api/cms';
import marketingSeed from '../../../../../backend/scripts/data/marketing_seed.json';
import GlossaryPage from './Glossary';

vi.mock('@/api/cms', () => ({ usePageContent: () => ({ content: null }) }));
vi.mock('@/components/landing/PageLayout', () => ({
  PageLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock('@/components/landing/CTA', () => ({ CTA: () => null }));

const seeded = marketingSeed.find((page) => page.slug === 'glossary')
  ?.content_json as unknown as GlossaryPageContent;
const seededTerms = seeded.categories.flatMap((category) => category.terms);

// Terms that only the old static glossary page had.
const MOVED_TERMS = [
  'ARR',
  'MRR',
  'Churn Rate',
  'NRR',
  'ARPU',
  'CAC Payback Period',
  'Gross Margin',
  'CPC',
  'Engagement Rate',
  'Creative Lifecycle',
  'MQL',
  'SQL',
  'API',
  'Multi-Tenancy',
  'Row-Level Security (RLS)',
  'OAuth',
  'JWT',
  'Model Accuracy',
  'Precision',
  'Recall',
  'F1 Score',
  'AUC-ROC',
  'RMSE',
  'SHAP',
  'Anomaly Detection',
  'LTV Prediction',
  'Bayesian A/B Testing',
  'Identity Graph',
];

describe('GlossaryPage', () => {
  it('seeds every term moved from the old page', () => {
    expect(seededTerms.map((term) => term.term)).toEqual(expect.arrayContaining(MOVED_TERMS));
  });

  it('shows the same terms and definitions when the CMS has no copy', () => {
    render(
      <MemoryRouter>
        <GlossaryPage />
      </MemoryRouter>
    );

    const shown = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(shown.sort()).toEqual(seededTerms.map((term) => term.term).sort());
    for (const term of seededTerms) {
      expect(screen.getAllByText(term.definition).length).toBeGreaterThan(0);
    }
  });

  it('has Arabic copy for every category, term and definition', () => {
    const copy = [
      ...seeded.categories.map((category) => category.name),
      ...seededTerms.flatMap((term) => [term.term, term.definition]),
    ];
    // Setting names such as HEALTHY_THRESHOLD stay as they are in both languages.
    const isSettingName = (text: string) => /^[A-Z]+(_[A-Z]+)+$/.test(text);
    expect(copy.filter((text) => !(text in arabic) && !isSettingName(text))).toEqual([]);
  });
});
