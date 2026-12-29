/**
 * NotificationCenter + NotificationBell Tests
 *
 * The panel shows the user's real notifications. It used to list invented
 * trust gate blocks and anomalies.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@/i18n';

const api = vi.hoisted(() => ({ query: {} as unknown, markRead: vi.fn() }));
vi.mock('@/api/notifications', () => ({
  useNotifications: () => api.query,
  useMarkNotificationsRead: () => ({ mutate: api.markRead }),
}));

import { NotificationBell, NotificationCenter } from './NotificationCenter';

const query = (data?: unknown, over = {}) => ({ data, isLoading: false, isError: false, ...over });
const notification = (id: number, over = {}) => ({
  id,
  title: `Notice ${id}`,
  message: 'Message',
  type: 'warning',
  category: 'trust_gate',
  is_read: false,
  created_at: new Date().toISOString(),
  ...over,
});

describe('NotificationCenter', () => {
  const onClose = vi.fn();
  const open = () => render(<NotificationCenter isOpen onClose={onClose} />);

  beforeEach(() => {
    vi.clearAllMocks();
    api.query = query([notification(1), notification(2, { is_read: true })]);
  });

  it('does not render when closed', () => {
    const { container } = render(<NotificationCenter isOpen={false} onClose={onClose} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists the notifications from the API and counts the unread ones', () => {
    open();
    expect(screen.getByText('Notice 1')).toBeInTheDocument();
    expect(screen.getByText('Notice 2')).toBeInTheDocument();
    expect(screen.getByText('1 unread')).toBeInTheDocument();
  });

  it('shows an empty state, never samples, when there are none', () => {
    api.query = query([]);
    open();
    expect(screen.getByText('No notifications')).toBeInTheDocument();
    expect(screen.queryByText(/Trust Gate Blocked|Anomaly Detected/)).not.toBeInTheDocument();
  });

  it('does not say "all caught up" when the request failed', () => {
    api.query = query(undefined, { isError: true });
    open();
    expect(screen.queryByText(/caught up/)).not.toBeInTheDocument();
    expect(screen.getAllByText('Could not be loaded. Try again.').length).toBeGreaterThan(0);
  });

  it('filters to unread notifications', () => {
    open();
    fireEvent.click(screen.getByText(/^Unread/));
    expect(screen.getByText('Notice 1')).toBeInTheDocument();
    expect(screen.queryByText('Notice 2')).not.toBeInTheDocument();
  });

  it('marks one, or all, as read through the API', () => {
    open();
    fireEvent.click(screen.getByTitle('Mark as read'));
    expect(api.markRead).toHaveBeenLastCalledWith({ notification_ids: [1] });
    fireEvent.click(screen.getByTitle('Mark all as read'));
    expect(api.markRead).toHaveBeenLastCalledWith({});
  });

  it('closes on Escape', () => {
    open();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// NotificationBell Tests
// ---------------------------------------------------------------------------

describe('NotificationBell', () => {
  it('renders the bell icon', () => {
    render(<NotificationBell onClick={vi.fn()} />);

    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  it('calls onClick when clicked', () => {
    const handleClick = vi.fn();
    render(<NotificationBell onClick={handleClick} />);

    fireEvent.click(screen.getByRole('button'));
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it('shows badge with unread count', () => {
    render(<NotificationBell onClick={vi.fn()} unreadCount={5} />);

    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('shows 9+ when unread count exceeds 9', () => {
    render(<NotificationBell onClick={vi.fn()} unreadCount={15} />);

    expect(screen.getByText('9+')).toBeInTheDocument();
  });

  it('does not show badge when unread count is 0', () => {
    render(<NotificationBell onClick={vi.fn()} unreadCount={0} />);

    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });
});
