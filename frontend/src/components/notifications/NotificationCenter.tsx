/**
 * Notification Center - Real-time alerts and activity hub
 *
 * Displays Trust Gate alerts, system notifications, and activity feed
 * with filtering, marking as read, and quick actions.
 */

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bell,
  Check,
  CheckCheck,
  Clock,
  CreditCard,
  Lock,
  Plug,
  Settings,
  Shield,
  TrendingUp,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useMarkNotificationsRead,
  useNotifications,
  type AppNotification,
} from '@/api/notifications';
import { cn } from '@/lib/utils';
import { dateLocale, tx } from '@/i18n/tx';

const CATEGORY_ICON: Record<string, typeof Bell> = {
  trust_gate: Shield,
  campaign: TrendingUp,
  billing: CreditCard,
  security: Lock,
  integration: Plug,
  system: Settings,
};

const TYPE_TONE: Record<string, { color: string; bg: string }> = {
  success: { color: 'text-success', bg: 'bg-success/10' },
  warning: { color: 'text-warning', bg: 'bg-warning/10' },
  alert: { color: 'text-warning', bg: 'bg-warning/10' },
  error: { color: 'text-danger', bg: 'bg-danger/10' },
};

const getNotificationIcon = ({ type, category }: AppNotification) => ({
  icon: CATEGORY_ICON[category] ?? Bell,
  ...(TYPE_TONE[type] ?? { color: 'text-muted-foreground', bg: 'bg-muted' }),
});

const formatTimestamp = (date: Date) => {
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return tx('Just now');
  if (minutes < 60) return tx('{{minutes}}m ago', { minutes });
  if (hours < 24) return tx('{{hours}}h ago', { hours });
  if (days < 7) return tx('{{days}}d ago', { days });
  return date.toLocaleDateString(dateLocale());
};

interface NotificationCenterProps {
  isOpen: boolean;
  onClose: () => void;
}

export function NotificationCenter({ isOpen, onClose }: NotificationCenterProps) {
  const { t } = useTranslation();
  const query = useNotifications({ limit: 50 });
  const markRead = useMarkNotificationsRead();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const notifications = query.data ?? [];
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const filteredNotifications =
    filter === 'unread' ? notifications.filter((n) => !n.is_read) : notifications;

  const markAsRead = (id: number) => markRead.mutate({ notification_ids: [id] });

  // An empty panel must not claim "all caught up" while loading or after a failure.
  const statusText = () => {
    if (query.isLoading) return t('dataState.loading');
    if (query.isError) return t('dataState.error');
    return unreadCount > 0 ? tx('{{unreadCount}} unread', { unreadCount }) : tx('All caught up!');
  };

  // Close on escape
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      document.addEventListener('keydown', handleEscape);
      return () => document.removeEventListener('keydown', handleEscape);
    }
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/20 backdrop-blur-sm"
          />

          {/* Panel */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="fixed end-0 top-0 bottom-0 z-50 w-full max-w-md bg-card border-s shadow-2xl flex flex-col"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-4 border-b">
              <div className="flex items-center gap-3">
                <div className="w-7 h-7 flex-shrink-0 rounded-xl bg-primary/10 flex items-center justify-center">
                  <Bell className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <h2 className="font-semibold">{tx('Notifications')}</h2>
                  <p className="text-xs text-muted-foreground">
                    {tx(statusText())}
                  </p>
                </div>
              </div>
              <button
                onClick={onClose}
                aria-label={tx('Close')}
                className="p-2 rounded-lg hover:bg-accent transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Filters & Actions */}
            <div className="flex items-center justify-between px-4 py-2 border-b bg-muted/30">
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setFilter('all')}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors',
                    filter === 'all' ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'
                  )}
                >
                  {tx('All')}
                </button>
                <button
                  onClick={() => setFilter('unread')}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors',
                    filter === 'unread' ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'
                  )}
                >
                  {tx('Unread ({{unreadCount}})', { unreadCount })}
                </button>
              </div>
              <div className="flex items-center gap-1">
                {unreadCount > 0 && (
                  <button
                    onClick={() => markRead.mutate({})}
                    aria-label={tx('Mark all as read')}
                    className="p-1.5 rounded-lg hover:bg-accent transition-colors"
                    title={tx('Mark all as read')}
                  >
                    <CheckCheck className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Notification List */}
            <div className="flex-1 overflow-y-auto">
              {filteredNotifications.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-64 text-center px-4">
                  <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
                    <Bell className="h-6 w-6 text-muted-foreground" />
                  </div>
                  <h3 className="font-medium mb-1">{tx('No notifications')}</h3>
                  <p className="text-sm text-muted-foreground">
                    {query.data
                      ? filter === 'unread'
                        ? tx('You\'ve read all notifications')
                        : tx('You\'re all caught up!')
                      : tx(statusText())}
                  </p>
                </div>
              ) : (
                <div className="divide-y">
                  {filteredNotifications.map((notification) => {
                    const { icon: Icon, color, bg } = getNotificationIcon(notification);
                    return (
                      <motion.div
                        key={notification.id}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, x: -20 }}
                        className={cn(
                          'group relative px-4 py-3 hover:bg-accent/50 transition-colors cursor-pointer',
                          !notification.is_read && 'bg-primary/5'
                        )}
                        onClick={() => {
                          if (!notification.is_read) markAsRead(notification.id);
                          if (notification.action_url && notification.action_url.startsWith('/')) {
                            window.location.href = notification.action_url;
                          }
                        }}
                      >
                        <div className="flex gap-3">
                          <div
                            className={cn(
                              'w-7 h-7 rounded-xl flex items-center justify-center shrink-0',
                              bg
                            )}
                          >
                            <Icon className={cn('h-5 w-5', color)} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <h4
                                className={cn(
                                  'text-sm font-medium truncate',
                                  !notification.is_read && 'font-semibold'
                                )}
                              >
                                {tx(notification.title)}
                              </h4>
                              {!notification.is_read && (
                                <span className="w-2 h-2 rounded-full bg-primary shrink-0 mt-1.5" />
                              )}
                            </div>
                            <p className="text-sm text-muted-foreground line-clamp-2 mt-0.5">
                              {tx(notification.message)}
                            </p>
                            <div className="flex items-center gap-2 mt-2">
                              <Clock className="h-3 w-3 text-muted-foreground" />
                              <span className="text-xs text-muted-foreground">
                                {formatTimestamp(new Date(notification.created_at))}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Quick actions on hover */}
                        <div className="absolute end-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">
                          {!notification.is_read && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                markAsRead(notification.id);
                              }}
                              className="p-1.5 rounded-lg bg-card border hover:bg-accent transition-colors"
                              title={tx('Mark as read')}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-3 border-t bg-muted/30">
              <button className="w-full text-center text-sm text-primary hover:underline">
                {tx('Notification Settings')}
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

/**
 * Notification Bell Button - Shows unread count badge
 */
interface NotificationBellProps {
  onClick: () => void;
  unreadCount?: number;
}

export function NotificationBell({ onClick, unreadCount = 0 }: NotificationBellProps) {
  return (
    <button onClick={onClick} aria-label={tx('Notifications')} className="relative p-2 rounded-lg hover:bg-accent transition-colors">
      <Bell className="h-5 w-5" />
      {unreadCount > 0 && (
        <span className="absolute -top-0.5 -end-0.5 min-w-5 h-5 flex items-center justify-center px-1 text-[10px] font-bold text-white bg-destructive rounded-full animate-pulse">
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </button>
  );
}

export default NotificationCenter;
