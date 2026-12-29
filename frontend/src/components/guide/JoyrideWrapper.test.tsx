/** The tour's copy and controls follow the interface language. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import i18n from '@/i18n';
import { JoyrideProvider, useJoyride } from './JoyrideWrapper';

function Start() {
  const { startTour } = useJoyride();
  return <button onClick={() => startTour()}>start</button>;
}

describe('JoyrideProvider', () => {
  beforeEach(async () => {
    window.scrollTo = vi.fn();
    await i18n.changeLanguage('en');
  });

  it('switches a running tour to Arabic', async () => {
    render(
      <JoyrideProvider>
        <Start />
      </JoyrideProvider>
    );
    fireEvent.click(screen.getByText('start'));
    expect(await screen.findByText(/^Welcome to Stratum AI!/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next (step 1 of 4)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Skip tour' })).toBeInTheDocument();

    await act(() => i18n.changeLanguage('ar'));
    const dialog = await screen.findByRole('alertdialog');
    // Only the brand name stays in Latin script.
    expect(dialog.textContent?.replace('Stratum AI', '')).not.toMatch(/[A-Za-z]/);
    expect(screen.getByRole('button', { name: 'التالي (1 من 4)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'إغلاق' })).toBeInTheDocument();
  });
});
