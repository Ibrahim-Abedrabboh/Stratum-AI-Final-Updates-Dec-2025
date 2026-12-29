/**
 * FocusPane renders one sub-view per focus key, from the data it is given.
 * It must show an empty or error state, never sample figures, without data.
 */

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@/i18n';

const api = vi.hoisted(() => ({
  user: { tenant_id: 1 } as { tenant_id: number; role?: string },
  confirm: vi.fn(() => Promise.resolve()),
  dismiss: vi.fn(() => Promise.resolve()),
  dailyKpis: { data: [] as unknown, isLoading: false, isError: false },
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: api.user, isAuthenticated: true }),
}));
vi.mock('@/components/auth/ProtectedRoute', () => ({
  meetsRoleRequirement: (role: string, required: string) =>
    ['viewer', 'manager', 'admin'].indexOf(role) >= ['viewer', 'manager', 'admin'].indexOf(required),
}));
vi.mock('@/api/autopilot', () => ({
  useConfirmAction: () => ({ mutateAsync: api.confirm, isPending: false }),
  useDismissAction: () => ({ mutateAsync: api.dismiss, isPending: false }),
}));
vi.mock('@/api/pacing', () => ({ useDailyKPIs: () => api.dailyKpis }));

import { FocusPane } from './FocusPane';
import type { FocusKey, TrustHoldRow } from './types';

beforeAll(() => {
  if (!('ResizeObserver' in globalThis)) {
    class ResizeObserverMock {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    }
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverMock }).ResizeObserver =
      ResizeObserverMock;
  }
});

beforeEach(() => {
  api.user = { tenant_id: 1 };
  api.confirm.mockClear();
  api.dismiss.mockClear();
  api.dailyKpis = { data: [], isLoading: false, isError: false };
});

const hold: TrustHoldRow = {
  id: 'act-9',
  campaign: 'Real campaign',
  platform: 'meta',
  reason: 'Budget cap exceeded',
  heldAt: '2026-12-20T10:00:00Z',
  action: 'budget_increase',
  canConfirm: true,
};

/** Figures and names from the sample data this pane used to show. */
const SAMPLE = /Summer Sale|Brand EU|Cart Abandoners|Q2 EU|Q2 US|\b71\b|−?-12\b|8,420|14,200|TikTok/;

describe('FocusPane without data', () => {
  const keys: FocusKey[] = [
    'trust-holds',
    'signal-drops',
    'pacing-breaches',
    'autopilot-pending',
    'all-clear',
  ];
  it.each(keys)('shows no sample figures for %s', (focus) => {
    const { container } = render(<FocusPane focus={focus} />);
    expect(container.textContent).not.toMatch(SAMPLE);
  });

  it('says so when there are no holds, breaches or signal data', () => {
    const { rerender } = render(<FocusPane focus="trust-holds" />);
    expect(screen.getByText('No actions are being held.')).toBeInTheDocument();
    rerender(<FocusPane focus="pacing-breaches" />);
    expect(screen.getByText('No targets are off plan.')).toBeInTheDocument();
    rerender(<FocusPane focus="signal-drops" />);
    expect(screen.getByText(/No signal data yet/)).toBeInTheDocument();
    expect(screen.queryByText(/EMQ score/i)).not.toBeInTheDocument();
  });

  it('shows an error, not an empty list, when a request failed', () => {
    const { rerender } = render(<FocusPane focus="trust-holds" trustHoldsError="Holds failed" />);
    expect(screen.getByText('Holds failed')).toBeInTheDocument();
    rerender(<FocusPane focus="pacing-breaches" pacingError="Pacing failed" />);
    expect(screen.getByText('Pacing failed')).toBeInTheDocument();
  });

  it('shows an empty revenue chart when there are no daily results', () => {
    render(<FocusPane focus="all-clear" nominal />);
    expect(screen.getByText('No daily results in the last 30 days.')).toBeInTheDocument();
  });

  it('does not claim the system is healthy when that is not confirmed', () => {
    render(<FocusPane focus="all-clear" />);
    expect(screen.queryByText('System nominal')).not.toBeInTheDocument();
    expect(screen.getByText('No open alerts')).toBeInTheDocument();
  });
});

describe('FocusPane with real data', () => {
  it('lists held actions and confirms them through the override endpoint', async () => {
    render(<FocusPane focus="trust-holds" trustHolds={[hold]} />);
    expect(screen.getByText('Real campaign')).toBeInTheDocument();
    expect(screen.getByText('Budget cap exceeded')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Review: Real campaign' }));
    expect(api.confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Override and run' }));
    await waitFor(() => expect(api.confirm).toHaveBeenCalledWith({ actionId: 'act-9' }));
  });

  it('offers no override for a hold the backend cannot confirm', () => {
    render(<FocusPane focus="trust-holds" trustHolds={[{ ...hold, canConfirm: false }]} />);
    expect(screen.queryByRole('button', { name: /Review/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Dismiss/ })).toBeInTheDocument();
  });

  it('hides actions the role cannot take', () => {
    api.user = { tenant_id: 1, role: 'manager' };
    const { rerender } = render(<FocusPane focus="trust-holds" trustHolds={[hold]} />);
    expect(screen.queryByRole('button', { name: /Review/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Dismiss/ })).toBeInTheDocument();
    api.user = { tenant_id: 1, role: 'viewer' };
    rerender(<FocusPane focus="trust-holds" trustHolds={[{ ...hold }]} />);
    expect(screen.queryByRole('button', { name: /Dismiss/ })).not.toBeInTheDocument();
  });

  it('shows measured signal values and does not claim a drop when healthy', () => {
    render(
      <FocusPane
        focus="signal-drops"
        signal={{
          status: 'ok',
          emqScore: 93,
          eventLossPct: null,
          affectedPlatforms: [],
          issues: [],
        }}
      />
    );
    expect(screen.getByText('Signal drops')).toBeInTheDocument();
    expect(screen.getByText('93')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByText(/below the trust gate threshold/)).not.toBeInTheDocument();
  });

  it('lists targets that are off plan', () => {
    render(
      <FocusPane
        focus="pacing-breaches"
        pacingBreaches={[
          {
            id: 't',
            target: 'December spend',
            metric: 'spend',
            actual: 3000,
            targetValue: 10000,
            pacingPct: 50.4,
            daysRemaining: 11,
          },
        ]}
      />
    );
    expect(screen.getByText('December spend')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
  });

  it('shows a dash for a decision with no trust score', () => {
    render(
      <FocusPane
        focus="autopilot-pending"
        autopilotPending={[
          {
            id: 'x',
            time: '10:00',
            campaign: 'Real campaign',
            action: 'pause',
            result: 'pending',
            trust: null,
            acceptedBy: null,
          },
        ]}
      />
    );
    expect(screen.getByText('Real campaign')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('says the system is nominal once that is confirmed', () => {
    render(<FocusPane focus="all-clear" nominal />);
    expect(screen.getByText('System nominal')).toBeInTheDocument();
  });
});
