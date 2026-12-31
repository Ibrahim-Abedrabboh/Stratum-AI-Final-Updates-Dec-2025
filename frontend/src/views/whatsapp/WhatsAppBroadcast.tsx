/**
 * WhatsApp Broadcast Manager
 * Send approved templates to multiple contacts with scheduling
 */

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  MegaphoneIcon,
  UserGroupIcon,
  DocumentTextIcon,
  PaperAirplaneIcon,
  ClockIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  ChartBarIcon,
  CalendarIcon,
  XMarkIcon,
  MagnifyingGlassIcon,
  TagIcon,
} from '@heroicons/react/24/outline';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/use-toast';
import { whatsappApi } from '@/services/api';
import { dateLocale, tx } from '@/i18n/tx';

interface Template {
  id: number;
  name: string;
  category: string;
  body_text: string;
  usage_count: number;
}

interface Segment {
  id: number;
  name: string;
  count: number;
  description: string;
}

interface BroadcastHistory {
  id: number;
  template_name: string;
  recipients: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  sent_at: string;
  status: 'completed' | 'in_progress' | 'scheduled' | 'failed';
}

export default function WhatsAppBroadcast() {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [history, setHistory] = useState<BroadcastHistory[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      try {
        const [templatesRes, messagesRes] = await Promise.allSettled([
          whatsappApi.listTemplates({ page_size: 50 }),
          whatsappApi.listMessages({ page_size: 50 }),
        ]);

        if (templatesRes.status === 'fulfilled' && templatesRes.value?.data?.items) {
          setTemplates(
            templatesRes.value.data.items.map((t) => ({
              id: t.id,
              name: t.name,
              category: t.category || 'UTILITY',
              body_text: t.body_text || '',
              usage_count: t.usage_count || 0,
            }))
          );
        }

        if (messagesRes.status === 'fulfilled' && messagesRes.value?.data?.items) {
          setHistory(
            messagesRes.value.data.items.map((m) => ({
              id: m.id,
              template_name: m.template_name || m.message_type || 'Unknown',
              recipients: m.recipients || 0,
              sent: m.sent || 0,
              delivered: m.delivered || 0,
              read: m.read || 0,
              failed: m.failed || 0,
              sent_at: m.sent_at || m.created_at || '',
              status: (m.status || 'completed') as BroadcastHistory['status'],
            })) as BroadcastHistory[]
          );
        }
      } catch (error) {
        // Error handled silently
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  const totalSent = history.reduce((acc, h) => acc + h.sent, 0);
  const totalDelivered = history.reduce((acc, h) => acc + h.delivered, 0);
  const totalRead = history.reduce((acc, h) => acc + h.read, 0);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-success" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{tx('Broadcast Campaigns')}</h2>
          <p className="text-muted-foreground text-sm">{tx('Send approved templates to multiple contacts')}</p>
        </div>
        <button
          onClick={() => setShowCreateModal(true)}
          className="flex items-center gap-2 px-4 py-2 bg-whatsapp text-primary-foreground rounded-xl hover:opacity-90 transition-opacity"
        >
          <MegaphoneIcon className="w-4 h-4" />
          {tx('New Broadcast')}
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <StatCard
          title={tx('Total Broadcasts')}
          value={history.length.toString()}
          subtitle={tx('This month')}
          icon={MegaphoneIcon}
        />
        <StatCard
          title={tx('Messages Sent')}
          value={totalSent.toLocaleString()}
          subtitle={totalSent > 0 ? tx('{{rate}}% delivered', { rate: ((totalDelivered / totalSent) * 100).toFixed(1) }) : tx('No messages yet')}
          icon={PaperAirplaneIcon}
        />
        <StatCard
          title={tx('Delivered')}
          value={totalDelivered.toLocaleString()}
          subtitle={totalDelivered > 0 ? tx('{{rate}}% read', { rate: ((totalRead / totalDelivered) * 100).toFixed(1) }) : tx('No deliveries yet')}
          icon={CheckCircleIcon}
        />
        <StatCard
          title={tx('Read')}
          value={totalRead.toLocaleString()}
          subtitle={tx('Engagement')}
          icon={ChartBarIcon}
        />
      </div>

      {/* Broadcast History */}
      <div className="bg-muted/50 rounded-2xl border border-border overflow-hidden">
        <div className="p-5 border-b border-foreground/5">
          <h3 className="font-semibold">{tx('Broadcast History')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-foreground/5">
                <th className="p-4 text-start text-sm font-medium text-muted-foreground">{tx('Template')}</th>
                <th className="p-4 text-start text-sm font-medium text-muted-foreground">{tx('Recipients')}</th>
                <th className="p-4 text-start text-sm font-medium text-muted-foreground">{tx('Delivery')}</th>
                <th className="p-4 text-start text-sm font-medium text-muted-foreground">{tx('Status')}</th>
                <th className="p-4 text-start text-sm font-medium text-muted-foreground">{tx('Sent At')}</th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-muted-foreground">
                    <MegaphoneIcon className="w-7 h-7 mx-auto mb-3 opacity-50" />
                    <p className="font-medium">{tx('No broadcasts yet')}</p>
                    <p className="text-sm mt-1">{tx('Create your first broadcast campaign to get started')}</p>
                  </td>
                </tr>
              )}
              {history.map((broadcast) => {
                const deliveryRate =
                  broadcast.sent > 0
                    ? ((broadcast.delivered / broadcast.sent) * 100).toFixed(1)
                    : '0';
                const readRate =
                  broadcast.delivered > 0
                    ? ((broadcast.read / broadcast.delivered) * 100).toFixed(1)
                    : '0';

                return (
                  <tr
                    key={broadcast.id}
                    className="border-b border-foreground/5 hover:bg-foreground/[0.02] transition-colors"
                  >
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-success/10 rounded-lg">
                          <DocumentTextIcon className="w-4 h-4 text-success" />
                        </div>
                        <span className="font-medium">{broadcast.template_name}</span>
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-2">
                        <UserGroupIcon className="w-4 h-4 text-muted-foreground" />
                        <span>{broadcast.recipients.toLocaleString()}</span>
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-4 text-sm">
                          <span className="text-muted-foreground">
                            {tx('Sent:')}{' '}
                            <span className="text-foreground">{broadcast.sent.toLocaleString()}</span>
                          </span>
                          <span className="text-muted-foreground">
                            {tx('Delivered:')} <span className="text-success">{deliveryRate}%</span>
                          </span>
                          <span className="text-muted-foreground">
                            {tx('Read:')} <span className="text-info">{readRate}%</span>
                          </span>
                        </div>
                        <div className="flex gap-1 h-1.5">
                          <div
                            className="bg-whatsapp text-primary-foreground rounded-full"
                            style={{ width: `${(broadcast.sent / broadcast.recipients) * 100}%` }}
                          />
                          <div
                            className="bg-success/50 rounded-full"
                            style={{
                              width: `${(broadcast.delivered / broadcast.recipients) * 100 - (broadcast.sent / broadcast.recipients) * 100}%`,
                            }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <StatusBadge status={broadcast.status} />
                    </td>
                    <td className="p-4 text-muted-foreground text-sm">
                      {new Date(broadcast.sent_at).toLocaleString(dateLocale())}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Broadcast Modal */}
      <AnimatePresence>
        {showCreateModal && (
          <CreateBroadcastModal
            templates={templates}
            segments={[]}
            onClose={() => setShowCreateModal(false)}
            onCreate={async (broadcast) => {
              try {
                // POST broadcast to backend via send message API
                if (broadcast.template_name) {
                  await whatsappApi.sendMessage({
                    contact_id: 0, // broadcast — backend handles fan-out
                    message_type: 'template',
                    template_name: broadcast.template_name,
                    scheduled_at: broadcast.status === 'scheduled' ? broadcast.sent_at : undefined,
                  });
                }
                setHistory((prev) => [{ ...broadcast, id: prev.length + 1 }, ...prev]);
                setShowCreateModal(false);
              } catch {
                toast({
                  title: tx('Broadcast not sent'),
                  description: tx('No messages were sent. Try again.'),
                  variant: 'destructive',
                });
              }
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function StatCard({
  title,
  value,
  subtitle,
  icon: Icon,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="bg-muted/50 rounded-2xl border border-border p-5">
      <div className="flex items-center gap-3 mb-3">
        <div className="p-2 bg-success/10 rounded-lg">
          <Icon className="w-5 h-5 text-success" />
        </div>
        <span className="text-sm text-muted-foreground">{tx(title)}</span>
      </div>
      <div className="text-2xl font-bold mb-1">{tx(value)}</div>
      <div className="text-xs text-muted-foreground">{tx(subtitle)}</div>
    </div>
  );
}

function StatusBadge({ status }: { status: BroadcastHistory['status'] }) {
  const config = {
    completed: {
      label: 'Completed',
      color: 'text-success',
      bg: 'bg-success/10',
      icon: CheckCircleIcon,
    },
    in_progress: {
      label: 'In Progress',
      color: 'text-info',
      bg: 'bg-info/10',
      icon: ClockIcon,
    },
    scheduled: {
      label: 'Scheduled',
      color: 'text-warning',
      bg: 'bg-warning/10',
      icon: CalendarIcon,
    },
    failed: {
      label: 'Failed',
      color: 'text-danger',
      bg: 'bg-danger/10',
      icon: ExclamationTriangleIcon,
    },
  };

  const cfg = config[status];
  const Icon = cfg.icon;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium',
        cfg.bg,
        cfg.color
      )}
    >
      <Icon className="w-3.5 h-3.5" />
      {tx(cfg.label)}
    </span>
  );
}

// Create Broadcast Modal
function CreateBroadcastModal({
  templates,
  segments,
  onClose,
  onCreate,
}: {
  templates: Template[];
  segments: Segment[];
  onClose: () => void;
  onCreate: (broadcast: Omit<BroadcastHistory, 'id'>) => void;
}) {
  const [step, setStep] = useState(1);
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);
  const [selectedSegments, setSelectedSegments] = useState<number[]>([]);
  const [variables, setVariables] = useState<Record<string, string>>({});
  const [scheduleType, setScheduleType] = useState<'now' | 'scheduled'>('now');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');

  const totalRecipients = segments
    .filter((s) => selectedSegments.includes(s.id))
    .reduce((acc, s) => acc + s.count, 0);

  const handleSubmit = () => {
    if (!selectedTemplate) return;

    onCreate({
      template_name: selectedTemplate.name,
      recipients: totalRecipients,
      sent: 0,
      delivered: 0,
      read: 0,
      failed: 0,
      sent_at:
        scheduleType === 'now' ? new Date().toISOString() : `${scheduledDate}T${scheduledTime}:00Z`,
      status: scheduleType === 'now' ? 'in_progress' : 'scheduled',
    });
  };

  const toggleSegment = (id: number) => {
    setSelectedSegments((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className="w-full max-w-3xl bg-muted/50 rounded-2xl border border-border p-6 my-8"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="text-xl font-semibold">{tx('Create Broadcast')}</h3>
            <p className="text-sm text-muted-foreground">{tx('Step {{step}} of 3', { step })}</p>
          </div>
          <button onClick={onClose} aria-label={tx('Close')} className="p-2 hover:bg-foreground/5 rounded-lg">
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Progress Bar */}
        <div className="flex gap-2 mb-8">
          {[1, 2, 3].map((s) => (
            <div
              key={s}
              className={cn(
                'flex-1 h-1 rounded-full transition-colors',
                s <= step ? 'bg-whatsapp text-primary-foreground' : 'bg-foreground/10'
              )}
            />
          ))}
        </div>

        {/* Step 1: Select Template */}
        {step === 1 && (
          <div className="space-y-4">
            <h4 className="font-medium">{tx('Select Template')}</h4>
            <div className="relative mb-4">
              <MagnifyingGlassIcon className="absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
              <input
                type="text"
                placeholder={tx('Search templates...')}
                className="w-full ps-7 pe-4 py-3 bg-background border border-border rounded-xl focus:border-success/50 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-80 overflow-y-auto">
              {templates.map((template) => (
                <button
                  key={template.id}
                  onClick={() => setSelectedTemplate(template)}
                  className={cn(
                    'p-4 rounded-xl border text-start transition-colors',
                    selectedTemplate?.id === template.id
                      ? 'border-success bg-success/10'
                      : 'border-foreground/10 hover:border-foreground/20 bg-background'
                  )}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-medium">{template.name}</span>
                    <span className="text-xs text-muted-foreground px-2 py-0.5 bg-foreground/5 rounded">
                      {template.category}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground line-clamp-2">{template.body_text}</p>
                  <p className="text-xs text-muted-foreground mt-2">{tx('Used {{usage_count}} times', { usage_count: template.usage_count })}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Step 2: Select Audience */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-medium">{tx('Select Audience')}</h4>
              <span className="text-sm text-muted-foreground">
                {tx('{{totalRecipients}} recipients selected', { totalRecipients: totalRecipients.toLocaleString() })}
              </span>
            </div>
            <div className="space-y-3 max-h-80 overflow-y-auto">
              {segments.map((segment) => (
                <button
                  key={segment.id}
                  onClick={() => toggleSegment(segment.id)}
                  className={cn(
                    'w-full p-4 rounded-xl border text-start transition-all flex items-center gap-4',
                    selectedSegments.includes(segment.id)
                      ? 'border-success bg-success/10'
                      : 'border-foreground/10 hover:border-foreground/20 bg-background'
                  )}
                >
                  <div
                    className={cn(
                      'w-5 h-5 rounded border-2 flex items-center justify-center transition-colors',
                      selectedSegments.includes(segment.id)
                        ? 'border-success bg-whatsapp text-primary-foreground'
                        : 'border-border'
                    )}
                  >
                    {selectedSegments.includes(segment.id) && (
                      <CheckCircleIcon className="w-4 h-4 text-foreground" />
                    )}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <TagIcon className="w-4 h-4 text-muted-foreground" />
                      <span className="font-medium">{segment.name}</span>
                    </div>
                    <p className="text-sm text-muted-foreground">{segment.description}</p>
                  </div>
                  <div className="text-end">
                    <div className="font-medium">{segment.count.toLocaleString()}</div>
                    <div className="text-xs text-muted-foreground">{tx('contacts')}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Step 3: Schedule & Confirm */}
        {step === 3 && (
          <div className="space-y-6">
            <div>
              <h4 className="font-medium mb-4">{tx('Template Variables')}</h4>
              <div className="bg-background rounded-xl p-4 mb-4">
                <p className="text-sm text-muted-foreground mb-3">{tx('Preview:')}</p>
                <p className="text-sm">
                  {tx(selectedTemplate?.body_text.replace(/\{\{(\d+)\}\}/g, (_, n) => {
                    return variables[n] || `[Variable ${n}]`;
                  }))}
                </p>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {[1, 2, 3].map((num) => (
                  <div key={num}>
                    <label className="block text-sm text-muted-foreground mb-1">{`{{${num}}}`}</label>
                    <input
                      type="text"
                      placeholder={tx('Variable {{num}}', { num })}
                      value={variables[num] || ''}
                      onChange={(e) => setVariables({ ...variables, [num]: e.target.value })}
                      className="w-full px-3 py-2 bg-background border border-border rounded-lg text-sm"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="font-medium mb-4">{tx('Schedule')}</h4>
              <div className="flex gap-3">
                <button
                  onClick={() => setScheduleType('now')}
                  className={cn(
                    'flex-1 p-4 rounded-xl border transition-colors',
                    scheduleType === 'now'
                      ? 'border-success bg-success/10'
                      : 'border-foreground/10 hover:border-foreground/20'
                  )}
                >
                  <PaperAirplaneIcon className="w-6 h-6 mb-2 text-success" />
                  <div className="font-medium">{tx('Send Now')}</div>
                  <div className="text-sm text-muted-foreground">{tx('Start immediately')}</div>
                </button>
                <button
                  onClick={() => setScheduleType('scheduled')}
                  className={cn(
                    'flex-1 p-4 rounded-xl border transition-colors',
                    scheduleType === 'scheduled'
                      ? 'border-success bg-success/10'
                      : 'border-foreground/10 hover:border-foreground/20'
                  )}
                >
                  <CalendarIcon className="w-6 h-6 mb-2 text-success" />
                  <div className="font-medium">{tx('Schedule')}</div>
                  <div className="text-sm text-muted-foreground">{tx('Pick date & time')}</div>
                </button>
              </div>
              {scheduleType === 'scheduled' && (
                <div className="grid grid-cols-2 gap-3 mt-4">
                  <input
                    type="date"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="px-4 py-3 bg-background border border-border rounded-xl"
                  />
                  <input
                    type="time"
                    value={scheduledTime}
                    onChange={(e) => setScheduledTime(e.target.value)}
                    className="px-4 py-3 bg-background border border-border rounded-xl"
                  />
                </div>
              )}
            </div>

            {/* Summary */}
            <div className="bg-background rounded-xl p-4">
              <h4 className="font-medium mb-3">{tx('Summary')}</h4>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{tx('Template')}</span>
                  <span>{selectedTemplate?.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{tx('Recipients')}</span>
                  <span>{totalRecipients.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{tx('Schedule')}</span>
                  <span>
                    {scheduleType === 'now'
                      ? tx('Send immediately')
                      : `${scheduledDate} ${scheduledTime}`}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Navigation */}
        <div className="flex gap-3 mt-8">
          {step > 1 && (
            <button
              onClick={() => setStep((s) => s - 1)}
              className="px-6 py-3 bg-card border border-border rounded-xl hover:bg-muted transition-colors"
            >
              {tx('Back')}
            </button>
          )}
          <button
            onClick={onClose}
            className="px-6 py-3 bg-card border border-border rounded-xl hover:bg-muted transition-colors"
          >
            {tx('Cancel')}
          </button>
          <div className="flex-1" />
          {step < 3 ? (
            <button
              onClick={() => setStep((s) => s + 1)}
              disabled={
                (step === 1 && !selectedTemplate) || (step === 2 && selectedSegments.length === 0)
              }
              className="px-6 py-3 bg-whatsapp text-primary-foreground rounded-xl hover:opacity-90 transition-opacity font-medium disabled:opacity-50"
            >
              {tx('Continue')}
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              className="flex items-center gap-2 px-6 py-3 bg-whatsapp text-primary-foreground rounded-xl hover:opacity-90 transition-opacity font-medium"
            >
              <PaperAirplaneIcon className="w-4 h-4" />
              {scheduleType === 'now' ? tx('Send Broadcast') : tx('Schedule Broadcast')}
            </button>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
