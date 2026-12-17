/**
 * CMS user administration requires a verified platform superadmin
 * (owner decision 2026-12-17). A CMS role alone must not show the page's
 * controls or call the API, which would only answer 403.
 */
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  role: 'admin' as string,
}));

vi.mock('@/api/client', () => ({
  apiClient: { get: mocks.get, post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

vi.mock('@/hooks/useCMSPermissions', () => ({
  useCMSPermissions: () => ({ hasPermission: () => true }),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useOptionalAuth: () => ({ user: { role: mocks.role } }),
}));

import CMSUsers from './CMSUsers';

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CMSUsers />
    </QueryClientProvider>
  );
}

describe('CMSUsers access', () => {
  beforeEach(() => {
    mocks.get.mockReset();
    mocks.get.mockResolvedValue({ data: { data: { users: [] } } });
  });

  it('tells a CMS admin who is not a platform superadmin that access needs one', () => {
    mocks.role = 'admin';
    renderPage();
    expect(screen.getByText(/requires a platform super admin/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /invite user/i })).not.toBeInTheDocument();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it('shows the page to a platform superadmin', async () => {
    mocks.role = 'superadmin';
    renderPage();
    expect(await screen.findByRole('button', { name: /invite user/i })).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalled();
  });
});
