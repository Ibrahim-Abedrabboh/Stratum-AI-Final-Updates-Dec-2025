import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AutopilotPanel } from './AutopilotPanel';

/**
 * B-071: the backend now refuses autopilot approvals below manager and
 * soft-block overrides below admin. The panel must not offer those buttons to
 * roles that will be refused, and must show an error when a request fails.
 */

// Mock autopilot API
const mockRefetch = vi.fn();
const mockApproveMutate = vi.fn();
const mockConfirmMutate = vi.fn();
const mockDismissMutate = vi.fn();
const mockApproveAllMutate = vi.fn();

vi.mock('@/api/autopilot', () => ({
  useAutopilotStatus: vi.fn(),
  useAutopilotActions: vi.fn(),
  useApproveAction: vi.fn(),
  useConfirmAction: vi.fn(),
  useDismissAction: vi.fn(),
  useApproveAllActions: vi.fn(),
  getActionTypeLabel: (type: string) => {
    const labels: Record<string, string> = {
      pause_campaign: 'Pause Campaign',
      increase_budget: 'Increase Budget',
      decrease_budget: 'Decrease Budget',
    };
    return labels[type] || type;
  },
  getActionStatusLabel: (status: string) => {
    const labels: Record<string, string> = {
      queued: 'Queued',
      pending_approval: 'Needs Confirmation',
      approved: 'Approved',
      applied: 'Applied',
      failed: 'Failed',
      dismissed: 'Dismissed',
    };
    return labels[status] || status;
  },
  getPlatformIcon: (platform: string) => {
    const icons: Record<string, string> = { meta: 'M', google: 'G' };
    return icons[platform] || '?';
  },
}));

vi.mock('@/contexts/AuthContext', () => ({
  useOptionalAuth: vi.fn(),
}));

vi.mock('@/stores/featureFlagsStore', () => ({
  useAutopilotLevel: vi.fn(),
}));

import {
  useAutopilotStatus,
  useAutopilotActions,
  useApproveAction,
  useConfirmAction,
  useDismissAction,
  useApproveAllActions,
} from '@/api/autopilot';
import { useAutopilotLevel } from '@/stores/featureFlagsStore';
import { useOptionalAuth } from '@/contexts/AuthContext';

const mockUseAutopilotStatus = useAutopilotStatus as ReturnType<typeof vi.fn>;
const mockUseAutopilotActions = useAutopilotActions as ReturnType<typeof vi.fn>;
const mockUseApproveAction = useApproveAction as ReturnType<typeof vi.fn>;
const mockUseConfirmAction = useConfirmAction as ReturnType<typeof vi.fn>;
const mockUseDismissAction = useDismissAction as ReturnType<typeof vi.fn>;
const mockUseApproveAllActions = useApproveAllActions as ReturnType<typeof vi.fn>;
const mockUseAutopilotLevel = useAutopilotLevel as ReturnType<typeof vi.fn>;

const sampleActions = [
  {
    id: 'act-1',
    action_type: 'increase_budget',
    entity_type: 'campaign',
    entity_id: 'camp-1',
    entity_name: 'Summer Sale Campaign',
    platform: 'meta',
    status: 'queued' as const,
    action_json: { new_budget: 500, old_budget: 300 },
    created_at: '2025-12-15T10:00:00Z',
    approved_at: null,
    applied_at: null,
    error: null,
    requires_confirmation: false,
    confirmation_token: null,
  },
  {
    id: 'act-2',
    action_type: 'pause_campaign',
    entity_type: 'campaign',
    entity_id: 'camp-2',
    entity_name: 'Low ROAS Campaign',
    platform: 'google',
    status: 'applied' as const,
    action_json: {},
    created_at: '2025-12-14T08:00:00Z',
    approved_at: '2025-12-14T09:00:00Z',
    applied_at: '2025-12-14T09:05:00Z',
    error: null,
    requires_confirmation: false,
    confirmation_token: null,
  },
];

function setupMocks(overrides: {
  level?: number;
  status?: any;
  actions?: any[];
  statusLoading?: boolean;
  actionsLoading?: boolean;
} = {}) {
  const {
    level = 1,
    status = {
      autopilot_level: 1,
      autopilot_level_name: 'Guarded',
      pending_actions: 1,
      caps: { max_daily_budget_change: 500, max_budget_pct_change: 20, max_actions_per_day: 10 },
    },
    actions = sampleActions,
    statusLoading = false,
    actionsLoading = false,
  } = overrides;

  mockUseAutopilotLevel.mockReturnValue(level);
  mockUseAutopilotStatus.mockReturnValue({
    data: status,
    isLoading: statusLoading,
  });
  mockUseAutopilotActions.mockReturnValue({
    data: { actions },
    isLoading: actionsLoading,
    refetch: mockRefetch,
  });
  mockUseApproveAction.mockReturnValue({ mutate: mockApproveMutate, isPending: false });
  mockUseConfirmAction.mockReturnValue({ mutate: mockConfirmMutate, isPending: false });
  mockUseDismissAction.mockReturnValue({ mutate: mockDismissMutate, isPending: false });
  mockUseApproveAllActions.mockReturnValue({ mutate: mockApproveAllMutate, isPending: false });
}

const mockUseOptionalAuth = useOptionalAuth as ReturnType<typeof vi.fn>;

const softBlocked = {
  ...sampleActions[0],
  id: 'act-3',
  status: 'pending_approval' as const,
  requires_confirmation: true,
  confirmation_token: 'tok',
};

function asRole(role: string) {
  mockUseOptionalAuth.mockReturnValue({ user: { role } });
}

describe('AutopilotPanel role gating', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(['viewer', 'analyst'])('hides approve, dismiss and approve-all for %s', (role) => {
    asRole(role);
    setupMocks({ actions: [...sampleActions, softBlocked] });
    render(<AutopilotPanel tenantId={1} />);

    expect(screen.queryByRole('button', { name: /^approve action/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^dismiss (action|soft-blocked)/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /approve all/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /confirm and execute/i })).toBeNull();
    expect(screen.getByText(/requires the manager role/i)).toBeInTheDocument();
  });

  it('lets a manager approve and dismiss but not override a soft block', () => {
    asRole('manager');
    setupMocks({ actions: [...sampleActions, softBlocked] });
    render(<AutopilotPanel tenantId={1} />);

    expect(screen.getAllByRole('button', { name: /^approve action/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /approve all/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirm and execute/i })).toBeNull();
  });

  it('lets an admin override a soft block', () => {
    asRole('admin');
    setupMocks({ actions: [softBlocked] });
    render(<AutopilotPanel tenantId={1} />);

    expect(screen.getByRole('button', { name: /confirm and execute/i })).toBeInTheDocument();
  });

  it('shows a refused request instead of failing silently', () => {
    asRole('manager');
    setupMocks();
    mockUseApproveAction.mockReturnValue({
      mutate: mockApproveMutate,
      isPending: false,
      isError: true,
      error: {
        isAxiosError: true,
        response: { status: 403, data: { detail: 'Role not authorized' } },
      },
    });
    render(<AutopilotPanel tenantId={1} />);

    expect(screen.getByRole('alert', { name: /action failed/i })).toHaveTextContent(
      /permission/i
    );
  });
});
