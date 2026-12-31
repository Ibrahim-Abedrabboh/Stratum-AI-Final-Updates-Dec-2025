// =============================================================================
// Stratum AI — Push Notifications Manager
// =============================================================================

import { useState, useEffect, useCallback } from 'react';
import {
  Bell,
  Send,
  Users,
  Smartphone,
  Globe,
  BarChart3,
  CheckCircle2,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { apiClient, type ApiResponse } from '@/api/client';
import { getApiErrorMessage } from '@/lib/apiError';
import { dateLocale, tx } from '@/i18n/tx';

interface Notification {
  id: string;
  title: string;
  body: string;
  sent_count: number;
  created_at: string;
}

interface Subscriber {
  id: string;
  platform: string;
  is_active: boolean;
  created_at: string;
}

export default function PushNotifications() {
  const [activeTab, setActiveTab] = useState<'send' | 'subscribers' | 'history' | 'analytics'>(
    'send'
  );
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isSupported, setIsSupported] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission>('default');

  const [form, setForm] = useState({
    title: '',
    body: '',
    url: 'https://stratumai.app',
    tag: '',
    sendToAll: true,
  });

  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const [subs, history] = await Promise.all([
        apiClient.get<ApiResponse<Subscriber[]>>('/push-notifications/subscribers'),
        apiClient.get<ApiResponse<Notification[]>>('/push-notifications/history', {
          params: { page_size: 100 },
        }),
      ]);
      setSubscribers(subs.data.data);
      setNotifications(history.data.data);
      setLoaded(true);
      setError(null);
    } catch (err) {
      setError(tx(getApiErrorMessage(err)));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      setIsSupported(false);
    }
    setPermission(Notification.permission);
  }, []);

  const requestPermission = async () => {
    const result = await Notification.requestPermission();
    setPermission(result);
  };

  const subscribePush = async () => {
    try {
      const registration = await navigator.serviceWorker.register(
        '/push-notifications/service-worker.js'
      );
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(
          'BJO_xP9SdCW7Lr0w0y0Z0X0Y0Z0X0Y0Z0X0Y0Z0X0Y0Z0X0Y0Z0X0Y0Z0'
        ) as BufferSource,
      });

      await apiClient.post('/push-notifications/subscribe', {
        endpoint: subscription.endpoint,
        keys: subscription.toJSON().keys,
        platform: 'web',
      });
      await load();
    } catch (err) {
      setError(tx(getApiErrorMessage(err)));
    }
  };

  const sendNotification = async () => {
    try {
      await apiClient.post('/push-notifications/send', { ...form, send_to_all: form.sendToAll });
      setForm({ title: '', body: '', url: 'https://stratumai.app', tag: '', sendToAll: true });
      await load();
    } catch (err) {
      setError(tx(getApiErrorMessage(err)));
    }
  };

  // Counts stay a dash until they have loaded, so a failure never reads as 0.
  const count = (value: number) => (loaded ? value : '—');

  if (!isSupported) {
    return (
      <div className="min-h-screen bg-background text-foreground p-6 flex items-center justify-center">
        <div className="text-center">
          <AlertTriangle className="w-12 h-12 text-yellow-400 mx-auto mb-4" />
          <h2 className="text-xl font-bold mb-2">{tx('Push Not Supported')}</h2>
          <p className="text-muted-foreground">{tx('Your browser does not support push notifications.')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground p-6">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 flex-shrink-0 rounded-xl bg-gradient-to-br from-rose-500 to-pink-500 flex items-center justify-center">
              <Bell className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold">{tx('Push Notifications')}</h1>
              <p className="text-sm text-muted-foreground">
                {tx('Web push via VAPID · {{count}} subscribers', { count: count(subscribers.length) })}
              </p>
            </div>
          </div>
          {permission !== 'granted' && (
            <button
              onClick={requestPermission}
              className="bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"
            >
              {tx('Enable Push')}
            </button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-foreground"
          >
            {tx(error)}
          </div>
        )}

        {/* Permission Banner */}
        {permission === 'denied' && (
          <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 mb-6 flex items-center gap-3">
            <XCircle className="w-5 h-5 text-red-400 shrink-0" />
            <p className="text-sm text-red-400">
              {tx('Push notifications are blocked. Enable them in your browser settings.')}
            </p>
          </div>
        )}

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 mb-6">
          {[
            { id: 'send', label: 'Send', icon: Send },
            { id: 'subscribers', label: 'Subscribers', icon: Users },
            { id: 'history', label: 'History', icon: BarChart3 },
            { id: 'analytics', label: 'Analytics', icon: BarChart3 },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id as any)}
              className={cn(
                'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all',
                activeTab === t.id
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-foreground/[0.03] text-muted-foreground hover:bg-foreground/[0.06]'
              )}
            >
              <t.icon className="w-4 h-4" />
              {tx(t.label)}
            </button>
          ))}
        </div>

        {/* Send Tab */}
        {activeTab === 'send' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="bg-foreground/[0.02] border border-foreground/10 rounded-xl p-5">
                <h3 className="font-semibold mb-4">{tx('Compose Notification')}</h3>
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">{tx('Title')}</label>
                    <input
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                      placeholder={tx('Campaign Alert: ROAS Drop')}
                      className="w-full bg-foreground/[0.03] border border-foreground/10 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary/40"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">{tx('Body')}</label>
                    <textarea
                      value={form.body}
                      onChange={(e) => setForm({ ...form, body: e.target.value })}
                      rows={3}
                      placeholder={tx('Your Meta campaign ROAS dropped to 1.2x...')}
                      className="w-full bg-foreground/[0.03] border border-foreground/10 rounded-lg px-3 py-2 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-primary/40"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">{tx('Click URL')}</label>
                    <input
                      value={form.url}
                      onChange={(e) => setForm({ ...form, url: e.target.value })}
                      className="w-full bg-foreground/[0.03] border border-foreground/10 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="flex items-center gap-3 pt-2">
                    <button
                      onClick={() => setForm({ ...form, sendToAll: !form.sendToAll })}
                      className={cn(
                        'flex items-center gap-2 text-xs px-3 py-1.5 rounded-full transition-colors',
                        form.sendToAll
                          ? 'bg-primary/20 text-primary'
                          : 'bg-foreground/[0.03] text-muted-foreground'
                      )}
                    >
                      {form.sendToAll ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : (
                        <XCircle className="w-3 h-3" />
                      )}
                      {tx('Send to all subscribers')}
                    </button>
                  </div>
                  <button
                    onClick={sendNotification}
                    disabled={!form.title || !form.body}
                    className="w-full bg-primary text-primary-foreground py-2.5 rounded-lg text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                  >
                    <Send className="w-4 h-4" /> {tx('Send Notification')}
                  </button>
                </div>
              </div>
              <button
                onClick={subscribePush}
                className="w-full bg-foreground/[0.03] hover:bg-foreground/[0.06] text-muted-foreground hover:text-foreground py-2 rounded-lg text-sm transition-colors flex items-center justify-center gap-2"
              >
                <Smartphone className="w-4 h-4" /> {tx('Test Subscribe This Device')}
              </button>
            </div>

            {/* Preview */}
            <div>
              <div className="bg-foreground/[0.02] border border-foreground/10 rounded-xl p-5">
                <h3 className="font-semibold mb-4">{tx('Preview')}</h3>
                <div className="bg-card rounded-2xl p-4 max-w-sm mx-auto">
                  <div className="flex items-start gap-3">
                    <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-rose-500 to-pink-500 flex items-center justify-center shrink-0">
                      <Bell className="w-5 h-5 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold truncate">
                        {tx(form.title) || tx('Notification Title')}
                      </div>
                      <div className="text-xs text-gray-400 mt-0.5 line-clamp-2">
                        {tx(form.body) || tx('Notification body text...')}
                      </div>
                      <div className="text-[10px] text-gray-600 mt-1">{form.url}</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Stats */}
              <div className="grid grid-cols-2 gap-3 mt-4">
                <div className="bg-foreground/[0.02] border border-foreground/10 rounded-xl p-4 text-center">
                  <Users className="w-5 h-5 text-sky-400 mx-auto mb-1" />
                  <div className="text-xl font-bold">{count(subscribers.length)}</div>
                  <div className="text-[10px] text-muted-foreground">{tx('Subscribers')}</div>
                </div>
                <div className="bg-foreground/[0.02] border border-foreground/10 rounded-xl p-4 text-center">
                  <Send className="w-5 h-5 text-emerald-400 mx-auto mb-1" />
                  <div className="text-xl font-bold">{count(notifications.length)}</div>
                  <div className="text-[10px] text-muted-foreground">{tx('Sent')}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Subscribers Tab */}
        {activeTab === 'subscribers' && (
          <div className="bg-foreground/[0.02] border border-foreground/10 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-foreground/10 bg-foreground/[0.02]">
                  <th className="text-start py-3 px-4 text-muted-foreground font-medium">{tx('ID')}</th>
                  <th className="text-start py-3 px-4 text-muted-foreground font-medium">
                    {tx('Platform')}
                  </th>
                  <th className="text-start py-3 px-4 text-muted-foreground font-medium">{tx('Status')}</th>
                  <th className="text-start py-3 px-4 text-muted-foreground font-medium">
                    {tx('Subscribed')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {subscribers.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-muted-foreground text-sm">
                      {loaded ? tx('No subscribers yet. Click "Test Subscribe" to add one.') : tx('Subscribers have not loaded.')}
                    </td>
                  </tr>
                )}
                {subscribers.map((sub) => (
                  <tr
                    key={sub.id}
                    className="border-b border-foreground/5 hover:bg-foreground/[0.02]"
                  >
                    <td className="py-3 px-4 font-mono text-xs">{sub.id.slice(0, 12)}...</td>
                    <td className="py-3 px-4">
                      <span className="flex items-center gap-1">
                        <Globe className="w-3 h-3" /> {sub.platform}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={cn(
                          'text-xs px-2 py-0.5 rounded-full',
                          sub.is_active
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-red-500/15 text-red-400'
                        )}
                      >
                        {sub.is_active ? tx('Active') : tx('Inactive')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-muted-foreground text-xs">
                      {new Date(sub.created_at).toLocaleDateString(dateLocale())}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* History Tab */}
        {activeTab === 'history' && (
          <div className="space-y-3">
            {notifications.length === 0 && (
              <div className="text-center py-12 text-muted-foreground">
                <Send className="w-12 h-12 mx-auto mb-3 opacity-30" />
                <p>{loaded ? tx('No notifications sent yet.') : tx('History has not loaded.')}</p>
              </div>
            )}
            {notifications.map((n) => (
              <div
                key={n.id}
                className="bg-foreground/[0.02] border border-foreground/10 rounded-xl p-4 flex items-center justify-between"
              >
                <div className="flex items-center gap-3">
                  <div className="w-7 h-7 flex-shrink-0 rounded-lg bg-rose-500/15 flex items-center justify-center">
                    <Bell className="w-4 h-4 text-rose-400" />
                  </div>
                  <div>
                    <div className="text-sm font-medium">{tx(n.title)}</div>
                    <div className="text-xs text-muted-foreground">{n.body.slice(0, 60)}...</div>
                  </div>
                </div>
                <div className="text-end">
                  <div className="text-xs text-muted-foreground">
                    {tx('{{sent_count}} subscribers targeted', { sent_count: n.sent_count })}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    {new Date(n.created_at).toLocaleString(dateLocale())}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Analytics Tab */}
        {activeTab === 'analytics' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                label: 'Total Subscribers',
                value: count(subscribers.length),
                icon: Users,
                color: 'text-sky-400',
              },
              {
                label: 'Notifications Sent',
                value: count(notifications.length),
                icon: Send,
                color: 'text-emerald-400',
              },
              {
                label: 'Platforms',
                value: count(new Set(subscribers.map((sub) => sub.platform)).size),
                icon: Globe,
                color: 'text-purple-400',
              },
            ].map((m) => (
              <div
                key={m.label}
                className="bg-foreground/[0.02] border border-foreground/10 rounded-xl p-5 text-center"
              >
                <m.icon className={cn('w-6 h-6 mx-auto mb-2', m.color)} />
                <div className="text-2xl font-bold">{tx(m.value)}</div>
                <div className="text-xs text-muted-foreground mt-1">{tx(m.label)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Helper ─────────────────────────────────────────────────────────────────

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
}
