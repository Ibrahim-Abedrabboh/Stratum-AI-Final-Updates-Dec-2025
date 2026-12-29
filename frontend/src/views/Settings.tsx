import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Bell,
  Building,
  Check,
  ChevronDown,
  ChevronRight,
  CreditCard,
  DollarSign,
  Download,
  Eye,
  EyeOff,
  Gauge,
  Link2,
  Loader2,
  Palette,
  Save,
  Shield,
  Trash2,
  User,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTheme, type Theme } from '@/components/primitives/theme/ThemeProvider';
import IntegrationsHub from '@/views/tenant/IntegrationsHub';
import apiClient from '@/api/client';
import { useTenantStore } from '@/stores/tenantStore';
import { useExportData, useRequestDeletion } from '@/api/hooks';
import { useCurrentUser, useUpdatePreferences } from '@/api/auth';
import { useMetricVisibility, useUpdateMetricVisibility } from '@/api/dashboard';
import { useToast } from '@/components/ui/use-toast';
import { useFeatureFlagsStore, defaultFeatures } from '@/stores/featureFlagsStore';
import { useFeatureFlags, useUpdateFeatureFlags } from '@/api/featureFlags';
import {
  useBillingOverview,
  useInvoices,
  useCreatePortal,
  useCancelSubscription,
  useReactivateSubscription,
} from '@/api/payments';
import { useAvailableTiers, useTierComparison } from '@/api/tier';
import {
  METRIC_REGISTRY,
  METRIC_CATEGORIES,
  METRIC_LABELS,
  type MetricCategory,
  type MetricDefinition,
} from '@/constants/metrics';
import {
  PlatformSetupModal,
  getPlatformById,
  type PlatformCredentialConfig,
} from '@/components/integrations/PlatformSetupModal';

type SettingsTab =
  | 'profile'
  | 'organization'
  | 'notifications'
  | 'security'
  | 'integrations'
  | 'preferences'
  | 'billing'
  | 'gdpr'
  | 'trust-engine';

const VALID_TABS: ReadonlySet<SettingsTab> = new Set([
  'profile',
  'organization',
  'notifications',
  'security',
  'integrations',
  'preferences',
  'billing',
  'gdpr',
  'trust-engine',
]);

export function Settings() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { tab: tabParam } = useParams<{ tab: string }>();

  // Derive active tab from URL — unknown / missing falls back to profile.
  // Tab clicks navigate to update the URL, so back/forward and direct
  // links work the way users expect.
  const activeTab: SettingsTab =
    tabParam && VALID_TABS.has(tabParam as SettingsTab) ? (tabParam as SettingsTab) : 'profile';
  const setActiveTab = (next: SettingsTab) => navigate(`/dashboard/settings/${next}`);
  const tabs = [
    { id: 'profile', label: t('settings.profile'), icon: User },
    { id: 'organization', label: t('settings.organization'), icon: Building },
    { id: 'notifications', label: t('settings.notifications'), icon: Bell },
    { id: 'security', label: t('settings.security'), icon: Shield },
    { id: 'integrations', label: t('settings.integrations'), icon: Link2 },
    { id: 'preferences', label: t('settings.preferences'), icon: Palette },
    { id: 'billing', label: t('settings.billing'), icon: CreditCard },
    { id: 'gdpr', label: t('settings.gdpr'), icon: Download },
    { id: 'trust-engine', label: 'Trust Engine', icon: Gauge },
  ] as const;

  const renderTabContent = () => {
    switch (activeTab) {
      case 'profile':
        return <ProfileSettings />;
      case 'organization':
        return <OrganizationSettings />;
      case 'notifications':
        return <NotificationSettings />;
      case 'security':
        return <SecuritySettings />;
      case 'integrations':
        // Consolidated entry point: render the unified IntegrationsHub
        // (ad platforms / CRM / server-side tracking / outbound).
        // Legacy analytics-tags + webhooks UI from `IntegrationSettings`
        // is still reachable via the "Outbound" section's
        // /dashboard/integration-hub link inside IntegrationsHub.
        return <IntegrationsHub />;
      case 'preferences':
        return <PreferenceSettings />;
      case 'billing':
        return <BillingSettings />;
      case 'gdpr':
        return <GDPRSettings />;
      case 'trust-engine':
        return <TrustEngineSettings />;
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header. Each tab saves its own changes. */}
      <div>
        <h1 className="text-2xl font-bold">{t('settings.title')}</h1>
        <p className="text-muted-foreground">{t('settings.subtitle')}</p>
      </div>

      <div className="flex gap-6">
        {/* Sidebar Navigation */}
        <div className="w-64 flex-shrink-0">
          <nav className="space-y-1">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as SettingsTab)}
                  className={cn(
                    'w-full flex items-center gap-3 px-4 py-3 rounded-lg text-left transition-colors',
                    activeTab === tab.id
                      ? 'bg-primary/10 text-primary font-medium'
                      : 'hover:bg-muted text-muted-foreground'
                  )}
                >
                  <Icon className="w-5 h-5" />
                  <span>{tab.label}</span>
                  {activeTab === tab.id && <ChevronRight className="w-4 h-4 ml-auto" />}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Content Area */}
        <div className="flex-1 rounded-xl border bg-card p-6">{renderTabContent()}</div>
      </div>
    </div>
  );
}

function ProfileSettings() {
  const { t } = useTranslation();
  const { toast } = useToast();
  // Get user data from tenant store
  const user = useTenantStore((state) => state.user);
  const setUser = useTenantStore((state) => state.setUser);

  const fullName = user?.full_name || '';
  const nameParts = fullName.split(' ');
  const [firstName, setFirstName] = useState(nameParts[0] || '');
  const [lastName, setLastName] = useState(nameParts.slice(1).join(' ') || '');
  const initials = `${firstName[0] || '?'}${lastName[0] || ''}`;
  const email = user?.email || '';
  const role = user?.role || 'analyst';
  const [timezoneVal, setTimezoneVal] = useState(user?.timezone || 'America/New_York');
  const [profileSaving, setProfileSaving] = useState(false);

  const handleProfileSave = async () => {
    setProfileSaving(true);
    try {
      const newFullName = `${firstName} ${lastName}`.trim();
      await apiClient.patch('/users/me', {
        full_name: newFullName,
        timezone: timezoneVal,
      });
      // Update local store
      if (user && setUser) {
        setUser({ ...user, full_name: newFullName, timezone: timezoneVal });
      }
      toast({ title: 'Profile saved', description: 'Your changes have been saved.' });
    } catch {
      toast({ title: 'Error', description: 'Failed to save profile.', variant: 'destructive' });
    } finally {
      setProfileSaving(false);
    }
  };

  // Format role for display
  const formatRole = (role: string) => {
    const roleLabels: Record<string, string> = {
      superadmin: 'Super Admin',
      admin: 'Admin',
      manager: 'Manager',
      media_buyer: 'Media Buyer',
      analyst: 'Analyst',
      account_manager: 'Account Manager',
      viewer: 'Viewer',
    };
    return roleLabels[role] || role;
  };

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">{t('settings.profileSettings')}</h2>

      <div className="flex items-center gap-6">
        <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center text-2xl font-bold text-primary">
          {user?.avatar_url ? (
            <img
              src={user.avatar_url}
              alt={fullName}
              className="w-full h-full rounded-full object-cover"
              loading="lazy"
              decoding="async"
            />
          ) : (
            initials.toUpperCase()
          )}
        </div>
        <div>
          <button className="px-4 py-2 rounded-lg border hover:bg-muted transition-colors text-sm">
            {t('settings.changeAvatar')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="text-sm font-medium mb-2 block">{t('settings.firstName')}</label>
          <input
            type="text"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
        <div>
          <label className="text-sm font-medium mb-2 block">{t('settings.lastName')}</label>
          <input
            type="text"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
      </div>

      <div>
        <label className="text-sm font-medium mb-2 block">{t('settings.email')}</label>
        <input
          type="email"
          defaultValue={email}
          disabled
          className="w-full px-4 py-2 rounded-lg border bg-muted text-muted-foreground"
        />
      </div>

      <div>
        <label className="text-sm font-medium mb-2 block">{t('settings.role')}</label>
        <input
          type="text"
          value={formatRole(role)}
          disabled
          className="w-full px-4 py-2 rounded-lg border bg-muted text-muted-foreground"
        />
      </div>

      <div>
        <label className="text-sm font-medium mb-2 block">{t('settings.timezone')}</label>
        <select
          value={timezoneVal}
          onChange={(e) => setTimezoneVal(e.target.value)}
          className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
        >
          <option value="America/New_York">Eastern Time (ET)</option>
          <option value="America/Chicago">Central Time (CT)</option>
          <option value="America/Denver">Mountain Time (MT)</option>
          <option value="America/Los_Angeles">Pacific Time (PT)</option>
          <option value="Europe/London">Greenwich Mean Time (GMT)</option>
          <option value="Europe/Kyiv">Eastern European Time (EET)</option>
          <option value="Asia/Riyadh">Arabia Standard Time (AST)</option>
          <option value="Asia/Dubai">Gulf Standard Time (GST)</option>
        </select>
      </div>

      <div className="pt-4">
        <button
          onClick={handleProfileSave}
          disabled={profileSaving}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
        >
          {profileSaving ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          Save Profile
        </button>
      </div>
    </div>
  );
}

function OrganizationSettings() {
  const { t } = useTranslation();
  const { toast } = useToast();
  // Get tenant data from store
  const tenant = useTenantStore((state) => state.tenant);

  const setTenant = useTenantStore((state) => state.setTenant);
  const [companyName, setCompanyName] = useState(tenant?.name || '');
  const [savingName, setSavingName] = useState(false);

  const handleSaveName = async () => {
    if (!tenant) return;
    const name = companyName.trim();
    setSavingName(true);
    try {
      await apiClient.patch(`/tenants/${tenant.id}`, { name });
      setTenant({ ...tenant, name });
      toast({ title: 'Organization saved' });
    } catch {
      toast({
        title: 'Organization not saved',
        description: 'The company name was not changed. Try again.',
        variant: 'destructive',
      });
    } finally {
      setSavingName(false);
    }
  };

  const industry = tenant?.settings?.industry || 'ecommerce';
  const plan = tenant?.plan || 'pro';
  const maxUsers = tenant?.max_users || 10;

  // State for users management
  const [teamMembers, setTeamMembers] = useState<
    Array<{ id: number; email: string; role: string; is_active: boolean }>
  >([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('analyst');
  const [isInviting, setIsInviting] = useState(false);
  const [removingUserId, setRemovingUserId] = useState<number | null>(null);

  // Fetch team members
  const fetchTeamMembers = async () => {
    try {
      setIsLoading(true);
      const { apiClient } = await import('@/api/client');
      const response = await apiClient.get('/users');
      if (response.data.success) {
        setTeamMembers(response.data.data);
      }
    } catch (error) {
      // Error handled - showing empty state
      setTeamMembers([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchTeamMembers();
  }, []);

  // Invite new user
  const handleInvite = async () => {
    if (!inviteEmail) return;
    setIsInviting(true);
    try {
      const { apiClient } = await import('@/api/client');
      const response = await apiClient.post('/users/invite', {
        email: inviteEmail,
        role: inviteRole,
      });
      if (response.data.success) {
        setTeamMembers([...teamMembers, response.data.data]);
        setShowInviteModal(false);
        setInviteEmail('');
        setInviteRole('analyst');
        toast({
          title: 'Success',
          description: 'Invitation sent successfully',
        });
      }
    } catch (error: unknown) {
      const axiosErr = error as { response?: { data?: { detail?: string } } };
      toast({
        title: 'Error',
        description: axiosErr.response?.data?.detail || 'Failed to invite user',
        variant: 'destructive',
      });
    } finally {
      setIsInviting(false);
    }
  };

  // Remove user
  const handleRemove = async (userId: number) => {
    if (!confirm('Are you sure you want to remove this user?')) return;
    setRemovingUserId(userId);
    try {
      const { apiClient } = await import('@/api/client');
      const response = await apiClient.delete(`/users/${userId}`);
      if (response.data.success) {
        setTeamMembers(teamMembers.filter((m) => m.id !== userId));
      }
    } catch (error: unknown) {
      const axiosErr = error as { response?: { data?: { detail?: string } } };
      alert(axiosErr.response?.data?.detail || 'Failed to remove user');
    } finally {
      setRemovingUserId(null);
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">{t('settings.organizationSettings')}</h2>

      <div>
        <label htmlFor="company-name" className="text-sm font-medium mb-2 block">
          {t('settings.companyName')}
        </label>
        <div className="flex gap-2">
          <input
            id="company-name"
            type="text"
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <button
            type="button"
            onClick={handleSaveName}
            disabled={
              !tenant ||
              savingName ||
              companyName.trim().length < 2 ||
              companyName.trim() === tenant.name
            }
            className="flex-shrink-0 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            Save organization
          </button>
        </div>
      </div>

      <div>
        <label className="text-sm font-medium mb-2 block">{t('settings.industry')}</label>
        <select
          defaultValue={industry}
          disabled
          className="w-full px-4 py-2 rounded-lg border bg-muted text-muted-foreground"
        >
          <option value="ecommerce">E-commerce</option>
          <option value="saas">SaaS</option>
          <option value="retail">Retail</option>
          <option value="finance">Finance</option>
          <option value="healthcare">Healthcare</option>
        </select>
      </div>

      <div className="p-4 rounded-lg border bg-muted/30">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-medium capitalize">{plan} Plan</p>
            <p className="text-sm text-muted-foreground">Max {maxUsers} team members</p>
          </div>
          <span className="px-2 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium">
            Active
          </span>
        </div>
      </div>

      <div>
        <label className="text-sm font-medium mb-2 block">{t('settings.teamMembers')}</label>
        <div className="space-y-2">
          {isLoading ? (
            <div className="flex items-center justify-center p-4">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            teamMembers.map((member) => (
              <div
                key={member.id}
                className="flex items-center justify-between p-3 rounded-lg border"
              >
                <div className="flex items-center gap-3">
                  <span className="text-sm">{member.email}</span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-muted capitalize">
                    {member.role}
                  </span>
                </div>
                <button
                  onClick={() => handleRemove(member.id)}
                  disabled={removingUserId === member.id}
                  className="text-sm text-red-500 hover:underline disabled:opacity-50"
                >
                  {removingUserId === member.id ? 'Removing...' : 'Remove'}
                </button>
              </div>
            ))
          )}
        </div>
        <button
          onClick={() => setShowInviteModal(true)}
          className="mt-3 text-sm text-primary hover:underline"
        >
          + {t('settings.inviteMember')}
        </button>
      </div>

      {/* Invite Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-background p-6 rounded-xl border shadow-lg max-w-md w-full mx-4">
            <h3 className="text-lg font-semibold mb-4">Invite Team Member</h3>
            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium mb-1 block">Email</label>
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="colleague@company.com"
                  className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">Role</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="admin">Admin - Full access to all features</option>
                  <option value="manager">Manager - Manage campaigns and team</option>
                  <option value="analyst">Analyst - View reports and analytics</option>
                  <option value="viewer">Viewer - Read-only access</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowInviteModal(false)}
                className="px-4 py-2 text-sm rounded-lg border hover:bg-muted"
              >
                Cancel
              </button>
              <button
                onClick={handleInvite}
                disabled={!inviteEmail || isInviting}
                className="px-4 py-2 text-sm rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {isInviting ? 'Inviting...' : 'Send Invite'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const NOTIFICATION_DEFAULTS = {
  emailAlerts: true,
  pushNotifications: true,
  weeklyDigest: true,
  campaignAlerts: true,
  budgetAlerts: true,
  performanceAlerts: false,
};

function NotificationSettings() {
  const { t } = useTranslation();
  const { data: user } = useCurrentUser();
  const updatePreferences = useUpdatePreferences();
  const { toast } = useToast();
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const statusTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const savedNotifications = (user?.preferences as Record<string, unknown>)?.notifications as
    | Record<string, boolean>
    | undefined;

  const [notifications, setNotifications] = useState({
    ...NOTIFICATION_DEFAULTS,
    ...savedNotifications,
  });

  // Sync state when user data loads or changes
  useEffect(() => {
    if (savedNotifications) {
      setNotifications((prev) => ({ ...prev, ...savedNotifications }));
    }
  }, [savedNotifications]);

  const persistNotifications = useCallback(
    (updated: Record<string, boolean>) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        setSaveStatus('saving');
        const existingPrefs = (user?.preferences as Record<string, unknown>) ?? {};
        updatePreferences.mutate(
          { ...existingPrefs, notifications: updated },
          {
            onSuccess: () => {
              setSaveStatus('saved');
              if (statusTimeoutRef.current) clearTimeout(statusTimeoutRef.current);
              statusTimeoutRef.current = setTimeout(() => setSaveStatus('idle'), 2000);
            },
            onError: () => {
              setSaveStatus('idle');
              toast({
                title: 'Error',
                description: 'Failed to save notification preferences.',
                variant: 'destructive',
              });
            },
          }
        );
      }, 500);
    },
    [user?.preferences, updatePreferences, toast]
  );

  const handleToggle = (key: string) => {
    const updated = { ...notifications, [key]: !notifications[key as keyof typeof notifications] };
    setNotifications(updated);
    persistNotifications(updated);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{t('settings.notificationSettings')}</h2>
        {saveStatus !== 'idle' && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {saveStatus === 'saving' ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Check className="w-3 h-3 text-green-500" />
                Saved
              </>
            )}
          </span>
        )}
      </div>

      <div className="space-y-4">
        {Object.entries(notifications).map(([key, value]) => (
          <div key={key} className="flex items-center justify-between p-4 rounded-lg border">
            <div>
              <p className="font-medium">{t(`settings.${key}`)}</p>
              <p className="text-sm text-muted-foreground">{t(`settings.${key}Desc`)}</p>
            </div>
            <button
              onClick={() => handleToggle(key)}
              className={cn(
                'relative w-12 h-6 rounded-full transition-colors',
                value ? 'bg-primary' : 'bg-muted'
              )}
            >
              <span
                className={cn(
                  'absolute top-1 w-4 h-4 bg-white rounded-full transition-transform',
                  value ? 'translate-x-7' : 'translate-x-1'
                )}
              />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function SecuritySettings() {
  const { t } = useTranslation();
  // MFA State
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [mfaLoading, setMfaLoading] = useState(false);
  const [mfaSetupData, setMfaSetupData] = useState<{
    secret: string;
    qr_code_base64: string;
    provisioning_uri: string;
  } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBackupCodes, setMfaBackupCodes] = useState<string[]>([]);
  const [mfaError, setMfaError] = useState('');
  const [mfaStep, setMfaStep] = useState<'idle' | 'setup' | 'verify' | 'done' | 'disable'>('idle');

  // Fetch MFA status on mount
  useEffect(() => {
    const fetchMfaStatus = async () => {
      try {
        const res = await apiClient.get('/mfa/status');
        const data = res.data?.data || res.data;
        setMfaEnabled(data?.enabled === true);
      } catch {
        // MFA not available or not authenticated
      }
    };
    fetchMfaStatus();
  }, []);

  const handleMfaSetup = async () => {
    setMfaLoading(true);
    setMfaError('');
    try {
      const res = await apiClient.post('/mfa/setup');
      const data = res.data?.data || res.data;
      setMfaSetupData(data);
      setMfaStep('setup');
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { detail?: string } } };
      setMfaError(axiosErr.response?.data?.detail || 'Failed to start MFA setup');
    } finally {
      setMfaLoading(false);
    }
  };

  const handleMfaVerify = async () => {
    if (mfaCode.length < 6) {
      setMfaError('Please enter a 6-digit code');
      return;
    }
    setMfaLoading(true);
    setMfaError('');
    try {
      const res = await apiClient.post('/mfa/verify', { code: mfaCode });
      const data = res.data?.data || res.data;
      if (data?.success) {
        setMfaBackupCodes(data.backup_codes || []);
        setMfaEnabled(true);
        setMfaStep('done');
      } else {
        setMfaError(data?.message || 'Invalid code. Try again.');
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { detail?: string } } };
      setMfaError(axiosErr.response?.data?.detail || 'Verification failed');
    } finally {
      setMfaLoading(false);
      setMfaCode('');
    }
  };

  const handleMfaDisable = async () => {
    if (mfaCode.length < 6) {
      setMfaError('Please enter your 6-digit code');
      return;
    }
    setMfaLoading(true);
    setMfaError('');
    try {
      const res = await apiClient.post('/mfa/disable', { code: mfaCode });
      const data = res.data?.data || res.data;
      if (data?.success) {
        setMfaEnabled(false);
        setMfaStep('idle');
        setMfaSetupData(null);
      } else {
        setMfaError(data?.message || 'Invalid code. MFA not disabled.');
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { detail?: string } } };
      setMfaError(axiosErr.response?.data?.detail || 'Failed to disable MFA');
    } finally {
      setMfaLoading(false);
      setMfaCode('');
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">{t('settings.securitySettings')}</h2>

      <div>
        <h3 className="font-medium mb-3">{t('settings.changePassword')}</h3>
        <div className="space-y-3">
          <input
            type="password"
            placeholder={t('settings.currentPassword')}
            className="w-full px-4 py-2 rounded-xl border border-foreground/10 glass bg-transparent focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <input
            type="password"
            placeholder={t('settings.newPassword')}
            className="w-full px-4 py-2 rounded-xl border border-foreground/10 glass bg-transparent focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <input
            type="password"
            placeholder={t('settings.confirmPassword')}
            className="w-full px-4 py-2 rounded-xl border border-foreground/10 glass bg-transparent focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <button className="px-4 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 transition-colors">
            {t('settings.updatePassword')}
          </button>
        </div>
      </div>

      <div className="border-t border-foreground/10 pt-6">
        <h3 className="font-medium mb-3">{t('settings.twoFactorAuth')}</h3>

        {/* MFA Status / Idle */}
        {mfaStep === 'idle' && (
          <div className="flex items-center justify-between p-4 rounded-xl border border-foreground/10 glass">
            <div>
              <p className="font-medium">
                {mfaEnabled ? '2FA is Enabled' : t('settings.enable2FA')}
              </p>
              <p className="text-sm text-muted-foreground">
                {mfaEnabled
                  ? 'Your account is protected with two-factor authentication.'
                  : t('settings.enable2FADesc')}
              </p>
            </div>
            {mfaEnabled ? (
              <button
                onClick={() => {
                  setMfaStep('disable');
                  setMfaError('');
                  setMfaCode('');
                }}
                className="px-4 py-2 rounded-xl border border-red-500/30 text-red-400 hover:bg-red-500/10 transition-colors"
              >
                Disable 2FA
              </button>
            ) : (
              <button
                onClick={handleMfaSetup}
                disabled={mfaLoading}
                className="px-4 py-2 rounded-xl border border-foreground/10 hover:bg-foreground/5 transition-colors flex items-center gap-2"
              >
                {mfaLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                {t('settings.setup')}
              </button>
            )}
          </div>
        )}

        {/* MFA Setup - Show QR Code */}
        {mfaStep === 'setup' && mfaSetupData && (
          <div className="p-4 rounded-xl border border-foreground/10 glass space-y-4">
            <p className="font-medium">Scan this QR code with your authenticator app</p>
            <div className="flex justify-center">
              <img
                src={`data:image/png;base64,${mfaSetupData.qr_code_base64}`}
                alt="MFA QR Code"
                className="w-48 h-48 rounded-lg bg-white p-2"
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="text-center">
              <p className="text-xs text-muted-foreground mb-1">Or enter this secret manually:</p>
              <code className="text-sm bg-foreground/5 px-3 py-1 rounded-lg select-all">
                {mfaSetupData.secret}
              </code>
            </div>
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">
                Enter the 6-digit code from your app:
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  maxLength={6}
                  className="flex-1 px-4 py-2 rounded-xl border border-foreground/10 glass bg-transparent text-center text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
                <button
                  onClick={handleMfaVerify}
                  disabled={mfaLoading || mfaCode.length < 6}
                  className="px-6 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {mfaLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Verify
                </button>
              </div>
            </div>
            {mfaError && (
              <p className="text-sm text-red-400 flex items-center gap-1">
                <AlertTriangle className="w-4 h-4" /> {mfaError}
              </p>
            )}
            <button
              onClick={() => {
                setMfaStep('idle');
                setMfaSetupData(null);
                setMfaError('');
              }}
              className="text-sm text-muted-foreground hover:text-white transition-colors"
            >
              Cancel setup
            </button>
          </div>
        )}

        {/* MFA Done - Show Backup Codes */}
        {mfaStep === 'done' && (
          <div className="p-4 rounded-xl border border-green-500/20 glass space-y-4">
            <div className="flex items-center gap-2 text-green-400">
              <Shield className="w-5 h-5" />
              <p className="font-medium">Two-Factor Authentication Enabled!</p>
            </div>
            {mfaBackupCodes.length > 0 && (
              <div>
                <p className="text-sm text-muted-foreground mb-2">
                  Save these backup codes somewhere safe. You can use them if you lose access to
                  your authenticator app.
                </p>
                <div className="grid grid-cols-2 gap-2 p-3 rounded-lg bg-foreground/5 border border-foreground/10">
                  {mfaBackupCodes.map((code, i) => (
                    <code key={i} className="text-sm font-mono text-center py-1">
                      {code}
                    </code>
                  ))}
                </div>
              </div>
            )}
            <button
              onClick={() => {
                setMfaStep('idle');
                setMfaBackupCodes([]);
              }}
              className="px-4 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Done
            </button>
          </div>
        )}

        {/* MFA Disable - Enter Code */}
        {mfaStep === 'disable' && (
          <div className="p-4 rounded-xl border border-red-500/20 glass space-y-4">
            <p className="font-medium text-red-400">Disable Two-Factor Authentication</p>
            <p className="text-sm text-muted-foreground">
              Enter a code from your authenticator app to confirm disabling 2FA.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                maxLength={6}
                className="flex-1 px-4 py-2 rounded-xl border border-foreground/10 glass bg-transparent text-center text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-red-500/20"
              />
              <button
                onClick={handleMfaDisable}
                disabled={mfaLoading || mfaCode.length < 6}
                className="px-6 py-2 rounded-xl bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-50 flex items-center gap-2"
              >
                {mfaLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Disable
              </button>
            </div>
            {mfaError && (
              <p className="text-sm text-red-400 flex items-center gap-1">
                <AlertTriangle className="w-4 h-4" /> {mfaError}
              </p>
            )}
            <button
              onClick={() => {
                setMfaStep('idle');
                setMfaError('');
                setMfaCode('');
              }}
              className="text-sm text-muted-foreground hover:text-white transition-colors"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      <div className="border-t border-foreground/10 pt-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-medium">API Keys</h3>
        </div>

        <div className="space-y-4">
          <div className="p-4 rounded-xl border border-foreground/10 glass text-center">
            <p className="text-muted-foreground">API keys can&apos;t be managed here yet</p>
          </div>
        </div>
      </div>
    </div>
  );
}

// Legacy analytics-tags + webhooks UI. No longer wired into the
// Settings tabs (the integrations case renders IntegrationsHub now),
// but kept + exported so we can resurrect specific sections (GA, GTM,
// webhooks) into the Outbound section of IntegrationsHub later.
export function IntegrationSettings() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [selectedPlatform, setSelectedPlatform] = useState<PlatformCredentialConfig | null>(null);
  const [webhooks, setWebhooks] = useState([
    {
      id: '1',
      url: 'https://api.yourcompany.com/webhooks/stratum',
      events: ['campaign.updated', 'alert.triggered', 'sync.completed'],
      status: 'active' as const,
      lastTriggered: '5 minutes ago',
    },
  ]);
  const [showAddWebhook, setShowAddWebhook] = useState(false);
  const [newWebhookUrl, setNewWebhookUrl] = useState('');
  const [newWebhookEvents, setNewWebhookEvents] = useState<string[]>([]);

  // Platform integration icons as SVG components
  const IntegrationIcon = ({ type }: { type: string }) => {
    const icons: Record<string, React.ReactNode> = {
      'google-analytics': (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor">
          <path d="M22.84 2.9v18.2c0 1.6-1.3 2.9-2.9 2.9s-2.9-1.3-2.9-2.9V2.9c0-1.6 1.3-2.9 2.9-2.9s2.9 1.3 2.9 2.9zM14.42 21.1c0 1.6-1.3 2.9-2.9 2.9s-2.9-1.3-2.9-2.9 1.3-2.9 2.9-2.9 2.9 1.3 2.9 2.9zM14.42 12c0 1.6-1.3 2.9-2.9 2.9s-2.9-1.3-2.9-2.9V2.9c0-1.6 1.3-2.9 2.9-2.9s2.9 1.3 2.9 2.9V12zM5.99 21.1c0 1.6-1.3 2.9-2.9 2.9S.19 22.7.19 21.1s1.3-2.9 2.9-2.9 2.9 1.3 2.9 2.9z" />
        </svg>
      ),
      'google-tag-manager': (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor">
          <path d="M12 0L1.5 6v12L12 24l10.5-6V6L12 0zm0 2.2l8.2 4.7v9.4L12 21l-8.2-4.7V6.9L12 2.2z" />
          <path d="M12 7.5L7.5 10.2v5.4l4.5 2.7 4.5-2.7v-5.4L12 7.5z" />
        </svg>
      ),
      shopify: (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor">
          <path d="M15.34 5.55c-.03-.24-.24-.36-.4-.38-.16-.02-3.38-.07-3.38-.07s-2.25-2.2-2.5-2.45c-.24-.24-.72-.17-.9-.11-.03 0-.5.15-1.3.4C6.45 1.73 5.92.94 4.9.94c-1.64 0-2.44 2.05-2.69 3.09-.65.2-1.1.34-1.16.36-.36.11-.37.12-.42.46C.58 5.22 0 19.4 0 19.4l12.2 2.28 6.58-1.43S15.37 5.79 15.34 5.55zM10.7 3.57l-1.67.52c0-.82-.11-1.98-.48-2.97.93.18 1.48 1.22 1.75 2.14.14.1.27.2.4.31zm-2.66.82L5.65 5.15c.31-1.22.9-1.81 1.7-2.03.26.53.43 1.28.49 2.04.06.07.12.15.2.23zM4.93 1.78c.11 0 .22.04.32.1-.8.38-1.66 1.33-2.02 3.24l-1.57.49c.43-1.47 1.44-3.83 3.27-3.83z" />
          <path
            d="M14.94 5.17c-.16.02-3.38.07-3.38.07s-2.25-2.2-2.5-2.45c-.09-.09-.2-.14-.31-.16l-.86 18.09 6.58-1.43S15.37 5.79 15.34 5.55c-.03-.24-.24-.36-.4-.38z"
            opacity=".5"
          />
        </svg>
      ),
      stripe: (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor">
          <path d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z" />
        </svg>
      ),
      wordpress: (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor">
          <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm-1.46 14.58L7.93 5.51c.46-.02.88-.07.88-.07.41-.05.36-.66-.05-.64 0 0-1.24.1-2.04.1-.14 0-.31 0-.48-.01C7.58 2.91 9.66 1.8 12 1.8c1.73 0 3.31.66 4.5 1.74-.03 0-.06-.01-.09-.01-.72 0-1.23.63-1.23 1.3 0 .6.35 1.11.72 1.72.28.48.6 1.1.6 2 0 .62-.24 1.34-.56 2.34l-.73 2.44-2.65-7.89c.44-.02.84-.07.84-.07.4-.05.35-.64-.05-.62 0 0-1.2.09-1.98.09-.07 0-.15 0-.22 0l2.87 8.58-1.96 5.86-3.82-11.34zM12 22.2c-1.22 0-2.39-.22-3.47-.62l3.68-10.69 3.77 10.33c.02.06.05.12.08.17-1.26.52-2.64.81-4.06.81zm8.4-5.14c.33-1.35.53-2.9.53-4.62 0-1.81-.33-3.38-.86-4.72l-4.7 13.62c3.03-1.46 5.03-4.57 5.03-8.28zm-17.9-4.62c0 3.27 1.61 6.16 4.07 7.93L2.92 9.45c-.28 1.03-.42 2.12-.42 3.25v.74z" />
        </svg>
      ),
      'google-ads': (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor">
          <circle cx="12" cy="12" r="10" fill="#4285F4" />
          <text x="12" y="16" textAnchor="middle" fill="white" fontSize="10" fontWeight="bold">
            G
          </text>
        </svg>
      ),
      meta: (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor">
          <path
            d="M12 2.04c-5.5 0-10 4.49-10 10.02 0 5 3.66 9.15 8.44 9.9v-7H7.9v-2.9h2.54V9.85c0-2.52 1.49-3.92 3.77-3.92 1.09 0 2.24.2 2.24.2v2.47h-1.26c-1.24 0-1.63.78-1.63 1.57v1.88h2.78l-.45 2.9h-2.33v7a10 10 0 0 0 8.44-9.9c0-5.53-4.5-10.02-10-10.02z"
            fill="#0866FF"
          />
        </svg>
      ),
      tiktok: (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor">
          <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
        </svg>
      ),
      snapchat: (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="#FFFC00">
          <path d="M12.206.793c.99 0 4.347.276 5.93 3.821.529 1.193.403 3.219.299 4.847l-.003.06c-.012.18-.022.345-.03.51.075.045.203.09.401.09.3-.016.659-.12 1.033-.301.165-.088.344-.104.464-.104.182 0 .359.029.509.09.45.149.734.479.734.838.015.449-.39.839-1.213 1.168-.089.029-.209.075-.344.119-.45.135-1.139.36-1.333.81-.09.224-.061.524.12.868l.015.015c.06.136 1.526 3.475 4.791 4.014.255.044.435.27.42.509-.015.25-.211.524-.652.689-.899.315-1.889.479-2.939.568-.074.074-.104.31-.134.609-.013.12-.029.246-.045.369-.03.27-.089.52-.254.72-.181.209-.404.299-.644.299-.104 0-.209-.015-.314-.044-.359-.088-.734-.169-1.168-.169-.272 0-.54.03-.823.09-.58.12-1.065.5-1.611.931-.898.719-1.922 1.531-3.683 1.531-1.762 0-2.787-.812-3.685-1.531-.546-.431-1.031-.811-1.611-.931-.284-.06-.551-.09-.823-.09-.434 0-.809.081-1.168.169-.104.029-.209.044-.314.044-.24 0-.464-.09-.644-.299-.165-.2-.225-.45-.254-.72-.016-.123-.032-.249-.045-.369-.03-.3-.06-.535-.134-.609-1.05-.089-2.04-.253-2.939-.568-.44-.165-.637-.439-.652-.689-.015-.239.165-.465.42-.509 3.264-.54 4.73-3.879 4.791-4.02l.016-.029c.18-.345.209-.644.119-.868-.195-.45-.884-.675-1.333-.81-.136-.044-.255-.09-.345-.119-.823-.33-1.228-.72-1.213-1.168 0-.36.284-.69.735-.838.149-.06.326-.09.508-.09.12 0 .3.016.465.104.374.181.733.301 1.032.301.197 0 .326-.045.402-.09-.009-.165-.019-.33-.03-.51l-.004-.06c-.104-1.627-.229-3.653.3-4.846C7.854 1.069 11.211.793 12.206.793z" />
        </svg>
      ),
      slack: (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor">
          <path
            d="M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zM6.313 15.165a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313zM8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zM8.834 6.313a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312zM18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zM17.688 8.834a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312zM15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zM15.165 17.688a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z"
            fill="#E01E5A"
          />
        </svg>
      ),
    };
    return icons[type] || <div className="w-6 h-6 rounded-full bg-muted" />;
  };

  // Ad Platforms — fetch real connection status from backend
  const [adPlatforms, setAdPlatforms] = useState([
    { id: 'google-ads', name: 'Google Ads', connected: false, color: 'text-blue-500' },
    { id: 'meta', name: 'Meta Ads', connected: false, color: 'text-blue-600' },
    { id: 'tiktok', name: 'TikTok Ads', connected: false, color: 'text-pink-500' },
    { id: 'snapchat', name: 'Snapchat Ads', connected: false, color: 'text-yellow-500' },
    { id: 'slack', name: 'Slack', connected: false, color: 'text-purple-500' },
  ]);

  useEffect(() => {
    const fetchPlatformStatus = async () => {
      try {
        const res = await apiClient.get('/capi/platforms/status');
        const data = res.data?.data || res.data;
        // connected_platforms: {"meta": {connected: true}, "tiktok": {connected: true}, ...}
        // setup_status.connected_platforms: ["meta", "tiktok", ...]
        const connectedMap = data?.connected_platforms || {};
        const connectedList: string[] = data?.setup_status?.connected_platforms || [];

        const platformMap: Record<string, string> = {
          'google-ads': 'google',
          meta: 'meta',
          tiktok: 'tiktok',
          snapchat: 'snapchat',
        };

        setAdPlatforms((prev) =>
          prev.map((p) => {
            const backendKey = platformMap[p.id];
            if (backendKey) {
              const isConnected =
                connectedMap[backendKey]?.connected === true || connectedList.includes(backendKey);
              return {
                ...p,
                connected: isConnected,
                color: isConnected ? p.color.replace('text-gray-400', p.color) : 'text-gray-400',
              };
            }
            return p;
          })
        );
      } catch {
        // If API fails, leave defaults
      }
    };
    fetchPlatformStatus();
  }, []);

  // Analytics & Tracking
  const analyticsIntegrations = [
    {
      id: 'google-analytics',
      name: 'Google Analytics',
      connected: true,
      color: 'text-orange-500',
      description: 'Track website traffic and behavior',
    },
    {
      id: 'google-tag-manager',
      name: 'Google Tag Manager',
      connected: true,
      color: 'text-blue-500',
      description: 'Manage tracking pixels and tags',
    },
  ];

  // E-commerce & Payments
  const commerceIntegrations = [
    {
      id: 'shopify',
      name: 'Shopify',
      connected: true,
      color: 'text-green-500',
      description: 'Sync orders and product catalog',
    },
    {
      id: 'stripe',
      name: 'Stripe',
      connected: false,
      color: 'text-purple-500',
      description: 'Track payments and subscriptions',
    },
    {
      id: 'wordpress',
      name: 'WordPress',
      connected: false,
      color: 'text-blue-500',
      description: 'Connect WooCommerce and forms',
    },
  ];

  // Webhook event types
  const webhookEventTypes = [
    {
      id: 'campaign.updated',
      label: 'Campaign Updated',
      description: 'When campaign settings change',
    },
    { id: 'campaign.paused', label: 'Campaign Paused', description: 'When a campaign is paused' },
    {
      id: 'alert.triggered',
      label: 'Alert Triggered',
      description: 'When performance alerts fire',
    },
    { id: 'budget.depleted', label: 'Budget Depleted', description: 'When daily budget runs out' },
    { id: 'sync.completed', label: 'Sync Completed', description: 'When data sync finishes' },
    {
      id: 'anomaly.detected',
      label: 'Anomaly Detected',
      description: 'When unusual patterns found',
    },
  ];

  const toggleWebhookEvent = (eventId: string) => {
    if (newWebhookEvents.includes(eventId)) {
      setNewWebhookEvents(newWebhookEvents.filter((e) => e !== eventId));
    } else {
      setNewWebhookEvents([...newWebhookEvents, eventId]);
    }
  };

  const addWebhook = () => {
    if (newWebhookUrl && newWebhookEvents.length > 0) {
      setWebhooks([
        ...webhooks,
        {
          id: Date.now().toString(),
          url: newWebhookUrl,
          events: newWebhookEvents,
          status: 'active',
          lastTriggered: 'Never',
        },
      ]);
      setNewWebhookUrl('');
      setNewWebhookEvents([]);
      setShowAddWebhook(false);
    }
  };

  const deleteWebhook = (id: string) => {
    if (confirm('Are you sure you want to delete this webhook?')) {
      setWebhooks(webhooks.filter((w) => w.id !== id));
    }
  };

  // Map Settings platform IDs to PlatformSetupModal IDs
  const platformIdMap: Record<string, string> = {
    'google-ads': 'google',
    meta: 'meta',
    tiktok: 'tiktok',
    snapchat: 'snapchat',
    slack: 'slack',
    'google-analytics': 'google-analytics',
    'google-tag-manager': 'google-tag-manager',
    shopify: 'shopify',
    stripe: 'stripe',
    wordpress: 'wordpress',
  };

  const handleViewCredentials = (integrationId: string) => {
    const mappedId = platformIdMap[integrationId] || integrationId;
    const platform = getPlatformById(mappedId);
    if (platform) {
      setSelectedPlatform(platform);
    }
  };

  const IntegrationCard = ({
    integration,
    showDescription = false,
    onConnect,
  }: {
    integration: {
      id: string;
      name: string;
      connected: boolean;
      color: string;
      description?: string;
    };
    showDescription?: boolean;
    onConnect?: () => void;
  }) => (
    <div
      className="flex items-center justify-between p-4 rounded-xl border border-foreground/10 glass card-3d cursor-pointer hover:border-foreground/20 transition-colors"
      onClick={() => handleViewCredentials(integration.id)}
    >
      <div className="flex items-center gap-4">
        <div className={cn('p-2 rounded-xl bg-black/30', integration.color)}>
          <IntegrationIcon type={integration.id} />
        </div>
        <div>
          <p className="font-medium">{integration.name}</p>
          {showDescription && (
            <p className="text-sm text-muted-foreground">{integration.description}</p>
          )}
          {!showDescription && (
            <p className="text-sm text-muted-foreground">
              {integration.connected ? t('settings.connected') : t('settings.notConnected')}
            </p>
          )}
        </div>
      </div>
      <div className="flex items-center gap-3">
        {integration.connected && (
          <span className="px-2.5 py-1 rounded-full bg-green-500/20 text-green-400 text-xs font-medium border border-green-500/30">
            Connected
          </span>
        )}
        <button
          onClick={(e) => {
            e.stopPropagation();
            handleViewCredentials(integration.id);
          }}
          className="px-3 py-1.5 rounded-xl text-xs font-medium border border-foreground/10 hover:bg-foreground/5 text-foreground/50 hover:text-foreground/80 transition-colors"
        >
          View Setup
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onConnect?.();
          }}
          className={cn(
            'px-4 py-2 rounded-xl text-sm font-medium transition-colors',
            integration.connected
              ? 'border border-foreground/10 hover:bg-foreground/5 text-red-400'
              : 'bg-primary text-primary-foreground hover:bg-primary/90'
          )}
        >
          {integration.connected ? t('settings.disconnect') : t('settings.connect')}
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-8">
      <h2 className="text-lg font-semibold">{t('settings.integrationSettings')}</h2>

      {/* Webhooks Section */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-medium">Webhooks</h3>
            <p className="text-sm text-muted-foreground">
              Receive real-time notifications for platform events
            </p>
          </div>
          <button
            onClick={() => setShowAddWebhook(true)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <span>+ Add Webhook Endpoint</span>
          </button>
        </div>

        <div className="space-y-3">
          {webhooks.map((webhook) => (
            <div key={webhook.id} className="p-4 rounded-xl border border-foreground/10 glass">
              <div className="flex items-start justify-between mb-3">
                <div className="flex-1 min-w-0">
                  <code className="text-sm text-cyan-400 break-all">{webhook.url}</code>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {webhook.events.map((event) => (
                      <span
                        key={event}
                        className="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs"
                      >
                        {event}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2 ml-4">
                  <span className="px-2.5 py-1 rounded-full bg-green-500/20 text-green-400 text-xs font-medium border border-green-500/30">
                    Active
                  </span>
                  <button className="px-3 py-1.5 rounded-lg border border-foreground/10 hover:bg-foreground/5 text-sm">
                    Edit
                  </button>
                  <button
                    onClick={() => deleteWebhook(webhook.id)}
                    className="px-3 py-1.5 rounded-lg border border-red-500/30 hover:bg-red-500/10 text-red-400 text-sm"
                  >
                    Delete
                  </button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Last triggered: {webhook.lastTriggered}
              </p>
            </div>
          ))}
        </div>

        {/* Add Webhook Modal */}
        {showAddWebhook && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div className="w-full max-w-lg rounded-2xl border border-foreground/10 glass-strong p-6">
              <h3 className="text-lg font-semibold mb-4">Add Webhook Endpoint</h3>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-2">Endpoint URL</label>
                  <input
                    type="url"
                    value={newWebhookUrl}
                    onChange={(e) => setNewWebhookUrl(e.target.value)}
                    placeholder="https://your-app.com/webhooks/stratum"
                    className="w-full px-4 py-2 rounded-xl border border-foreground/10 glass bg-transparent focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">Events to Subscribe</label>
                  <div className="grid grid-cols-2 gap-2">
                    {webhookEventTypes.map((event) => (
                      <button
                        key={event.id}
                        onClick={() => toggleWebhookEvent(event.id)}
                        className={cn(
                          'p-3 rounded-xl border text-left transition-colors',
                          newWebhookEvents.includes(event.id)
                            ? 'border-primary bg-primary/10'
                            : 'border-foreground/10 hover:border-foreground/20'
                        )}
                      >
                        <p className="font-medium text-sm">{event.label}</p>
                        <p className="text-xs text-muted-foreground">{event.description}</p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-foreground/10">
                <button
                  onClick={() => setShowAddWebhook(false)}
                  className="px-4 py-2 rounded-xl border border-foreground/10 hover:bg-foreground/5"
                >
                  Cancel
                </button>
                <button
                  onClick={addWebhook}
                  disabled={!newWebhookUrl || newWebhookEvents.length === 0}
                  className="px-4 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  Add Webhook
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Ad Platforms */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-medium">Ad Platforms</h3>
          <button
            onClick={() => navigate('/dashboard/campaigns/connect')}
            className="px-4 py-2 rounded-xl text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Manage Connections
          </button>
        </div>
        <div className="space-y-3">
          {adPlatforms.map((integration) => (
            <IntegrationCard
              key={integration.id}
              integration={integration}
              onConnect={() => navigate('/dashboard/campaigns/connect')}
            />
          ))}
        </div>
      </div>

      {/* Analytics & Tracking */}
      <div>
        <h3 className="font-medium mb-3">Analytics & Tracking</h3>
        <div className="space-y-3">
          {analyticsIntegrations.map((integration) => (
            <IntegrationCard
              key={integration.id}
              integration={integration}
              showDescription
              onConnect={() => handleViewCredentials(integration.id)}
            />
          ))}
        </div>
      </div>

      {/* Connected Services (E-commerce & Payments) */}
      <div>
        <h3 className="font-medium mb-3">Connected Services</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {commerceIntegrations.map((integration) => (
            <div
              key={integration.id}
              className="p-4 rounded-xl border border-foreground/10 glass card-3d text-center cursor-pointer hover:border-foreground/20 transition-colors"
              onClick={() => handleViewCredentials(integration.id)}
            >
              <div className={cn('p-3 rounded-xl bg-black/30 inline-flex mb-3', integration.color)}>
                <IntegrationIcon type={integration.id} />
              </div>
              <h4 className="font-medium mb-1">{integration.name}</h4>
              <p className="text-xs text-muted-foreground mb-3">{integration.description}</p>
              {integration.connected ? (
                <span className="px-3 py-1.5 rounded-full bg-green-500/20 text-green-400 text-xs font-medium border border-green-500/30 inline-block">
                  Connected
                </span>
              ) : (
                <span className="px-3 py-1.5 rounded-full bg-gray-500/20 text-gray-400 text-xs font-medium border border-gray-500/30 inline-block">
                  Not Connected
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Platform Setup Modal */}
      <PlatformSetupModal platform={selectedPlatform} onClose={() => setSelectedPlatform(null)} />
    </div>
  );
}

function PreferenceSettings() {
  const { t, i18n } = useTranslation();
  // Wire to the ThemeProvider primitive — the topbar ThemeToggle uses
  // the same hook, so the two stay in sync. Local useState here was a
  // bug: it tracked a value nothing read, so clicks did nothing.
  const { theme, setTheme } = useTheme();
  const [language, setLanguage] = useState(i18n.language);

  const handleLanguageChange = (lang: string) => {
    setLanguage(lang);
    i18n.changeLanguage(lang);
  };

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">{t('settings.preferenceSettings')}</h2>

      {/* Price Metrics Toggle */}
      <PriceMetricsToggle />

      <div>
        <label className="text-sm font-medium mb-2 block">{t('settings.theme')}</label>
        <div className="flex gap-3">
          {(['light', 'dark', 'system'] as Theme[]).map((opt) => (
            <button
              key={opt}
              onClick={() => setTheme(opt)}
              className={cn(
                'px-4 py-2 rounded-lg border transition-colors capitalize',
                theme === opt ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
              )}
            >
              {opt}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="text-sm font-medium mb-2 block">{t('settings.language')}</label>
        <select
          value={language}
          onChange={(e) => handleLanguageChange(e.target.value)}
          className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
        >
          <option value="en">English</option>
          <option value="uk">Українська</option>
        </select>
      </div>

      <div>
        <label className="text-sm font-medium mb-2 block">{t('settings.currency')}</label>
        <select className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20">
          <option value="USD">USD ($)</option>
          <option value="EUR">EUR (€)</option>
          <option value="GBP">GBP (£)</option>
          <option value="UAH">UAH (₴)</option>
        </select>
      </div>

      <div>
        <label className="text-sm font-medium mb-2 block">{t('settings.dateFormat')}</label>
        <select className="w-full px-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20">
          <option value="MM/DD/YYYY">MM/DD/YYYY</option>
          <option value="DD/MM/YYYY">DD/MM/YYYY</option>
          <option value="YYYY-MM-DD">YYYY-MM-DD</option>
        </select>
      </div>

      {/* Metric Visibility */}
      <MetricVisibilitySettings />
    </div>
  );
}

function PriceMetricsToggle() {
  const tenantId = useTenantStore((state) => state.tenantId);
  const features = useFeatureFlagsStore((state) => state.features);
  const setFeatures = useFeatureFlagsStore((state) => state.setFeatures);

  // Load feature flags from API (populates Zustand store)
  const effectiveTenantId = tenantId ?? 0;
  useFeatureFlags(effectiveTenantId);

  const updateFlags = useUpdateFeatureFlags(effectiveTenantId);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const timeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    return () => {
      timeoutsRef.current.forEach(clearTimeout);
      timeoutsRef.current.clear();
    };
  }, []);

  const showPriceMetrics = features?.show_price_metrics ?? defaultFeatures.show_price_metrics;

  const handleToggle = () => {
    const newValue = !showPriceMetrics;
    const currentFeatures = features || defaultFeatures;

    // Optimistic update in Zustand store
    setFeatures({ ...currentFeatures, show_price_metrics: newValue });

    // Persist to backend
    setSaveStatus('saving');
    updateFlags.mutate(
      { show_price_metrics: newValue },
      {
        onSuccess: () => {
          setSaveStatus('saved');
          const id = setTimeout(() => setSaveStatus('idle'), 2000);
          timeoutsRef.current.add(id);
        },
        onError: () => {
          // Revert optimistic update
          setFeatures({ ...currentFeatures, show_price_metrics: !newValue });
          setSaveStatus('error');
          const id = setTimeout(() => setSaveStatus('idle'), 3000);
          timeoutsRef.current.add(id);
        },
      }
    );
  };

  return (
    <div className="p-4 rounded-xl border border-primary/20 bg-primary/5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-primary/10">
            <DollarSign className="w-5 h-5 text-primary" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <p className="font-medium">Show Price Metrics</p>
              {saveStatus === 'saving' && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Saving...
                </span>
              )}
              {saveStatus === 'saved' && (
                <span className="flex items-center gap-1 text-xs text-green-500">
                  <Check className="w-3 h-3" />
                  Saved
                </span>
              )}
              {saveStatus === 'error' && (
                <span className="text-xs text-red-500">Failed to save</span>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              Toggle visibility of spend, revenue, ROAS, and CPA across all dashboard views
            </p>
          </div>
        </div>
        <button
          onClick={handleToggle}
          disabled={saveStatus === 'saving'}
          className={cn(
            'relative w-12 h-6 rounded-full transition-colors disabled:opacity-50',
            showPriceMetrics ? 'bg-primary' : 'bg-muted'
          )}
        >
          <span
            className={cn(
              'absolute top-1 w-4 h-4 bg-white rounded-full transition-transform',
              showPriceMetrics ? 'translate-x-7' : 'translate-x-1'
            )}
          />
        </button>
      </div>
    </div>
  );
}

const PLATFORM_BADGE_COLORS: Record<string, string> = {
  meta: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  google: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  tiktok: 'bg-pink-500/10 text-pink-400 border-pink-500/20',
  snapchat: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20',
};

const PLATFORM_BADGE_LABELS: Record<string, string> = {
  meta: 'META',
  google: 'GOOGLE',
  tiktok: 'TIKTOK',
  snapchat: 'SNAP',
};

function MetricVisibilitySettings() {
  const { data: visibility, isLoading } = useMetricVisibility();
  const updateVisibility = useUpdateMetricVisibility();
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [expandedCategories, setExpandedCategories] = useState<Set<MetricCategory>>(new Set());
  const timeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    return () => {
      timeoutsRef.current.forEach(clearTimeout);
      timeoutsRef.current.clear();
    };
  }, []);

  const hiddenMetrics = visibility?.hidden_metrics || [];
  // Backend may return available_metrics as string[] or {key, label}[] — normalise to string[]
  const rawMetrics = visibility?.available_metrics || Object.keys(METRIC_LABELS);
  const availableMetrics: string[] = rawMetrics.map((m: unknown) =>
    typeof m === 'object' && m !== null && 'key' in (m as Record<string, unknown>)
      ? (m as Record<string, string>).key
      : String(m)
  );
  // Build label lookup from backend response (overrides local METRIC_LABELS when available)
  const backendLabels: Record<string, string> = {};
  for (const m of rawMetrics) {
    if (typeof m === 'object' && m !== null && 'key' in (m as Record<string, unknown>)) {
      const obj = m as Record<string, string>;
      backendLabels[obj.key] = obj.label;
    }
  }
  const getMetricLabel = (metric: string) =>
    backendLabels[metric] || METRIC_LABELS[metric] || metric;

  // Group registry metrics by category
  const metricsByCategory = METRIC_CATEGORIES.map((cat) => {
    const metrics = Object.values(METRIC_REGISTRY).filter((m) => m.category === cat.id);
    // Only include metrics that the backend knows about OR that exist in the registry
    const filtered = metrics.filter(
      (m) => availableMetrics.includes(m.id) || !visibility?.available_metrics
    );
    const visibleCount = filtered.filter((m) => !hiddenMetrics.includes(m.id)).length;
    return { ...cat, metrics: filtered, visibleCount, totalCount: filtered.length };
  }).filter((cat) => cat.metrics.length > 0);

  const handleToggle = (metric: string) => {
    const updated = hiddenMetrics.includes(metric)
      ? hiddenMetrics.filter((m) => m !== metric)
      : [...hiddenMetrics, metric];

    setSaveStatus('saving');
    updateVisibility.mutate(updated, {
      onSuccess: () => {
        setSaveStatus('saved');
        const id = setTimeout(() => setSaveStatus('idle'), 2000);
        timeoutsRef.current.add(id);
      },
      onError: () => setSaveStatus('idle'),
    });
  };

  const handleToggleCategory = (categoryId: MetricCategory, action: 'show' | 'hide') => {
    const categoryMetrics = Object.values(METRIC_REGISTRY)
      .filter((m) => m.category === categoryId)
      .map((m) => m.id);

    let updated: string[];
    if (action === 'hide') {
      // Add all category metrics to hidden
      const toAdd = categoryMetrics.filter((id) => !hiddenMetrics.includes(id));
      updated = [...hiddenMetrics, ...toAdd];
    } else {
      // Remove all category metrics from hidden
      updated = hiddenMetrics.filter((id) => !categoryMetrics.includes(id));
    }

    setSaveStatus('saving');
    updateVisibility.mutate(updated, {
      onSuccess: () => {
        setSaveStatus('saved');
        const id = setTimeout(() => setSaveStatus('idle'), 2000);
        timeoutsRef.current.add(id);
      },
      onError: () => setSaveStatus('idle'),
    });
  };

  const toggleExpand = (categoryId: MetricCategory) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) {
        next.delete(categoryId);
      } else {
        next.add(categoryId);
      }
      return next;
    });
  };

  if (isLoading) {
    return (
      <div className="border-t pt-6">
        <div className="flex items-center gap-2 mb-4">
          <Eye className="w-5 h-5 text-muted-foreground" />
          <h3 className="font-medium">Metric Visibility</h3>
        </div>
        <div className="flex items-center justify-center p-4">
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  return (
    <div className="border-t pt-6">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <Eye className="w-5 h-5 text-muted-foreground" />
          <h3 className="font-medium">Metric Visibility</h3>
        </div>
        {saveStatus !== 'idle' && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {saveStatus === 'saving' ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Check className="w-3 h-3 text-green-500" />
                Saved
              </>
            )}
          </span>
        )}
      </div>
      <p className="text-sm text-muted-foreground mb-4">
        Choose which metrics to show on the dashboard. Hidden metrics will not appear in cards or
        tables.
      </p>
      <div className="space-y-3">
        {metricsByCategory.map((cat) => {
          const isExpanded = expandedCategories.has(cat.id);
          const allVisible = cat.visibleCount === cat.totalCount;
          return (
            <div key={cat.id} className="rounded-lg border overflow-hidden">
              {/* Category header */}
              <div className="flex items-center justify-between p-3 bg-muted/30">
                <button
                  onClick={() => toggleExpand(cat.id)}
                  className="flex items-center gap-2 flex-1 text-left"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-muted-foreground" />
                  )}
                  <span className="text-sm font-medium">{cat.label}</span>
                  <span className="text-xs text-muted-foreground">
                    ({cat.visibleCount}/{cat.totalCount} visible)
                  </span>
                </button>
                <button
                  onClick={() => handleToggleCategory(cat.id, allVisible ? 'hide' : 'show')}
                  className="text-xs px-2 py-1 rounded border hover:bg-muted transition-colors text-muted-foreground"
                >
                  {allVisible ? 'Hide All' : 'Show All'}
                </button>
              </div>
              {/* Metric rows */}
              {isExpanded && (
                <div className="divide-y">
                  {cat.metrics.map((metric: MetricDefinition) => {
                    const isHidden = hiddenMetrics.includes(metric.id);
                    return (
                      <div
                        key={metric.id}
                        className="flex items-center justify-between px-4 py-2.5"
                      >
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          {isHidden ? (
                            <EyeOff className="w-4 h-4 text-muted-foreground shrink-0" />
                          ) : (
                            <Eye className="w-4 h-4 text-primary shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={cn('text-sm', isHidden && 'text-muted-foreground')}>
                                {getMetricLabel(metric.id)}
                              </span>
                              {metric.showWithCostTrigger && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 font-bold uppercase">
                                  Cost
                                </span>
                              )}
                              {metric.isPriceMetric && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold uppercase">
                                  Price
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1 mt-0.5">
                              {metric.platforms.map((p) => (
                                <span
                                  key={p}
                                  className={cn(
                                    'text-[9px] px-1.5 py-0.5 rounded border font-bold uppercase',
                                    PLATFORM_BADGE_COLORS[p]
                                  )}
                                >
                                  {PLATFORM_BADGE_LABELS[p]}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                        <button
                          onClick={() => handleToggle(metric.id)}
                          className={cn(
                            'relative w-10 h-5 rounded-full transition-colors shrink-0 ml-3',
                            !isHidden ? 'bg-primary' : 'bg-muted'
                          )}
                        >
                          <span
                            className={cn(
                              'absolute top-0.5 w-4 h-4 bg-white rounded-full transition-transform',
                              !isHidden ? 'translate-x-5' : 'translate-x-0.5'
                            )}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BillingSettings() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const tenant = useTenantStore((state) => state.tenant);

  const { data: overview, isLoading: overviewLoading } = useBillingOverview();
  const { data: invoices, isLoading: invoicesLoading } = useInvoices();
  const createPortal = useCreatePortal();
  const cancelSub = useCancelSubscription();
  const reactivateSub = useReactivateSubscription();

  const sub = overview?.subscription;
  const planName = sub?.tier || tenant?.plan || 'free';
  const hasActiveSub = sub?.has_subscription && sub.status === 'active';
  const isCanceling = sub?.cancel_at_period_end;

  const handleManageBilling = async () => {
    try {
      const { portal_url } = await createPortal.mutateAsync();
      window.location.href = portal_url;
    } catch {
      toast({
        title: 'Error',
        description: 'Could not open billing portal.',
        variant: 'destructive',
      });
    }
  };

  const handleCancel = async () => {
    if (
      !confirm(
        'Are you sure you want to cancel your subscription? You will retain access until the end of the current period.'
      )
    )
      {return;}
    try {
      await cancelSub.mutateAsync(undefined);
      toast({
        title: 'Subscription canceled',
        description: 'Your plan will remain active until the end of the billing period.',
      });
    } catch {
      toast({
        title: 'Error',
        description: 'Failed to cancel subscription.',
        variant: 'destructive',
      });
    }
  };

  const handleReactivate = async () => {
    try {
      await reactivateSub.mutateAsync();
      toast({
        title: 'Subscription reactivated',
        description: 'Your plan will continue as normal.',
      });
    } catch {
      toast({
        title: 'Error',
        description: 'Failed to reactivate subscription.',
        variant: 'destructive',
      });
    }
  };

  const statusColor = (status: string | null | undefined) => {
    switch (status) {
      case 'active':
        return 'bg-green-500/15 text-green-600 border-green-500/30';
      case 'trialing':
        return 'bg-blue-500/15 text-blue-600 border-blue-500/30';
      case 'past_due':
        return 'bg-amber-500/15 text-amber-600 border-amber-500/30';
      case 'canceled':
        return 'bg-red-500/15 text-red-600 border-red-500/30';
      default:
        return 'bg-muted text-muted-foreground border-border';
    }
  };

  const formatDate = (d: string | null | undefined) =>
    d ? new Date(d).toLocaleDateString() : '--';
  const formatCurrency = (amount: number, currency = 'usd') =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount / 100);

  if (overviewLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">{t('settings.billingSettings')}</h2>

      {/* Current Plan */}
      <div className="p-4 rounded-lg border bg-primary/5 border-primary/20">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div>
              <p className="font-medium capitalize">{planName} Plan</p>
              <div className="flex items-center gap-2 mt-1">
                <span
                  className={cn(
                    'text-xs px-2 py-0.5 rounded-full border font-medium capitalize',
                    statusColor(sub?.status)
                  )}
                >
                  {sub?.status || 'inactive'}
                </span>
                {isCanceling && (
                  <span className="text-xs text-amber-600">
                    Cancels {formatDate(sub?.current_period_end)}
                  </span>
                )}
              </div>
              {hasActiveSub && !isCanceling && (
                <p className="text-sm text-muted-foreground mt-1">
                  {formatDate(sub?.current_period_start)} - {formatDate(sub?.current_period_end)}
                </p>
              )}
              {sub?.trial_end && (
                <p className="text-sm text-blue-600 mt-1">Trial ends {formatDate(sub.trial_end)}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isCanceling ? (
              <button
                onClick={handleReactivate}
                disabled={reactivateSub.isPending}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors text-sm disabled:opacity-50"
              >
                {reactivateSub.isPending && <Loader2 className="w-3 h-3 animate-spin" />}
                Reactivate
              </button>
            ) : (
              <button
                onClick={() => navigate('/checkout')}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors text-sm"
              >
                Upgrade Plan
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Upcoming Invoice */}
      {overview?.upcoming_invoice && (
        <div className="p-4 rounded-lg border">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Next payment</p>
              <p className="font-medium">
                {formatCurrency(
                  overview.upcoming_invoice.amount_due,
                  overview.upcoming_invoice.currency
                )}
              </p>
            </div>
            <p className="text-sm text-muted-foreground">
              {formatDate(overview.upcoming_invoice.next_payment_date)}
            </p>
          </div>
        </div>
      )}

      {/* Payment Methods */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-medium">{t('settings.paymentMethod')}</h3>
          <button
            onClick={handleManageBilling}
            disabled={createPortal.isPending}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg border hover:bg-muted transition-colors text-sm disabled:opacity-50"
          >
            {createPortal.isPending && <Loader2 className="w-3 h-3 animate-spin" />}
            Manage Subscription
          </button>
        </div>
        <div className="p-4 rounded-lg border">
          {overview?.payment_methods && overview.payment_methods.length > 0 ? (
            <div className="space-y-3">
              {overview.payment_methods.map((pm) => (
                <div key={pm.id} className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <CreditCard className="w-5 h-5 text-muted-foreground" />
                    <div>
                      <p className="text-sm font-medium capitalize">
                        {pm.brand || pm.type} {pm.last4 ? `**** ${pm.last4}` : ''}
                      </p>
                      {pm.exp_month && (
                        <p className="text-xs text-muted-foreground">
                          Expires {pm.exp_month}/{pm.exp_year}
                        </p>
                      )}
                    </div>
                  </div>
                  {pm.is_default && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
                      Default
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground text-center py-2">No payment method on file.</p>
          )}
        </div>
      </div>

      {/* Invoice History */}
      <div>
        <h3 className="font-medium mb-3">{t('settings.billingHistory')}</h3>
        <div className="rounded-lg border overflow-hidden">
          {invoicesLoading ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          ) : invoices && invoices.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th
                      scope="col"
                      className="text-left px-4 py-2 font-medium text-muted-foreground"
                    >
                      Date
                    </th>
                    <th
                      scope="col"
                      className="text-left px-4 py-2 font-medium text-muted-foreground"
                    >
                      Amount
                    </th>
                    <th
                      scope="col"
                      className="text-left px-4 py-2 font-medium text-muted-foreground"
                    >
                      Status
                    </th>
                    <th
                      scope="col"
                      className="text-right px-4 py-2 font-medium text-muted-foreground"
                    >
                      Invoice
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="border-b last:border-0">
                      <td className="px-4 py-3">{formatDate(inv.created)}</td>
                      <td className="px-4 py-3">
                        {formatCurrency(inv.amount_paid || inv.amount_due, inv.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'text-xs px-2 py-0.5 rounded-full border font-medium capitalize',
                            inv.status === 'paid'
                              ? 'bg-green-500/15 text-green-600 border-green-500/30'
                              : inv.status === 'open'
                                ? 'bg-amber-500/15 text-amber-600 border-amber-500/30'
                                : 'bg-muted text-muted-foreground border-border'
                          )}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {inv.invoice_pdf ? (
                          <a
                            href={inv.invoice_pdf}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            <Download className="w-3.5 h-3.5" />
                            PDF
                          </a>
                        ) : inv.hosted_invoice_url ? (
                          <a
                            href={inv.hosted_invoice_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline"
                          >
                            View
                          </a>
                        ) : (
                          <span className="text-muted-foreground">--</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-6 text-center text-muted-foreground">
              <CreditCard className="w-8 h-8 mx-auto mb-2 opacity-50" />
              <p>No billing history available</p>
              <p className="text-sm mt-1">Invoices will appear here once billing is configured</p>
            </div>
          )}
        </div>
      </div>

      {/* Cancel Subscription */}
      {hasActiveSub && !isCanceling && (
        <div className="pt-4 border-t">
          <button
            onClick={handleCancel}
            disabled={cancelSub.isPending}
            className="flex items-center gap-2 text-sm text-red-600 hover:text-red-700 transition-colors disabled:opacity-50"
          >
            {cancelSub.isPending && <Loader2 className="w-3 h-3 animate-spin" />}
            Cancel Subscription
          </button>
        </div>
      )}

      <ComparePlansPanel />
    </div>
  );
}

function ComparePlansPanel() {
  const tiersQuery = useAvailableTiers();
  const compareQuery = useTierComparison();

  if (tiersQuery.isLoading || compareQuery.isLoading) {
    return null;
  }
  const tiers = tiersQuery.data?.tiers ?? [];
  if (tiers.length === 0) return null;

  const limits = compareQuery.data?.limits;
  const limitKeys = limits
    ? Array.from(
        new Set(
          Object.values(limits)
            .filter((v): v is Record<string, number | string | null> => Boolean(v))
            .flatMap((v) => Object.keys(v))
        )
      )
    : [];

  return (
    <div className="pt-6 border-t space-y-3">
      <h3 className="text-base font-semibold">Compare plans</h3>
      <p className="text-sm text-muted-foreground">
        What's included in each tier. Limits sourced from the backend tier registry.
      </p>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left font-mono text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-2">Limit</th>
              {tiers.map((t) => (
                <th key={t.tier} className="px-4 py-2 capitalize">
                  {t.tier}
                  {t.is_current && (
                    <span className="ml-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] text-primary">
                      current
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {limitKeys.map((key) => (
              <tr key={key} className="border-t">
                <td className="px-4 py-2 font-mono text-xs text-muted-foreground">{key}</td>
                {tiers.map((t) => (
                  <td key={t.tier} className="px-4 py-2 tabular-nums">
                    {String(limits?.[t.tier]?.[key] ?? '—')}
                  </td>
                ))}
              </tr>
            ))}
            {limitKeys.length === 0 && (
              <tr>
                <td
                  colSpan={tiers.length + 1}
                  className="px-4 py-3 text-center text-muted-foreground"
                >
                  No limit data available.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function GDPRSettings() {
  const { t } = useTranslation();
  const { toast } = useToast();

  // API hooks for GDPR operations
  const exportData = useExportData();
  const requestDeletion = useRequestDeletion();

  const [exportStatus, setExportStatus] = useState<'idle' | 'processing' | 'ready'>('idle');

  // Handle data export request
  const handleExport = async () => {
    setExportStatus('processing');
    try {
      await exportData.mutateAsync();
      setExportStatus('ready');
    } catch {
      setExportStatus('idle');
      toast({
        title: 'Export failed',
        description: 'Your data could not be exported. Try again.',
        variant: 'destructive',
      });
    }
  };

  // Handle account deletion request
  const handleDeleteRequest = async () => {
    if (
      !confirm('Are you sure you want to request account deletion? This action cannot be undone.')
    ) {
      return;
    }
    try {
      await requestDeletion.mutateAsync('User requested account deletion');
      alert('Deletion request submitted. You will receive an email confirmation.');
    } catch {
      toast({
        title: 'Deletion request not sent',
        description: 'Your account has not been deleted. Contact support to request deletion.',
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">{t('settings.gdprSettings')}</h2>

      <div className="p-4 rounded-lg border border-amber-500/30 bg-amber-500/10">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-500 mt-0.5" />
          <div>
            <p className="font-medium">{t('settings.gdprNotice')}</p>
            <p className="text-sm text-muted-foreground mt-1">{t('settings.gdprNoticeDesc')}</p>
          </div>
        </div>
      </div>

      <div>
        <h3 className="font-medium mb-3">{t('settings.exportData')}</h3>
        <p className="text-sm text-muted-foreground mb-3">{t('settings.exportDataDesc')}</p>
        <button
          onClick={handleExport}
          disabled={exportStatus === 'processing' || exportData.isPending}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
        >
          {exportStatus === 'processing' || exportData.isPending ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {t('settings.processing')}
            </>
          ) : exportStatus === 'ready' ? (
            <>
              <Download className="w-4 h-4" />
              {t('settings.downloadReady')}
            </>
          ) : (
            <>
              <Download className="w-4 h-4" />
              {t('settings.requestExport')}
            </>
          )}
        </button>
      </div>

      <div className="border-t pt-6">
        <h3 className="font-medium mb-3 text-red-500">{t('settings.deleteAccount')}</h3>
        <p className="text-sm text-muted-foreground mb-3">{t('settings.deleteAccountDesc')}</p>
        <button
          onClick={handleDeleteRequest}
          disabled={requestDeletion.isPending}
          className="flex items-center gap-2 px-4 py-2 rounded-lg border border-red-500 text-red-500 hover:bg-red-500/10 transition-colors disabled:opacity-50"
        >
          {requestDeletion.isPending ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Trash2 className="w-4 h-4" />
          )}
          {t('settings.deleteAccountButton')}
        </button>
      </div>
    </div>
  );
}

function TrustEngineSettings() {
  const tenant = useTenantStore((state) => state.tenant);
  const tenantSettings = (tenant?.settings ?? {}) as Record<string, unknown>;

  // Seed initial state from the tenant's persisted settings, falling
  // back to the same defaults the onboarding flow ships.
  const [healthyThreshold, setHealthyThreshold] = useState(
    typeof tenantSettings.trust_threshold_autopilot === 'number'
      ? (tenantSettings.trust_threshold_autopilot as number)
      : 70
  );
  const [degradedThreshold, setDegradedThreshold] = useState(
    typeof tenantSettings.trust_threshold_alert === 'number'
      ? (tenantSettings.trust_threshold_alert as number)
      : 40
  );
  const [autopilotEnabled, setAutopilotEnabled] = useState(
    tenantSettings.automation_mode !== 'manual'
  );
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const handleSave = async () => {
    setSaveStatus('saving');
    try {
      await apiClient.post('/onboarding/trust-gate-config', {
        trust_threshold_autopilot: healthyThreshold,
        trust_threshold_alert: degradedThreshold,
        max_daily_actions:
          typeof tenantSettings.max_daily_actions === 'number'
            ? (tenantSettings.max_daily_actions as number)
            : 100,
      });
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus('idle'), 2000);
    } catch {
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 3000);
    }
  };

  const dirty =
    healthyThreshold !==
      (typeof tenantSettings.trust_threshold_autopilot === 'number'
        ? (tenantSettings.trust_threshold_autopilot as number)
        : 70) ||
    degradedThreshold !==
      (typeof tenantSettings.trust_threshold_alert === 'number'
        ? (tenantSettings.trust_threshold_alert as number)
        : 40);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">Trust Engine Configuration</h2>
          <p className="text-sm text-muted-foreground">
            Configure signal health thresholds that control when automations can execute. The Trust
            Engine ensures automations only run when signal quality meets safety requirements.
          </p>
        </div>
        <button
          onClick={handleSave}
          disabled={!dirty || saveStatus === 'saving'}
          className={cn(
            'flex-shrink-0 h-10 inline-flex items-center gap-2 px-4 rounded-lg text-sm font-medium',
            'bg-primary text-primary-foreground transition-opacity hover:brightness-110',
            'disabled:opacity-50 disabled:cursor-not-allowed',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          )}
        >
          {saveStatus === 'saving'
            ? 'Saving…'
            : saveStatus === 'saved'
              ? 'Saved ✓'
              : saveStatus === 'error'
                ? 'Retry'
                : 'Save thresholds'}
        </button>
      </div>

      <div className="space-y-6">
        {/* Healthy Threshold */}
        <div className="p-4 rounded-xl border border-green-500/20 bg-green-500/5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <label className="font-medium text-green-400">Healthy Threshold</label>
              <p className="text-sm text-muted-foreground mt-0.5">
                Signal health at or above this value enables autopilot execution
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={100}
                value={healthyThreshold}
                onChange={(e) => setHealthyThreshold(Number(e.target.value))}
                className="w-20 px-3 py-2 rounded-lg border border-foreground/10 bg-transparent text-center font-mono text-lg focus:outline-none focus:ring-2 focus:ring-green-500/30"
              />
              <span className="text-muted-foreground text-sm">/100</span>
            </div>
          </div>
          <div className="w-full bg-foreground/10 rounded-full h-2">
            <div
              className="bg-green-500 rounded-full h-2 transition-colors"
              style={{ width: `${healthyThreshold}%` }}
            />
          </div>
        </div>

        {/* Degraded Threshold */}
        <div className="p-4 rounded-xl border border-amber-500/20 bg-amber-500/5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <label className="font-medium text-amber-400">Degraded Threshold</label>
              <p className="text-sm text-muted-foreground mt-0.5">
                Below healthy but above this value triggers alerts and holds execution
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={100}
                value={degradedThreshold}
                onChange={(e) => setDegradedThreshold(Number(e.target.value))}
                className="w-20 px-3 py-2 rounded-lg border border-foreground/10 bg-transparent text-center font-mono text-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
              <span className="text-muted-foreground text-sm">/100</span>
            </div>
          </div>
          <div className="w-full bg-foreground/10 rounded-full h-2">
            <div
              className="bg-amber-500 rounded-full h-2 transition-colors"
              style={{ width: `${degradedThreshold}%` }}
            />
          </div>
        </div>

        {/* Below Degraded Info */}
        <div className="p-4 rounded-xl border border-red-500/20 bg-red-500/5">
          <div>
            <label className="font-medium text-red-400">Unhealthy Zone</label>
            <p className="text-sm text-muted-foreground mt-0.5">
              Below {degradedThreshold}: All automations blocked. Manual action required.
            </p>
          </div>
        </div>

        {/* Autopilot Toggle */}
        <div className="p-4 rounded-xl border border-foreground/10 bg-foreground/5">
          <div className="flex items-center justify-between">
            <div>
              <label className="font-medium">Autopilot Mode</label>
              <p className="text-sm text-muted-foreground mt-0.5">
                When enabled, automations execute automatically when signal health is above the
                healthy threshold ({healthyThreshold})
              </p>
            </div>
            <button
              onClick={() => setAutopilotEnabled(!autopilotEnabled)}
              className={cn(
                'relative w-12 h-6 rounded-full transition-colors',
                autopilotEnabled ? 'bg-primary' : 'bg-muted'
              )}
            >
              <span
                className={cn(
                  'absolute top-1 w-4 h-4 bg-white rounded-full transition-transform',
                  autopilotEnabled ? 'translate-x-7' : 'translate-x-1'
                )}
              />
            </button>
          </div>
        </div>

        {/* Visual summary */}
        <div className="p-4 rounded-xl border border-foreground/10 bg-foreground/5">
          <h3 className="font-medium mb-3">Trust Gate Logic</h3>
          <div className="space-y-2 text-sm">
            <div className="flex items-center gap-3">
              <span className="w-3 h-3 rounded-full bg-green-500" />
              <span>
                Score {'>='} {healthyThreshold}: <strong className="text-green-400">PASS</strong> -
                Autopilot {autopilotEnabled ? 'executes' : 'disabled (manual only)'}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="w-3 h-3 rounded-full bg-amber-500" />
              <span>
                Score {degradedThreshold}-{healthyThreshold - 1}:{' '}
                <strong className="text-amber-400">HOLD</strong> - Alert only, no auto-execution
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="w-3 h-3 rounded-full bg-red-500" />
              <span>
                Score {'<'} {degradedThreshold}: <strong className="text-red-400">BLOCK</strong> -
                Manual action required
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Settings;
