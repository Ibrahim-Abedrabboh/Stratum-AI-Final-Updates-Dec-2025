/** The live CMS holds English copies of the articles; Arabic must not show them. */
import { render, screen } from '@testing-library/react';
import i18next from 'i18next';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import '@/i18n';
import { loadArabic, tx } from '@/i18n/tx';

vi.mock('@/api/cms', async (original) => ({
  ...(await original<object>()),
  usePublicPage: () => ({ data: { title: 'Signal Health', content: '<p>English CMS copy</p>' } }),
}));
vi.mock('@/components/landing/PageLayout', () => ({
  PageLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import DocArticlePage from './DocArticlePage';

const open = () =>
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={['/docs/signal-health']}>
        <Routes>
          <Route path="/docs/*" element={<DocArticlePage />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>
  );

beforeAll(async () => {
  window.scrollTo = vi.fn();
  await loadArabic();
});
afterEach(() => i18next.changeLanguage('en'));

it('shows the CMS copy in English', async () => {
  await i18next.changeLanguage('en');
  open();
  expect(screen.getByText('English CMS copy')).toBeInTheDocument();
});

it('shows the translated article in Arabic, not the English CMS copy', async () => {
  await i18next.changeLanguage('ar');
  open();
  expect(screen.queryByText('English CMS copy')).not.toBeInTheDocument();
  expect(screen.getByText(tx('How the bands map to action'))).toHaveTextContent(/[\u0600-\u06ff]/);
});
