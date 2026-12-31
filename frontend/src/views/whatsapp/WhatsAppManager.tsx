/**
 * WhatsApp Manager - Main Dashboard
 * Comprehensive WhatsApp Business management interface
 */

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  ChatBubbleLeftRightIcon,
  UserGroupIcon,
  DocumentTextIcon,
  MegaphoneIcon,
  ClockIcon,
  ChartBarIcon,
  CheckCircleIcon,
  ExclamationCircleIcon,
  PaperAirplaneIcon,
} from '@heroicons/react/24/outline';
import { cn } from '@/lib/utils';
import { whatsappApi } from '@/services/api';
import WhatsAppContacts from './WhatsAppContacts';
import WhatsAppTemplates from './WhatsAppTemplates';
import WhatsAppBroadcast from './WhatsAppBroadcast';
import WhatsAppMessages from './WhatsAppMessages';
import { tx } from '@/i18n/tx';

type TabId = 'overview' | 'contacts' | 'templates' | 'broadcast' | 'messages';

interface WhatsAppContact {
  opt_in_status: string;
  [key: string]: unknown;
}

interface WhatsAppTemplate {
  status: string;
  [key: string]: unknown;
}

interface WhatsAppMessage {
  status: string;
  [key: string]: unknown;
}

interface TabConfig {
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
}

const tabs: TabConfig[] = [
  {
    id: 'overview',
    label: 'Overview',
    icon: ChartBarIcon,
    description: 'Dashboard & Analytics',
  },
  {
    id: 'contacts',
    label: 'Contacts',
    icon: UserGroupIcon,
    description: 'Manage Recipients',
  },
  {
    id: 'templates',
    label: 'Templates',
    icon: DocumentTextIcon,
    description: 'Message Templates',
  },
  {
    id: 'broadcast',
    label: 'Broadcast',
    icon: MegaphoneIcon,
    description: 'Send Campaigns',
  },
  {
    id: 'messages',
    label: 'Messages',
    icon: ClockIcon,
    description: 'Message History',
  },
];

const emptyStats = {
  totalContacts: 0,
  optedIn: 0,
  optedOut: 0,
  templates: 0,
  approvedTemplates: 0,
  pendingTemplates: 0,
  messagesSent: 0,
  messagesDelivered: 0,
  messagesRead: 0,
  broadcastsThisMonth: 0,
};

export default function WhatsAppManager() {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [stats, setStats] = useState(emptyStats);

  // Fetch overview stats from backend
  useEffect(() => {
    async function loadStats() {
      try {
        const [contactsRes, templatesRes, messagesRes] = await Promise.allSettled([
          whatsappApi.listContacts({ page_size: 1 }),
          whatsappApi.listTemplates({ page_size: 1 }),
          whatsappApi.listMessages({ page_size: 1 }),
        ]);

        const newStats = { ...emptyStats };

        if (contactsRes.status === 'fulfilled' && contactsRes.value?.data) {
          const data = contactsRes.value.data;
          newStats.totalContacts = data.total || data.items?.length || 0;
          if (data.items) {
            const items = data.items as unknown as WhatsAppContact[];
            newStats.optedIn = items.filter((c) => c.opt_in_status === 'opted_in').length;
            newStats.optedOut = items.filter((c) => c.opt_in_status === 'opted_out').length;
          }
        }

        if (templatesRes.status === 'fulfilled' && templatesRes.value?.data) {
          const data = templatesRes.value.data;
          newStats.templates = data.total || data.items?.length || 0;
          if (data.items) {
            const items = data.items as unknown as WhatsAppTemplate[];
            newStats.approvedTemplates = items.filter((t) => t.status === 'approved').length;
            newStats.pendingTemplates = items.filter((t) => t.status === 'pending').length;
          }
        }

        if (messagesRes.status === 'fulfilled' && messagesRes.value?.data) {
          const data = messagesRes.value.data;
          newStats.messagesSent = data.total || data.items?.length || 0;
          if (data.items) {
            const items = data.items as unknown as WhatsAppMessage[];
            newStats.messagesDelivered = items.filter((m) => ['delivered', 'read'].includes(m.status)).length;
            newStats.messagesRead = items.filter((m) => m.status === 'read').length;
          }
        }

        setStats(newStats);
      } catch {
        // Keep default empty stats
      }
    }
    loadStats();
  }, []);

  const renderContent = () => {
    switch (activeTab) {
      case 'contacts':
        return <WhatsAppContacts />;
      case 'templates':
        return <WhatsAppTemplates />;
      case 'broadcast':
        return <WhatsAppBroadcast />;
      case 'messages':
        return <WhatsAppMessages />;
      default:
        return <OverviewDashboard stats={stats} onNavigate={setActiveTab} />;
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground p-6">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 rounded-xl bg-gradient-to-br from-[#25D366] to-[#128C7E]">
            <ChatBubbleLeftRightIcon className="w-6 h-6 text-foreground" />
          </div>
          <h1 className="text-2xl font-bold">{tx('WhatsApp Business Manager')}</h1>
        </div>
        <p className="text-gray-400">{tx('Manage contacts, templates, and broadcast campaigns')}</p>
      </div>

      {/* Tab Navigation */}
      <div className="flex gap-2 mb-6 overflow-x-auto pb-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'flex items-center gap-2 px-4 py-3 rounded-xl transition-colors whitespace-nowrap',
                isActive
                  ? 'bg-gradient-to-r from-[#25D366] to-[#128C7E] text-foreground shadow-lg shadow-[#25D366]/20'
                  : 'bg-muted/50 text-gray-400 hover:text-foreground hover:bg-card border border-foreground/5'
              )}
            >
              <Icon className="w-5 h-5" />
              <span className="font-medium">{tx(tab.label)}</span>
            </button>
          );
        })}
      </div>

      {/* Content */}
      <motion.div
        key={activeTab}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
      >
        {renderContent()}
      </motion.div>
    </div>
  );
}

// Overview Dashboard Component
function OverviewDashboard({
  stats,
  onNavigate,
}: {
  stats: typeof emptyStats;
  onNavigate: (tab: TabId) => void;
}) {
  const deliveryRate = ((stats.messagesDelivered / stats.messagesSent) * 100).toFixed(1);
  const readRate = ((stats.messagesRead / stats.messagesDelivered) * 100).toFixed(1);
  const optInRate = ((stats.optedIn / stats.totalContacts) * 100).toFixed(1);

  return (
    <div className="space-y-6">
      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title={tx('Total Contacts')}
          value={stats.totalContacts.toLocaleString()}
          subtitle={tx('{{rate}}% opted in', { rate: optInRate })}
          icon={UserGroupIcon}
          color="cyan"
          onClick={() => onNavigate('contacts')}
        />
        <StatCard
          title={tx('Templates')}
          value={stats.templates.toString()}
          subtitle={tx('{{approvedTemplates}} approved, {{pendingTemplates}} pending', { approvedTemplates: stats.approvedTemplates, pendingTemplates: stats.pendingTemplates })}
          icon={DocumentTextIcon}
          color="purple"
          onClick={() => onNavigate('templates')}
        />
        <StatCard
          title={tx('Messages Sent')}
          value={stats.messagesSent.toLocaleString()}
          subtitle={tx('{{rate}}% delivered', { rate: deliveryRate })}
          icon={PaperAirplaneIcon}
          color="green"
          onClick={() => onNavigate('messages')}
        />
        <StatCard
          title={tx('Broadcasts')}
          value={stats.broadcastsThisMonth.toString()}
          subtitle={tx('This month')}
          icon={MegaphoneIcon}
          color="orange"
          onClick={() => onNavigate('broadcast')}
        />
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <QuickActionCard
          title={tx('Create Template')}
          description={tx('Design a new message template for Meta approval')}
          icon={DocumentTextIcon}
          onClick={() => onNavigate('templates')}
          color="purple"
        />
        <QuickActionCard
          title={tx('Send Broadcast')}
          description={tx('Send approved template to multiple contacts')}
          icon={MegaphoneIcon}
          onClick={() => onNavigate('broadcast')}
          color="green"
        />
        <QuickActionCard
          title={tx('Import Contacts')}
          description={tx('Bulk import contacts from CSV or manually')}
          icon={UserGroupIcon}
          onClick={() => onNavigate('contacts')}
          color="cyan"
        />
      </div>

      {/* Message Stats */}
      <div className="bg-muted/50 rounded-2xl border border-foreground/5 p-6">
        <h3 className="text-lg font-semibold mb-4">{tx('Message Delivery Performance')}</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-gray-400">{tx('Delivery Rate')}</span>
              <span className="text-success font-medium">{deliveryRate}%</span>
            </div>
            <div className="h-2 bg-card rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#25D366] to-[#128C7E] rounded-full"
                style={{ width: `${deliveryRate}%` }}
              />
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-gray-400">{tx('Read Rate')}</span>
              <span className="text-cyan-400 font-medium">{readRate}%</span>
            </div>
            <div className="h-2 bg-card rounded-full overflow-hidden">
              <div
                className="h-full bg-cyan-500 rounded-full"
                style={{ width: `${readRate}%` }}
              />
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-gray-400">{tx('Opt-in Rate')}</span>
              <span className="text-purple-400 font-medium">{optInRate}%</span>
            </div>
            <div className="h-2 bg-card rounded-full overflow-hidden">
              <div
                className="h-full bg-purple-500 rounded-full"
                style={{ width: `${optInRate}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Template Status */}
      <div className="bg-muted/50 rounded-2xl border border-foreground/5 p-6">
        <h3 className="text-lg font-semibold mb-4">{tx('Template Status')}</h3>
        <div className="space-y-3">
          <StatusRow
            icon={CheckCircleIcon}
            label={tx('Approved Templates')}
            value={stats.approvedTemplates}
            color="green"
          />
          <StatusRow
            icon={ClockIcon}
            label={tx('Pending Approval')}
            value={stats.pendingTemplates}
            color="yellow"
          />
          <StatusRow
            icon={ExclamationCircleIcon}
            label={tx('Rejected Templates')}
            value={0}
            color="red"
          />
        </div>
      </div>
    </div>
  );
}

// Stat Card Component
function StatCard({
  title,
  value,
  subtitle,
  icon: Icon,
  color,
  onClick,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  color: 'cyan' | 'purple' | 'green' | 'orange';
  onClick: () => void;
}) {
  const colorClasses = {
    cyan: 'from-cyan-500/20 to-cyan-500/5 border-cyan-500/20',
    purple: 'from-purple-500/20 to-purple-500/5 border-purple-500/20',
    green: 'from-[#25D366]/20 to-[#25D366]/5 border-success/20',
    orange: 'from-orange-500/20 to-orange-500/5 border-orange-500/20',
  };

  const iconColors = {
    cyan: 'text-cyan-400',
    purple: 'text-purple-400',
    green: 'text-success',
    orange: 'text-orange-400',
  };

  return (
    <button
      onClick={onClick}
      className={cn(
        'bg-gradient-to-br rounded-2xl border p-6 text-start transition-transform transition-colors hover:scale-[1.02] hover:shadow-lg',
        colorClasses[color]
      )}
    >
      <div className="flex items-start justify-between mb-4">
        <Icon className={cn('w-6 h-6', iconColors[color])} />
      </div>
      <div className="text-3xl font-bold mb-1">{tx(value)}</div>
      <div className="text-sm text-gray-400">{tx(title)}</div>
      <div className="text-xs text-gray-500 mt-1">{tx(subtitle)}</div>
    </button>
  );
}

// Quick Action Card
function QuickActionCard({
  title,
  description,
  icon: Icon,
  onClick,
  color,
}: {
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  color: 'cyan' | 'purple' | 'green';
}) {
  const colorClasses = {
    cyan: 'hover:border-cyan-500/30 group-hover:text-cyan-400',
    purple: 'hover:border-purple-500/30 group-hover:text-purple-400',
    green: 'hover:border-success/30 group-hover:text-success',
  };

  return (
    <button
      onClick={onClick}
      className={cn(
        'group bg-muted/50 rounded-2xl border border-foreground/5 p-6 text-start transition-colors hover:bg-card',
        colorClasses[color]
      )}
    >
      <Icon className="w-6 h-6 text-gray-400 group-hover:text-current transition-colors mb-4" />
      <h4 className="font-semibold mb-1">{tx(title)}</h4>
      <p className="text-sm text-gray-500">{tx(description)}</p>
    </button>
  );
}

// Status Row
function StatusRow({
  icon: Icon,
  label,
  value,
  color,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
  color: 'green' | 'yellow' | 'red';
}) {
  const colorClasses = {
    green: 'text-green-400',
    yellow: 'text-yellow-400',
    red: 'text-red-400',
  };

  return (
    <div className="flex items-center justify-between py-2 border-b border-foreground/5 last:border-0">
      <div className="flex items-center gap-3">
        <Icon className={cn('w-5 h-5', colorClasses[color])} />
        <span className="text-gray-300">{tx(label)}</span>
      </div>
      <span className="font-medium">{tx(value)}</span>
    </div>
  );
}
