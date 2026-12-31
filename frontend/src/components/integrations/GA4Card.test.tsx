import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GA4Status } from '@/api/ga4';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/api/client', () => ({ apiClient: api }));

import { GA4Card } from './GA4Card';

const status = (over: Partial<GA4Status> = {}): GA4Status => ({
  configured: true,
  status: 'disconnected',
  property_id: null,
  property_name: null,
  last_error: null,
  last_synced_at: null,
  last_synced_date: null,
  ...over,
});
const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } });

function show(current: GA4Status) {
  api.get.mockImplementation((url: string) =>
    url.endsWith('/properties') ? ok([{ id: '111', name: 'Shop', account: 'Acme' }]) : ok(current)
  );
  render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <GA4Card />
      </QueryClientProvider>
    </StrictMode>
  );
}

describe('GA4Card', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/dashboard/settings/integrations');
  });

  it('sends the code from Google once and removes it from the address', async () => {
    window.history.replaceState(null, '', '/dashboard/settings/integrations#ga4_code=c%26x&ga4_state=s');
    api.post.mockReturnValue(ok(status({ status: 'pending_property' })));
    show(status());

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/oauth/ga4/complete', { code: 'c&x', state: 's' })
    );
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe('');
  });

  it('says so when access was refused at Google', async () => {
    window.history.replaceState(null, '', '/dashboard/settings/integrations#ga4_error=denied');
    show(status());
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was connected');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('saves the chosen property', async () => {
    api.put.mockReturnValue(
      ok(status({ status: 'connected', property_id: '111', property_name: 'Shop' }))
    );
    show(status({ status: 'pending_property' }));

    const save = await screen.findByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Property to compare with'), { target: { value: '111' } });
    fireEvent.click(save);

    expect(await screen.findByText(/first comparison within a day/)).toBeInTheDocument();
    expect(api.put).toHaveBeenCalledWith('/oauth/ga4/property', { property_id: '111' });
  });

  it('cannot connect when the server has no Google sign-in', async () => {
    show(status({ configured: false }));
    expect(await screen.findByRole('button', { name: 'Connect with Google' })).toBeDisabled();
    expect(screen.getByText(/not set up on this server/)).toBeInTheDocument();
  });

  it('asks before disconnecting, and offers to reconnect after a refusal', async () => {
    api.delete.mockReturnValue(ok(status()));
    show(status({ status: 'error', property_id: '111', last_error: 'access_revoked' }));

    expect(await screen.findByRole('button', { name: 'Reconnect' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' }).slice(-1)[0]);
    expect(await screen.findByRole('button', { name: 'Connect with Google' })).toBeInTheDocument();
  });
});
