/**
 * Tenant Switcher - Multi-Account/Workspace Switcher
 *
 * Dropdown in the dashboard header that allows users with memberships
 * in multiple tenants to switch between them. On switch, new JWT tokens
 * are issued scoped to the selected tenant.
 *
 * Behavior:
 * - Hidden if user belongs to only 1 tenant (or 0)
 * - Shows dropdown with all available tenants and the user's role in each
 * - Highlights the currently active tenant
 * - On switch: calls POST /auth/switch-tenant, stores new tokens,
 *   updates tenant store, and reloads dashboard data
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useTenantStore } from '@/stores/tenantStore';
import apiClient, {
  beginTenantSwitch,
  endTenantSwitch,
  setAccessToken,
  setRefreshToken,
  setTenantId as setApiTenantId,
} from '@/api/client';
import {
  BuildingOffice2Icon,
  ChevronUpDownIcon,
  CheckIcon,
  ArrowsRightLeftIcon,
} from '@heroicons/react/24/outline';
import { cn } from '@/lib/utils';
import { tx } from '@/i18n/tx';

interface TenantMembership {
  tenant_id: number;
  tenant_name: string;
  tenant_slug: string;
  tenant_plan: string;
  role: string;
  is_default: boolean;
  is_active: boolean;
}

export default function TenantSwitcher() {
  const { updateUser } = useAuth();
  const { tenantId, setTenantId, setTenant } = useTenantStore();
  const [tenants, setTenants] = useState<TenantMembership[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Fetch available tenants on mount
  useEffect(() => {
    if (loaded) return;

    apiClient
      .get('/auth/tenants')
      .then((res) => {
        const data = res.data?.data || res.data || [];
        if (Array.isArray(data)) {
          setTenants(data);
        }
        setLoaded(true);
      })
      .catch(() => {
        setLoaded(true);
      });
  }, [loaded]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const handleSwitch = useCallback(
    async (targetTenant: TenantMembership) => {
      if (targetTenant.tenant_id === tenantId || isSwitching) return;

      setIsSwitching(true);
      // The switch ends the current access token; keep requests still in
      // flight with it from refreshing or redirecting until the page reloads.
      // Waits for a running refresh, so the tokens read below are current.
      await beginTenantSwitch();
      let reloading = false;
      try {
        // Send the refresh token this switch replaces so the server ends it;
        // otherwise it stays usable for up to 7 days after we overwrite it.
        const currentRefreshToken = sessionStorage.getItem('refresh_token');
        const res = await apiClient.post('/auth/switch-tenant', {
          tenant_id: targetTenant.tenant_id,
          ...(currentRefreshToken ? { refresh_token: currentRefreshToken } : {}),
        });

        const data = res.data?.data || res.data;

        if (data?.access_token) {
          // Store new tokens
          setAccessToken(data.access_token);
          if (data.refresh_token) {
            setRefreshToken(data.refresh_token);
          }

          // Update tenant context
          setApiTenantId(data.tenant_id);
          setTenantId(data.tenant_id);
          setTenant({
            id: data.tenant_id,
            name: data.tenant_name || targetTenant.tenant_name,
            slug: targetTenant.tenant_slug,
            domain: null,
            plan: targetTenant.tenant_plan,
            plan_expires_at: null,
            max_users: 0,
            max_campaigns: 0,
            settings: {},
            feature_flags: {},
            created_at: '',
            updated_at: '',
          });

          // Update auth context user with new role/tenant
          updateUser({
            tenant_id: data.tenant_id,
            role: data.role as 'superadmin' | 'admin' | 'manager' | 'analyst' | 'viewer',
          });

          setIsOpen(false);

          // Reload page to reset all data queries for the new tenant
          reloading = true;
          window.location.reload();
        }
      } catch (err) {
        // no-op
      } finally {
        if (!reloading) {
          endTenantSwitch();
        }
        setIsSwitching(false);
      }
    },
    [tenantId, isSwitching, setTenantId, setTenant, updateUser]
  );

  // Don't show if user has 0 or 1 tenant
  if (tenants.length <= 1) return null;

  const activeTenant = tenants.find((t) => t.tenant_id === tenantId);
  const activeName = activeTenant?.tenant_name || 'Select Workspace';

  const roleColors: Record<string, string> = {
    superadmin: 'text-primary bg-primary/10',
    admin: 'text-info bg-info/10',
    manager: 'text-success bg-success/10',
    analyst: 'text-warning bg-warning/10',
    viewer: 'text-muted-foreground bg-muted-foreground/10',
  };

  return (
    <div ref={dropdownRef} className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        disabled={isSwitching}
        className={cn(
          'flex items-center gap-2 px-3 py-2 rounded-lg border transition-colors text-sm',
          isOpen
            ? 'bg-foreground/10 border-primary/30 text-foreground'
            : 'bg-foreground/5 border-foreground/10 text-foreground/80 hover:bg-foreground/10 hover:border-foreground/20'
        )}
      >
        <BuildingOffice2Icon className="w-4 h-4 text-info flex-shrink-0" />
        <span className="truncate max-w-[140px] font-medium">{tx(activeName)}</span>
        {isSwitching ? (
          <ArrowsRightLeftIcon className="w-4 h-4 text-info animate-spin flex-shrink-0" />
        ) : (
          <ChevronUpDownIcon className="w-4 h-4 text-muted-foreground flex-shrink-0" />
        )}
      </button>

      {isOpen && (
        <div
          className="absolute top-full start-0 min-[1440px]:start-auto min-[1440px]:end-0 mt-1.5 w-80 max-w-[calc(100vw-32px)] rounded-2xl shadow-2xl z-50 overflow-hidden"
          style={{
            background: 'hsl(var(--card))',
            backdropFilter: 'blur(40px)',
            border: '1px solid hsl(var(--foreground) / 0.1)',
          }}
        >
          {/* Header */}
          <div
            className="px-4 py-3"
            style={{ borderBottom: '1px solid hsl(var(--foreground) / 0.06)' }}
          >
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              {tx('Switch Workspace')}
            </p>
          </div>

          {/* Tenant List */}
          <div className="max-h-72 overflow-y-auto py-1">
            {tenants.map((t) => {
              const isActive = t.tenant_id === tenantId;
              return (
                <button
                  key={t.tenant_id}
                  onClick={() => handleSwitch(t)}
                  disabled={isActive || isSwitching}
                  className={cn(
                    'w-full flex items-center gap-3 px-4 py-3 text-start transition-colors',
                    isActive ? 'bg-info/10' : 'hover:bg-foreground/5'
                  )}
                >
                  <div
                    className={cn(
                      'w-7 h-7 rounded-xl flex items-center justify-center flex-shrink-0',
                      isActive ? 'bg-info/20' : 'bg-foreground/5'
                    )}
                  >
                    <span
                      className={cn(
                        'text-xs font-bold',
                        isActive ? 'text-info' : 'text-muted-foreground'
                      )}
                    >
                      {t.tenant_name
                        .split(' ')
                        .map((w) => w[0])
                        .join('')
                        .toUpperCase()
                        .slice(0, 2)}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0">
                    <p
                      className={cn(
                        'text-sm font-medium truncate',
                        isActive ? 'text-info' : 'text-foreground/90'
                      )}
                    >
                      {t.tenant_name}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span
                        className={cn(
                          'text-[10px] font-medium px-1.5 py-0.5 rounded capitalize',
                          roleColors[t.role] || 'text-muted-foreground bg-muted-foreground/10'
                        )}
                      >
                        {tx(t.role)}
                      </span>
                      <span className="text-[10px] text-muted-foreground capitalize">
                        {t.tenant_plan}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {t.is_default && (
                      <span className="text-[10px] font-medium text-warning bg-warning/10 px-1.5 py-0.5 rounded">
                        {tx('Default')}
                      </span>
                    )}
                    {isActive && <CheckIcon className="w-4 h-4 text-info" />}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Footer */}
          <div
            className="px-4 py-2.5"
            style={{ borderTop: '1px solid hsl(var(--foreground) / 0.06)' }}
          >
            <p className="text-[11px] text-muted-foreground">
              {tx('{{count}} workspace{{s}} available', { count: tenants.length, s: tenants.length !== 1 ? 's' : '' })}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
