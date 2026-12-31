/**
 * Every role tour step points at an element of the page the tour is about, as
 * that page first loads. A step whose element is missing is silently skipped.
 */
import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import '@/i18n';
import {
  dataTeamTour,
  mediaBuyerTour,
  portfolioTour,
  superAdminTour,
  tenantAdminTour,
  tenantNarrativeTour,
  type TourConfig,
} from './tours';

// Every query succeeds. Those not listed return no data yet.
vi.mock('@/api/hooks', async (original) => {
  const query = (data?: unknown) => ({ data, isLoading: false, isError: false, refetch: vi.fn() });
  const data: Record<string, unknown> = {
    useEmqScore: { score: 72, previousScore: 70, drivers: [] },
    useAutopilotState: { mode: 'normal' },
    useSignalHealth: { platform_rows: [], issues: ['Pixel events are late'], actions: [] },
    useTenantRecommendations: {
      recommendations: [{ type: 'fix_campaign', title: 'Fix', description: '', priority: 'high' }],
    },
  };
  const hooks = Object.keys(await original<object>()).filter((name) => name.startsWith('use'));
  return Object.fromEntries(
    hooks.map((name) => [name, () => (name === 'useEmqScores' ? [] : query(data[name]))])
  );
});
vi.mock('@/api/dashboard', () => ({
  useDashboardOverview: () => ({ data: undefined, isLoading: false }),
}));
vi.mock('@/api/autopilot', async (original) => ({
  ...(await original<object>()),
  useAutopilotActions: () => ({ data: undefined, isLoading: false, isError: false }),
}));
vi.mock('@/components/trust/TrustGatePanel', () => ({ TrustGatePanel: () => null }));
vi.mock('@/components/autopilot/EmergencyStop', () => ({ EmergencyStop: () => null }));

import Portfolio from '@/views/am/Portfolio';
import TenantNarrative from '@/views/am/TenantNarrative';
import ControlTower from '@/views/superadmin/ControlTower';
import Console from '@/views/tenant/Console';
import TenantOverview from '@/views/tenant/Overview';
import SignalHub from '@/views/tenant/SignalHub';

/** Each tour with the page it covers. */
const TOURS: [TourConfig, ReactElement][] = [
  [superAdminTour, <ControlTower key="p" />],
  [portfolioTour, <Portfolio key="p" />],
  [tenantNarrativeTour, <TenantNarrative key="p" />],
  [tenantAdminTour, <TenantOverview key="p" />],
  [mediaBuyerTour, <Console key="p" />],
  [dataTeamTour, <SignalHub key="p" />],
];

describe('role tours', () => {
  it.each(TOURS.map(([tour, page]) => [tour.id, tour, page] as const))(
    '%s finds every target on its page',
    (_id, tour, page) => {
      render(<MemoryRouter>{page}</MemoryRouter>);
      const missing = tour.steps
        .map((step) => step.target as string)
        .filter((target) => !document.querySelector(target));
      expect(missing).toEqual([]);
    }
  );
});
