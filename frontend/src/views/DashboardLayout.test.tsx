/**
 * DashboardLayout Tests
 *
 * The general tour points at elements of this layout. A step whose element is
 * missing or hidden is silently skipped, so each target must exist for every
 * role, and the navigation must be on screen while the tour points at it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { AppRole } from '@/components/auth/ProtectedRoute';
import { generalTour } from '@/components/guide/tours';
import i18n from '@/i18n';

const session = vi.hoisted(() => ({ role: 'admin' }));
const none = vi.hoisted(() => () => null);

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { name: 'Test User', email: 'user@example.test', role: session.role, tenant_id: 1 },
    logout: vi.fn(),
  }),
}));
vi.mock('@/api/notifications', () => ({ useNotificationCount: () => ({ data: undefined }) }));

// Parts of the shell that fetch data and hold no tour target.
vi.mock('@/components/ui/command-palette', () => ({ CommandPalette: none }));
vi.mock('@/components/demo/DemoBanner', () => ({ DemoBanner: none }));
vi.mock('@/components/billing/TrialBanner', () => ({ TrialBanner: none }));
vi.mock('@/components/notifications/NotificationCenter', () => ({ NotificationCenter: none }));
vi.mock('@/components/onboarding/OnboardingChecklist', () => ({ OnboardingChecklist: none }));
vi.mock('@/components/onboarding', () => ({ OnboardingChat: none, OnboardingChatButton: none }));
vi.mock('@/components/ui/TrustGateIndicator', () => ({ TrustGateIndicator: none }));
vi.mock('@/components/feedback/FeedbackWidget', () => ({ FeedbackWidget: none }));
vi.mock('@/components/dashboard/CopilotChat', () => ({ CopilotChat: none }));
vi.mock('@/components/client/ClientContextSwitcher', () => ({ default: none }));
vi.mock('@/components/tenant/TenantSwitcher', () => ({ default: none }));
vi.mock('@/components/primitives/theme/ThemeToggle', () => ({ ThemeToggle: none }));

import { JoyrideProvider } from '@/components/guide/JoyrideWrapper';
import DashboardLayout from './DashboardLayout';

const ROLES: AppRole[] = ['superadmin', 'admin', 'manager', 'analyst', 'viewer'];
const targets = generalTour.steps.map((step) => step.target as string);

const renderLayout = () =>
  render(
    <MemoryRouter initialEntries={['/dashboard/campaigns']}>
      <JoyrideProvider>
        <DashboardLayout />
      </JoyrideProvider>
    </MemoryRouter>
  );

const drawer = () => screen.getByLabelText('Primary navigation');
const button = (key: string) =>
  screen.findByRole('button', { name: (label) => label.startsWith(i18n.t(key)) });

describe('DashboardLayout tour targets', () => {
  beforeEach(async () => {
    session.role = 'admin';
    localStorage.clear();
    window.scrollTo = vi.fn();
    await i18n.changeLanguage('en');
  });

  it.each(ROLES)('has exactly one element per general tour step for %s', (role) => {
    session.role = role;
    renderLayout();
    const counts = targets.map((target) => [target, document.querySelectorAll(target).length]);
    expect(counts).toEqual(targets.map((target) => [target, 1]));
  });

  it('shows the navigation while the tour points at it, and hides it again after', async () => {
    // The user collapsed the group that holds Overview, and the drawer is closed.
    localStorage.setItem('stratum-sidebar-groups', JSON.stringify({ operate: true }));
    session.role = 'viewer';
    render(
      <MemoryRouter initialEntries={['/dashboard/settings']}>
        <JoyrideProvider>
          <DashboardLayout />
        </JoyrideProvider>
      </MemoryRouter>
    );
    const overview = () => document.querySelector('[data-tour="overview"]');
    expect(overview()).not.toBeVisible();
    expect(drawer()).toHaveClass('-translate-x-full');

    fireEvent.click(screen.getByLabelText('Learning Hub'));
    fireEvent.click(await button('learningHub.restartTour'));

    fireEvent.click(await button('tours.controls.next'));
    await screen.findByText(i18n.t('tours.general.steps.sidebar'));
    expect(drawer()).toHaveClass('translate-x-0');

    fireEvent.click(await button('tours.controls.next'));
    await screen.findByText(i18n.t('tours.general.steps.overview'));
    expect(overview()).toBeVisible();

    fireEvent.click(await button('tours.controls.next'));
    await screen.findByText(i18n.t('tours.general.steps.settings'));
    expect(drawer()).toHaveClass('-translate-x-full');
    expect(overview()).not.toBeVisible();

    await act(async () => fireEvent.click(await button('tours.controls.last')));
    expect(localStorage.getItem('stratum_tour_general-tour_completed')).toBe('true');
  });
});
