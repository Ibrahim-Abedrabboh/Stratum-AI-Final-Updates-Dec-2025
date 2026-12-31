/**
 * WhatsApp Message History
 * View all sent messages with delivery status tracking
 */

import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  ChatBubbleLeftRightIcon,
  MagnifyingGlassIcon,
  CheckIcon,
  CheckCircleIcon,
  ClockIcon,
  ExclamationCircleIcon,
  EyeIcon,
  ArrowPathIcon,
  FunnelIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DocumentTextIcon,
  PhotoIcon,
  VideoCameraIcon,
  PaperAirplaneIcon,
} from '@heroicons/react/24/outline';
import { cn } from '@/lib/utils';
import { whatsappApi } from '@/services/api';
import { dateLocale, tx } from '@/i18n/tx';

interface Message {
  id: number;
  contact_name: string;
  contact_phone: string;
  direction: 'outbound' | 'inbound';
  message_type: 'template' | 'text' | 'image' | 'video' | 'document';
  template_name: string | null;
  content: string;
  status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed';
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  error_message: string | null;
}


const statusConfig = {
  pending: { label: 'Pending', color: 'text-muted-foreground', bg: 'bg-muted-foreground/10', icon: ClockIcon },
  sent: { label: 'Sent', color: 'text-info', bg: 'bg-info/10', icon: CheckIcon },
  delivered: {
    label: 'Delivered',
    color: 'text-success',
    bg: 'bg-success/10',
    icon: CheckCircleIcon,
  },
  read: { label: 'Read', color: 'text-info', bg: 'bg-info/10', icon: EyeIcon },
  failed: {
    label: 'Failed',
    color: 'text-danger',
    bg: 'bg-danger/10',
    icon: ExclamationCircleIcon,
  },
};

const messageTypeIcons = {
  template: DocumentTextIcon,
  text: ChatBubbleLeftRightIcon,
  image: PhotoIcon,
  video: VideoCameraIcon,
  document: DocumentTextIcon,
};

export default function WhatsAppMessages() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [directionFilter, setDirectionFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const [loading, setLoading] = useState(true);
  const pageSize = 10;

  const fetchMessages = async () => {
    setLoading(true);
    try {
      const res = await whatsappApi.listMessages({ page_size: 200 });
      if (res?.data?.items) {
        setMessages(
          res.data.items.map((m) => ({
            id: m.id,
            contact_name: m.contact_name || m.recipient_phone || 'Unknown',
            contact_phone: m.recipient_phone || m.contact_phone || '',
            direction: (m.direction || 'outbound') as Message['direction'],
            message_type: (m.message_type || 'template') as Message['message_type'],
            template_name: m.template_name || null,
            content: m.body_text || m.content || '',
            status: (m.status || 'pending') as Message['status'],
            sent_at: m.sent_at || m.created_at || null,
            delivered_at: ((m as unknown) as Record<string, unknown>).delivered_at as string | null || null,
            read_at: ((m as unknown) as Record<string, unknown>).read_at as string | null || null,
            error_message: ((m as unknown) as Record<string, unknown>).error_message as string | null || null,
          })) as Message[]
        );
      }
    } catch {
      // Silently handle
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMessages();
  }, []);

  const filteredMessages = messages.filter((msg) => {
    const matchesSearch =
      msg.contact_name.toLowerCase().includes(search.toLowerCase()) ||
      msg.contact_phone.includes(search) ||
      msg.content.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || msg.status === statusFilter;
    const matchesDirection = directionFilter === 'all' || msg.direction === directionFilter;
    return matchesSearch && matchesStatus && matchesDirection;
  });

  const totalPages = Math.ceil(filteredMessages.length / pageSize);
  const paginatedMessages = filteredMessages.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // Stats
  const totalMessages = messages.length;
  const sentMessages = useMemo(() => messages.filter((m) => m.direction === 'outbound').length, [messages]);
  const deliveredMessages = useMemo(() => messages.filter((m) => ['delivered', 'read'].includes(m.status)).length, [messages]);
  const readMessages = useMemo(() => messages.filter((m) => m.status === 'read').length, [messages]);
  const failedMessages = useMemo(() => messages.filter((m) => m.status === 'failed').length, [messages]);

  return (
    <div className="space-y-6">
      {/* Stats Bar */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <MiniStat label={tx('Total')} value={totalMessages} />
        <MiniStat label={tx('Sent')} value={sentMessages} color="text-info" />
        <MiniStat label={tx('Delivered')} value={deliveredMessages} color="text-success" />
        <MiniStat label={tx('Read')} value={readMessages} color="text-info" />
        <MiniStat label={tx('Failed')} value={failedMessages} color="text-danger" />
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
          <input
            type="text"
            placeholder={tx('Search by name, phone, or content...')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full ps-7 pe-4 py-3 bg-muted/50 border border-border rounded-xl focus:border-success/50 focus:outline-none"
          />
        </div>
        <button
          onClick={() => setShowFilters(!showFilters)}
          className={cn(
            'flex items-center gap-2 px-4 py-3 rounded-xl border transition-colors',
            showFilters
              ? 'bg-success/10 border-success/30 text-success'
              : 'bg-muted/50 border-foreground/10 text-muted-foreground hover:text-foreground'
          )}
        >
          <FunnelIcon className="w-5 h-5" />
          {tx('Filters')}
        </button>
        <button
          onClick={fetchMessages}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-3 bg-muted/50 border border-border rounded-xl text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
        >
          <ArrowPathIcon className={cn('w-5 h-5', loading && 'animate-spin')} />
          {tx('Refresh')}
        </button>
      </div>

      {/* Filter Options */}
      {showFilters && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className="flex flex-wrap gap-4 p-4 bg-muted/50 rounded-xl border border-border"
        >
          <div>
            <label className="block text-sm text-muted-foreground mb-2">{tx('Status')}</label>
            <div className="flex gap-2">
              {['all', 'pending', 'sent', 'delivered', 'read', 'failed'].map((status) => (
                <button
                  key={status}
                  onClick={() => setStatusFilter(status)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-sm transition-colors',
                    statusFilter === status
                      ? 'bg-whatsapp text-primary-foreground text-ink'
                      : 'bg-card text-muted-foreground hover:text-foreground'
                  )}
                >
                  {status === 'all'
                    ? tx('All')
                    : tx(statusConfig[status as keyof typeof statusConfig]?.label)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-sm text-muted-foreground mb-2">{tx('Direction')}</label>
            <div className="flex gap-2">
              {['all', 'outbound', 'inbound'].map((dir) => (
                <button
                  key={dir}
                  onClick={() => setDirectionFilter(dir)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-sm transition-colors',
                    directionFilter === dir
                      ? 'bg-whatsapp text-primary-foreground text-ink'
                      : 'bg-card text-muted-foreground hover:text-foreground'
                  )}
                >
                  {dir === 'all' ? tx('All') : dir === 'outbound' ? tx('Sent') : tx('Received')}
                </button>
              ))}
            </div>
          </div>
        </motion.div>
      )}

      {/* Messages List */}
      <div className="bg-muted/50 rounded-2xl border border-border overflow-hidden">
        <div className="divide-y divide-foreground/5">
          {paginatedMessages.map((message) => {
            const status = statusConfig[message.status];
            const StatusIcon = status.icon;
            const TypeIcon = messageTypeIcons[message.message_type];

            return (
              <div key={message.id} className="p-4 hover:bg-foreground/[0.02] transition-colors">
                <div className="flex items-start gap-4">
                  {/* Avatar */}
                  <div
                    className={cn(
                      'w-7 h-7 flex-shrink-0 rounded-full flex items-center justify-center font-medium',
                      message.direction === 'outbound'
                        ? 'bg-whatsapp text-primary-foreground'
                        : 'bg-primary'
                    )}
                  >
                    {tx(message.contact_name[0])}
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-medium">{message.contact_name}</span>
                      <span className="text-xs text-muted-foreground">{message.contact_phone}</span>
                      {message.direction === 'outbound' ? (
                        <PaperAirplaneIcon className="w-3.5 h-3.5 text-muted-foreground" title={tx('Sent')} />
                      ) : (
                        <ChatBubbleLeftRightIcon
                          className="w-3.5 h-3.5 text-info"
                          title={tx('Received')}
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-2 mb-2">
                      <TypeIcon className="w-4 h-4 text-muted-foreground" />
                      {message.template_name && (
                        <span className="text-xs px-2 py-0.5 bg-primary/10 text-primary rounded">
                          {message.template_name}
                        </span>
                      )}
                    </div>

                    <p className="text-sm text-foreground line-clamp-2">{tx(message.content)}</p>

                    {message.error_message && (
                      <p className="text-xs text-danger mt-1">{message.error_message}</p>
                    )}
                  </div>

                  {/* Status & Time */}
                  <div className="text-end">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium',
                        status.bg,
                        status.color
                      )}
                    >
                      <StatusIcon className="w-3.5 h-3.5" />
                      {tx(status.label)}
                    </span>
                    <div className="text-xs text-muted-foreground mt-2">
                      {message.sent_at && new Date(message.sent_at).toLocaleString(dateLocale())}
                    </div>

                    {/* Delivery Timeline */}
                    {message.direction === 'outbound' && (
                      <div className="flex items-center justify-end gap-1 mt-2">
                        <TimelineDot active={!!message.sent_at} label={tx('Sent')} />
                        <TimelineLine active={!!message.delivered_at} />
                        <TimelineDot active={!!message.delivered_at} label={tx('Delivered')} />
                        <TimelineLine active={!!message.read_at} />
                        <TimelineDot active={!!message.read_at} label={tx('Read')} />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between p-4 border-t border-foreground/5">
          <span className="text-sm text-muted-foreground">
            {tx('Showing {{currentPage}}-{{currentPage2}} of {{count}}', { currentPage: (currentPage - 1) * pageSize + 1, currentPage2: Math.min(currentPage * pageSize, filteredMessages.length), count: filteredMessages.length })}
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="p-2 bg-card rounded-lg disabled:opacity-50 hover:bg-muted transition-colors"
            >
              <ChevronLeftIcon className="rtl-flip w-4 h-4" />
            </button>
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="p-2 bg-card rounded-lg disabled:opacity-50 hover:bg-muted transition-colors"
            >
              <ChevronRightIcon className="rtl-flip w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MiniStat({
  label,
  value,
  color = 'text-foreground',
}: {
  label: string;
  value: number;
  color?: string;
}) {
  return (
    <div className="bg-muted/50 rounded-xl border border-border p-3 text-center">
      <div className={cn('text-xl font-bold', color)}>{value}</div>
      <div className="text-xs text-muted-foreground">{tx(label)}</div>
    </div>
  );
}

function TimelineDot({ active, label }: { active: boolean; label: string }) {
  return (
    <div
      className={cn('w-2 h-2 rounded-full', active ? 'bg-whatsapp' : 'bg-muted')}
      title={tx(label)}
    />
  );
}

function TimelineLine({ active }: { active: boolean }) {
  return <div className={cn('w-3 h-0.5', active ? 'bg-whatsapp text-primary-foreground' : 'bg-muted')} />;
}
