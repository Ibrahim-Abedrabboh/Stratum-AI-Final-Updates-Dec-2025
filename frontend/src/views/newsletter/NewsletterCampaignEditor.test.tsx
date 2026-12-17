/**
 * B-071: sending or scheduling a newsletter (and counting its audience)
 * targets Stratum's own subscriber list, so the backend allows it for
 * superadmins only. The editor must not offer those actions to other roles,
 * and must show the error when a send or schedule is refused.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const mutation = (overrides: Record<string, unknown> = {}) => ({
  mutate: vi.fn(),
  mutateAsync: vi.fn(),
  isPending: false,
  isError: false,
  error: null,
  ...overrides,
});

const hooks = vi.hoisted(() => ({
  useAudienceCount: vi.fn(),
  useCampaign: vi.fn(),
  useCreateCampaign: vi.fn(),
  useScheduleCampaign: vi.fn(),
  useSendCampaign: vi.fn(),
  useSendTestEmail: vi.fn(),
  useTemplates: vi.fn(),
  useUpdateCampaign: vi.fn(),
}));

vi.mock('@/api/newsletter', () => hooks);
vi.mock('@/components/cms/RichTextEditor', () => ({ default: () => null }));
vi.mock('@/contexts/AuthContext', () => ({ useOptionalAuth: vi.fn() }));

import { useOptionalAuth } from '@/contexts/AuthContext';
import NewsletterCampaignEditor from './NewsletterCampaignEditor';

function setup(role: string, sendOverrides: Record<string, unknown> = {}) {
  (useOptionalAuth as ReturnType<typeof vi.fn>).mockReturnValue({ user: { role } });
  hooks.useAudienceCount.mockReturnValue({ data: 1234 });
  hooks.useCampaign.mockReturnValue({
    data: { name: 'Launch', subject: 'Hello', audience_filters: { status: ['approved'] } },
    isLoading: false,
  });
  hooks.useTemplates.mockReturnValue({ data: [] });
  hooks.useCreateCampaign.mockReturnValue(mutation());
  hooks.useUpdateCampaign.mockReturnValue(mutation());
  hooks.useSendTestEmail.mockReturnValue(mutation());
  hooks.useScheduleCampaign.mockReturnValue(mutation());
  hooks.useSendCampaign.mockReturnValue(mutation(sendOverrides));

  render(
    <MemoryRouter initialEntries={['/dashboard/newsletter/campaigns/7/edit']}>
      <Routes>
        <Route path="/dashboard/newsletter/campaigns/:id/edit" element={<NewsletterCampaignEditor />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('NewsletterCampaignEditor role gating', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not offer send, schedule or the audience count to a tenant admin', () => {
    setup('admin');

    expect(screen.queryByRole('button', { name: /send now/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^schedule$/i })).toBeNull();
    expect(screen.getByText(/only stratum platform admins can send/i)).toBeInTheDocument();
    // The count endpoint is superadmin-only, so it must not be requested.
    expect(hooks.useAudienceCount).toHaveBeenCalledWith(expect.anything(), { enabled: false });
  });

  it('offers send and schedule to a superadmin', () => {
    setup('superadmin');

    expect(screen.getByRole('button', { name: /send now/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^schedule$/i })).toBeInTheDocument();
    expect(hooks.useAudienceCount).toHaveBeenCalledWith(expect.anything(), { enabled: true });
  });

  it('shows a refused send instead of failing silently', () => {
    setup('superadmin', {
      isError: true,
      error: { isAxiosError: true, response: { status: 403, data: { detail: 'nope' } } },
    });

    expect(screen.getByRole('alert')).toHaveTextContent(/permission/i);
  });
});
