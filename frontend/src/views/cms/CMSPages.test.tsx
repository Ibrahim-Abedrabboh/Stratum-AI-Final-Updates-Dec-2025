/** A page save the server refuses must be reported, with the editor left open. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/toaster';

const { mocks, PAGE } = vi.hoisted(() => ({
  mocks: { patch: vi.fn() },
  PAGE: {
    id: 'p1',
    title: 'Terms of Service',
    slug: 'terms',
    content: '<p>Old</p>',
    status: 'published',
    template: 'default',
    show_in_navigation: false,
    navigation_order: 0,
  },
}));

vi.mock('@/api/client', () => ({
  apiClient: {
    get: vi.fn().mockResolvedValue({ data: { data: { pages: [PAGE], total: 1 } } }),
    post: vi.fn(),
    patch: mocks.patch,
    delete: vi.fn(),
  },
}));
vi.mock('@/hooks/useCMSPermissions', () => ({
  useCMSPermissions: () => ({ hasPermission: () => true }),
}));

import CMSPages from './CMSPages';

async function editAndSave() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CMSPages />
      <Toaster />
    </QueryClientProvider>
  );
  await screen.findByText('Terms of Service');
  fireEvent.click(screen.getByTitle(/edit/i));
  fireEvent.change(screen.getByDisplayValue('<p>Old</p>'), { target: { value: '<p>New</p>' } });
  fireEvent.click(screen.getByRole('button', { name: /update page|save/i }));
}

describe('CMSPages save', () => {
  beforeEach(() => {
    sessionStorage.clear();
    mocks.patch.mockReset();
  });

  it('says why the save failed and keeps the text', async () => {
    mocks.patch.mockRejectedValue({ isAxiosError: true, response: { status: 403, data: {} } });
    await editAndSave();
    expect(await screen.findByText('Your change was not saved')).toBeInTheDocument();
    expect(screen.getByText(/don't have permission/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('<p>New</p>')).toBeInTheDocument();
  });

  it('closes the editor when the save works', async () => {
    mocks.patch.mockResolvedValue({ data: { data: PAGE } });
    await editAndSave();
    await waitFor(() => expect(screen.queryByDisplayValue('<p>New</p>')).not.toBeInTheDocument());
  });
});
