/**
 * Tenant Profile (Super Admin Individual Tenant View)
 *
 * Detailed health profile for a specific tenant
 * Shows EMQ history, incidents, actions, and allows admin controls
 */

import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import {
  TrustStatusHeader,
  EmqScoreCard,
  EmqTimeline,
  EmqFixPlaybookPanel,
  KpiStrip,
  measuredEmq,
  toPlaybookItems,
  toTimelineEvents,
  type AutopilotMode,
  type Kpi,
} from '@/components/shared';
import {
  useTenant,
  useTenantUsage,
  useEmqScore,
  useAutopilotState,
  useEmqPlaybook,
  useEmqIncidents,
  useUpdateAutopilotMode,
  useSuspendTenant,
} from '@/api/hooks';
import { useToast } from '@/components/ui/use-toast';
import {
  ArrowLeftIcon,
  UserGroupIcon,
  CalendarIcon,
  Cog6ToothIcon,
  ClockIcon,
  ArrowPathIcon,
  ShieldExclamationIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { dateLocale, tx } from '@/i18n/tx';

type AdminAction = 'restrict' | 'support' | 'override';

// Confirmation dialog component
interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  confirmVariant?: 'danger' | 'warning' | 'primary';
  onConfirm: () => void;
  onCancel: () => void;
  isLoading?: boolean;
}

function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel,
  confirmVariant = 'primary',
  onConfirm,
  onCancel,
  isLoading = false,
}: ConfirmDialogProps) {
  if (!isOpen) return null;

  const variantStyles = {
    danger: 'bg-danger hover:bg-danger/80 text-white',
    warning: 'bg-warning hover:bg-warning/80 text-zinc-950',
    primary: 'bg-stratum-500 hover:bg-stratum-600 text-white',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" role="presentation" onClick={onCancel} />
      <div className="relative bg-surface-primary border border-foreground/10 rounded-2xl p-6 max-w-md w-full mx-4 shadow-xl">
        <button
          onClick={onCancel}
          aria-label={tx('Cancel')}
          className="absolute top-4 end-4 text-muted-foreground hover:text-foreground transition-colors"
        >
          <XMarkIcon className="w-5 h-5" />
        </button>
        <h3 className="text-lg font-semibold text-foreground mb-2">{tx(title)}</h3>
        <p className="text-muted-foreground mb-6">{tx(message)}</p>
        <div className="flex justify-end gap-3">
          <button
            onClick={onCancel}
            disabled={isLoading}
            className="px-4 py-2 rounded-lg bg-surface-secondary border border-foreground/10 text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
          >
            {tx('Cancel')}
          </button>
          <button
            onClick={onConfirm}
            disabled={isLoading}
            className={cn(
              'px-4 py-2 rounded-lg transition-colors disabled:opacity-50',
              variantStyles[confirmVariant]
            )}
          >
            {isLoading ? tx('Processing...') : tx(confirmLabel)}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function TenantProfile() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const tid = parseInt(tenantId || '', 10);

  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<'overview' | 'incidents' | 'actions' | 'settings'>(
    'overview'
  );

  // Confirmation dialog state
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    confirmVariant: 'danger' | 'warning' | 'primary';
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    confirmLabel: '',
    confirmVariant: 'primary',
    onConfirm: () => {},
  });

  // Date range
  const dateRange = {
    start: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    end: new Date().toISOString().split('T')[0],
  };

  // Fetch data
  const { data: tenantData } = useTenant(tid);
  const { data: emqData } = useEmqScore(tid);
  const { data: autopilotData, refetch: refetchAutopilot } = useAutopilotState(tid);
  const playbookQuery = useEmqPlaybook(tid);
  const { data: usage } = useTenantUsage(tid);
  const incidentsQuery = useEmqIncidents(
    tid,
    dateRange.start,
    dateRange.end
  );

  // Mutations
  const updateAutopilotModeMutation = useUpdateAutopilotMode(tid);
  const suspendTenantMutation = useSuspendTenant();

  const emqScore = measuredEmq(emqData);
  const autopilotMode = autopilotData?.mode ?? null;
  const tenantName = tenantData?.name ?? tx('Tenant {{id}}', { id: tenantId });
  const enabledFeatures = Object.entries(tenantData?.feature_flags ?? {})
    .filter(([, enabled]) => enabled === true)
    .map(([feature]) => feature);

  // Close confirmation dialog
  const closeConfirmDialog = () => {
    setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
  };

  // Handle autopilot mode override with confirmation
  const handleModeOverride = (newMode: AutopilotMode) => {
    if (newMode === autopilotMode) return;

    setConfirmDialog({
      isOpen: true,
      title: 'Override Autopilot Mode?',
      message: tx('Are you sure you want to change the autopilot mode from "{{autopilotMode}}" to "{{newMode}}"? This will override the automated mode selection.', { autopilotMode: tx(autopilotMode?.replace('_', ' ')) ?? tx('unknown'), newMode: tx(newMode.replace('_', ' ')) }),
      confirmLabel: 'Override Mode',
      confirmVariant: 'warning',
      onConfirm: async () => {
        try {
          await updateAutopilotModeMutation.mutateAsync({
            mode: newMode,
            reason: 'Admin manual override',
          });
          toast({
            title: tx('Mode Updated'),
            description: tx('Autopilot mode has been changed to {{newMode}}.', { newMode: tx(newMode.replace('_', ' ')) }),
          });
          refetchAutopilot();
        } catch (error) {
          toast({
            title: tx('Error'),
            description: error instanceof Error ? tx(error.message) : tx('Failed to update autopilot mode'),
            variant: 'destructive',
          });
        }
        closeConfirmDialog();
      },
    });
  };

  // Handle suspend tenant with confirmation
  const handleSuspendTenant = () => {
    setConfirmDialog({
      isOpen: true,
      title: 'Suspend Tenant?',
      message: tx('Are you sure you want to suspend "{{tenantName}}"? This will temporarily disable all access and automation for this tenant.', { tenantName }),
      confirmLabel: 'Suspend Tenant',
      confirmVariant: 'danger',
      onConfirm: async () => {
        try {
          await suspendTenantMutation.mutateAsync({
            id: tid,
            reason: 'Admin manual suspension',
          });
          toast({
            title: tx('Tenant Suspended'),
            description: tx('{{tenantName}} has been suspended.', { tenantName }),
          });
        } catch (error) {
          toast({
            title: tx('Error'),
            description: error instanceof Error ? tx(error.message) : tx('Failed to suspend tenant'),
            variant: 'destructive',
          });
        }
        closeConfirmDialog();
      },
    });
  };

  // Handle refresh action log
  const handleRefreshActionLog = async () => {
    try {
      await incidentsQuery.refetch();
      toast({
        title: tx('Refreshed'),
        description: tx('Action log has been refreshed.'),
      });
    } catch (error) {
      toast({
        title: tx('Error'),
        description: tx('Failed to refresh action log.'),
        variant: 'destructive',
      });
    }
  };

  const usageOf = (key: 'users' | 'campaigns' | 'connectors') =>
    usage ? `${usage.usage[key].current} / ${usage.usage[key].limit}` : '—';
  const kpis: Kpi[] = [
    { id: 'users', label: 'Users', value: usageOf('users') },
    { id: 'campaigns', label: 'Campaigns', value: usageOf('campaigns') },
    { id: 'connectors', label: 'Connectors', value: usageOf('connectors') },
  ];

  const playbook = toPlaybookItems(playbookQuery.data, emqScore);
  const timeline = toTimelineEvents(incidentsQuery.data);
  const timelineEmpty = incidentsQuery.isError
    ? tx('Incidents could not be loaded.')
    : 'No incidents in this period.';

  const handleAdminAction = (action: AdminAction) => {
    switch (action) {
      case 'support':
        toast({
          title: tx('Contact Support'),
          description: tx('Opening support ticket system...'),
        });
        // In production, this would open a support modal or redirect
        break;
      case 'override':
        setActiveTab('settings');
        toast({
          title: tx('Mode Override'),
          description: tx('Navigate to Admin Controls to override autopilot mode.'),
        });
        break;
      case 'restrict':
        toast({
          title: tx('Apply Restriction'),
          description: tx('Navigate to Admin Controls to manage restrictions.'),
        });
        setActiveTab('settings');
        break;
    }
  };

  const tabs = [
    { id: 'overview' as const, label: 'Overview' },
    { id: 'incidents' as const, label: 'Incidents' },
    { id: 'actions' as const, label: 'Action Log' },
    { id: 'settings' as const, label: 'Admin Controls' },
  ];

  return (
    <div className="space-y-6">
      {/* Back Link & Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link
            to="/dashboard/superadmin/tenants"
            className="p-2 rounded-lg bg-surface-secondary border border-foreground/10 text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeftIcon className="rtl-flip w-5 h-5" />
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-foreground">{tenantName}</h1>
              {tenantData && (
                <span className="px-2 py-1 rounded-full text-xs capitalize bg-stratum-500/10 text-stratum-400">
                  {tenantData.plan}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => handleAdminAction('support')}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-surface-secondary border border-foreground/10 text-muted-foreground hover:text-foreground transition-colors"
          >
            <UserGroupIcon className="w-4 h-4" />
            {tx('Contact Support')}
          </button>
          <button
            onClick={() => handleAdminAction('override')}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-warning/10 border border-warning/20 text-warning hover:bg-warning/20 transition-colors"
          >
            <ShieldExclamationIcon className="w-4 h-4" />
            {tx('Override Mode')}
          </button>
        </div>
      </div>

      {/* Trust Status */}
      <TrustStatusHeader
        emqScore={emqScore}
        autopilotMode={autopilotMode}
        onViewDetails={() => setActiveTab('incidents')}
      />

      {/* Tenant Info Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-surface-secondary border border-foreground/10">
          <div className="flex items-center gap-3 mb-2">
            <CalendarIcon className="w-5 h-5 text-muted-foreground" />
            <span className="text-muted-foreground">{tx('Customer Since')}</span>
          </div>
          <span className="text-foreground font-medium">
            {tenantData
              ? new Date(tenantData.created_at).toLocaleDateString(dateLocale('en-US'), {
                  month: 'short',
                  year: 'numeric',
                })
              : '—'}
          </span>
        </div>

        <div className="p-4 rounded-xl bg-surface-secondary border border-foreground/10">
          <div className="flex items-center gap-3 mb-2">
            <Cog6ToothIcon className="w-5 h-5 text-muted-foreground" />
            <span className="text-muted-foreground">{tx('Features')}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {enabledFeatures.length === 0 && (
              <span className="text-sm text-muted-foreground">
                {tenantData ? tx('None enabled') : '—'}
              </span>
            )}
            {enabledFeatures.map((feature) => (
              <span
                key={feature}
                className="px-2 py-1 rounded bg-stratum-500/10 text-stratum-400 text-xs"
              >
                {tx(feature)}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <KpiStrip kpis={kpis} />

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-foreground/10 pb-4">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              'px-4 py-2 rounded-lg transition-colors',
              activeTab === tab.id
                ? 'bg-stratum-500/10 text-stratum-400'
                : 'text-muted-foreground hover:text-foreground hover:bg-foreground/5'
            )}
          >
            {tx(tab.label)}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            {emqScore !== null && <EmqScoreCard score={emqScore} showDrivers={false} />}
            <EmqFixPlaybookPanel
              items={playbook}
              onItemClick={() => {}}
              onAssign={() => {}}
              maxItems={5}
              emptyMessage={
                playbookQuery.isError
                  ? tx('Fixes could not be loaded.')
                  : tx('No fixes recommended right now.')
              }
            />
          </div>
          <div>
            <EmqTimeline events={timeline} maxEvents={8} emptyMessage={tx(timelineEmpty)} />
          </div>
        </div>
      )}

      {activeTab === 'incidents' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-foreground">{tx('Incident History')}</h2>
            <span className="text-sm text-muted-foreground">{tx('Last 30 days')}</span>
          </div>

          <div className="rounded-2xl bg-surface-secondary border border-foreground/10 overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="border-b border-foreground/10">
                  <th className="text-start p-4 text-muted-foreground font-medium">{tx('Incident')}</th>
                  <th className="text-start p-4 text-muted-foreground font-medium">{tx('Platform')}</th>
                  <th className="text-start p-4 text-muted-foreground font-medium">{tx('Severity')}</th>
                  <th className="text-start p-4 text-muted-foreground font-medium">{tx('Reported')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/5">
                {timeline.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-8 text-center text-muted-foreground">
                      {tx(timelineEmpty)}
                    </td>
                  </tr>
                )}
                {timeline.map((event) => (
                  <tr key={event.id} className="hover:bg-foreground/5 transition-colors">
                    <td className="p-4">
                      <div className="font-medium text-foreground">{tx(event.title)}</div>
                      <div className="text-sm text-muted-foreground">{tx(event.description)}</div>
                    </td>
                    <td className="p-4 text-muted-foreground">{event.platform || '-'}</td>
                    <td className="p-4">
                      <span
                        className={cn(
                          'px-2 py-1 rounded-full text-xs font-medium',
                          event.severity === 'critical' && 'bg-danger/10 text-danger',
                          event.severity === 'high' && 'bg-orange-500/10 text-orange-400',
                          event.severity === 'medium' && 'bg-warning/10 text-warning',
                          event.severity === 'low' && 'bg-success/10 text-success'
                        )}
                      >
                        {tx(event.severity)}
                      </span>
                    </td>
                    <td className="p-4 text-muted-foreground">
                      {event.timestamp.toLocaleDateString(dateLocale())}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'actions' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-foreground">{tx('Action Log')}</h2>
            <button
              onClick={handleRefreshActionLog}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-surface-secondary border border-foreground/10 text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowPathIcon className="w-4 h-4" />
              {tx('Refresh')}
            </button>
          </div>

          <div className="rounded-2xl bg-surface-secondary border border-foreground/10 p-6">
            <div className="text-center text-muted-foreground py-8">
              <ClockIcon className="w-12 h-12 mx-auto mb-4 opacity-50" />
              <p>{tx('Action log will display automated and manual actions taken.')}</p>
              <p className="text-sm mt-2">{tx('Coming soon')}</p>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'settings' && (
        <div className="space-y-6">
          <h2 className="text-lg font-semibold text-foreground">{tx('Admin Controls')}</h2>

          {/* Mode Override */}
          <div className="rounded-2xl bg-surface-secondary border border-foreground/10 p-6">
            <h3 className="font-medium text-foreground mb-4">{tx('Autopilot Mode Override')}</h3>
            <p className="text-sm text-muted-foreground mb-4">
              {tx('Override the automated mode selection for this tenant. Use with caution.')}
            </p>
            <div className="flex flex-wrap gap-3">
              {(['normal', 'limited', 'cuts_only', 'frozen'] as AutopilotMode[]).map((mode) => (
                <button
                  key={mode}
                  onClick={() => handleModeOverride(mode)}
                  disabled={updateAutopilotModeMutation.isPending}
                  className={cn(
                    'px-4 py-2 rounded-lg border transition-colors disabled:opacity-50',
                    autopilotMode === mode
                      ? 'bg-stratum-500/10 border-stratum-500 text-stratum-400'
                      : 'bg-surface-tertiary border-foreground/10 text-muted-foreground hover:text-foreground'
                  )}
                >
                  {tx(mode.replace('_', ' '))}
                </button>
              ))}
            </div>
          </div>

          {/* Danger Zone */}
          <div className="rounded-2xl bg-danger/5 border border-danger/20 p-6">
            <h3 className="font-medium text-danger mb-4">{tx('Danger Zone')}</h3>
            <div className="flex items-center justify-between">
              <div>
                <span className="text-foreground">{tx('Suspend Tenant')}</span>
                <p className="text-sm text-muted-foreground">
                  {tx('Temporarily disable all access and automation')}
                </p>
              </div>
              <button
                onClick={handleSuspendTenant}
                disabled={suspendTenantMutation.isPending}
                className="px-4 py-2 rounded-lg bg-danger/10 border border-danger/20 text-danger hover:bg-danger/20 transition-colors disabled:opacity-50"
              >
                {suspendTenantMutation.isPending ? tx('Suspending...') : tx('Suspend')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={tx(confirmDialog.title)}
        message={tx(confirmDialog.message)}
        confirmLabel={tx(confirmDialog.confirmLabel)}
        confirmVariant={confirmDialog.confirmVariant}
        onConfirm={confirmDialog.onConfirm}
        onCancel={closeConfirmDialog}
        isLoading={updateAutopilotModeMutation.isPending || suspendTenantMutation.isPending}
      />
    </div>
  );
}
