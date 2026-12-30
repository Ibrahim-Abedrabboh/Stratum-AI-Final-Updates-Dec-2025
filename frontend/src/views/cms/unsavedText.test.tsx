/** Text typed in the CMS must survive the reload an expired session causes. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CMSPost } from '@/api/cms';

const { mocks, PAGE } = vi.hoisted(() => ({
  mocks: { patch: vi.fn(), userId: 'editor-1' },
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
vi.mock('@/contexts/AuthContext', () => ({
  useOptionalAuth: () => ({ user: { id: mocks.userId } }),
}));

import { PostEditor } from '@/components/cms/PostEditor';
import CMSPages from './CMSPages';

const NOTICE = /brought back your unsaved text/i;

/** Opens the page editor. Unmounting without closing it stands in for the reload. */
async function openEditor() {
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <CMSPages />
    </QueryClientProvider>
  );
  await screen.findByText('Terms of Service');
  fireEvent.click(screen.getByTitle(/edit/i));
  return view;
}
const type = (from: string, to: string) =>
  fireEvent.change(screen.getByDisplayValue(from), { target: { value: to } });

beforeEach(() => {
  sessionStorage.clear();
  mocks.patch.mockReset();
  mocks.userId = 'editor-1';
});

describe('unsaved CMS text', () => {
  it('comes back after a reload, and says so', async () => {
    const view = await openEditor();
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    type('<p>Old</p>', '<p>Long edit</p>');
    view.unmount();

    await openEditor();
    expect(screen.getByDisplayValue('<p>Long edit</p>')).toBeInTheDocument();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });

  it('can be discarded for the saved version', async () => {
    const view = await openEditor();
    type('<p>Old</p>', '<p>Long edit</p>');
    view.unmount();

    const again = await openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Discard it' }));
    expect(screen.getByDisplayValue('<p>Old</p>')).toBeInTheDocument();
    again.unmount();

    await openEditor();
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('is kept when the save is refused and forgotten when it works', async () => {
    mocks.patch.mockRejectedValueOnce({ isAxiosError: true, response: { status: 401, data: {} } });
    const view = await openEditor();
    type('<p>Old</p>', '<p>Long edit</p>');
    fireEvent.click(screen.getByRole('button', { name: 'Update Page' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Update Page' })).toBeEnabled());
    view.unmount();

    await openEditor();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    mocks.patch.mockResolvedValueOnce({ data: { data: PAGE } });
    fireEvent.click(screen.getByRole('button', { name: 'Update Page' }));
    await waitFor(() => expect(screen.queryByText(NOTICE)).not.toBeInTheDocument());
    expect(sessionStorage).toHaveLength(0);
  });

  it('is forgotten on cancel', async () => {
    await openEditor();
    type('<p>Old</p>', '<p>Long edit</p>');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(sessionStorage).toHaveLength(0);
  });

  it('is never shown to someone else', async () => {
    const view = await openEditor();
    type('<p>Old</p>', '<p>Long edit</p>');
    view.unmount();

    mocks.userId = 'editor-2';
    await openEditor();
    expect(screen.getByDisplayValue('<p>Old</p>')).toBeInTheDocument();
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('works in the blog post editor, for a saved post', async () => {
    const post = {
      id: 'b1', title: 'Launch', slug: 'launch', content: '<p>Body</p>', status: 'draft',
      content_type: 'blog_post', tags: [], is_featured: false, allow_comments: true,
    } as unknown as CMSPost;
    const open = () =>
      render(
        <PostEditor post={post} categories={[]} authors={[]} tags={[]} onSave={vi.fn()} onCancel={vi.fn()} inline />
      );
    const view = open();
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    type('Launch', 'Launch day');
    view.unmount();

    open();
    expect(screen.getByDisplayValue('Launch day')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Discard it' }));
    expect(screen.getByDisplayValue('Launch')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]);
    expect(sessionStorage).toHaveLength(0);
  });
});
