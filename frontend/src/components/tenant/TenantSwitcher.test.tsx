/**
 * Switching workspace must end the refresh token it replaces.
 *
 * /auth/switch-tenant issues a new refresh token; the switcher used to
 * overwrite the old one in sessionStorage without telling the server, so the
 * old token stayed usable for up to 7 days (and survived a later logout).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const { mockGet, mockPost } = vi.hoisted(() => ({ mockGet: vi.fn(), mockPost: vi.fn() }));

const { mockBegin, mockEnd } = vi.hoisted(() => ({ mockBegin: vi.fn(), mockEnd: vi.fn() }));

vi.mock('@/api/client', () => ({
  default: { get: mockGet, post: mockPost },
  setAccessToken: vi.fn(),
  setRefreshToken: vi.fn(),
  setTenantId: vi.fn(),
  beginTenantSwitch: mockBegin,
  endTenantSwitch: mockEnd,
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ updateUser: vi.fn() }),
}));

vi.mock('@/stores/tenantStore', () => ({
  useTenantStore: () => ({ tenantId: 1, setTenantId: vi.fn(), setTenant: vi.fn() }),
}));

import TenantSwitcher from './TenantSwitcher';

const memberships = [
  {
    tenant_id: 1,
    tenant_name: 'Home Co',
    tenant_slug: 'home',
    tenant_plan: 'pro',
    role: 'admin',
    is_default: true,
    is_active: true,
  },
  {
    tenant_id: 2,
    tenant_name: 'Other Co',
    tenant_slug: 'other',
    tenant_plan: 'pro',
    role: 'analyst',
    is_default: false,
    is_active: true,
  },
];

describe('TenantSwitcher', () => {
  beforeEach(() => {
    sessionStorage.clear();
    mockGet.mockReset().mockResolvedValue({ data: { data: memberships } });
    mockPost.mockReset().mockResolvedValue({ data: { data: {} } });
  });

  it('sends the current refresh token so the server can end it', async () => {
    sessionStorage.setItem('refresh_token', 'rt-old');
    render(<TenantSwitcher />);

    fireEvent.click(await screen.findByRole('button', { name: /home co/i }));
    fireEvent.click(await screen.findByRole('button', { name: /other co/i }));

    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    expect(mockPost).toHaveBeenCalledWith('/auth/switch-tenant', {
      tenant_id: 2,
      refresh_token: 'rt-old',
    });
  });

  it('still switches when there is no refresh token', async () => {
    render(<TenantSwitcher />);

    fireEvent.click(await screen.findByRole('button', { name: /home co/i }));
    fireEvent.click(await screen.findByRole('button', { name: /other co/i }));

    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    expect(mockPost).toHaveBeenCalledWith('/auth/switch-tenant', { tenant_id: 2 });
  });

  it('pauses token refresh while the switch is in flight and resumes it on failure', async () => {
    mockBegin.mockReset();
    mockEnd.mockReset();
    mockPost.mockReset().mockImplementation(async () => {
      expect(mockBegin).toHaveBeenCalledTimes(1);
      throw new Error('switch failed');
    });
    render(<TenantSwitcher />);

    fireEvent.click(await screen.findByRole('button', { name: /home co/i }));
    fireEvent.click(await screen.findByRole('button', { name: /other co/i }));

    await waitFor(() => expect(mockEnd).toHaveBeenCalledTimes(1));
  });
});
