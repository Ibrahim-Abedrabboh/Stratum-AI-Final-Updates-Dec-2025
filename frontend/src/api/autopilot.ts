/**
 * Stratum AI - Autopilot API Hooks
 *
 * React Query hooks for autopilot action management:
 * - Action queue
 * - Approval workflow
 * - Status monitoring
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './client';

// =============================================================================
// Types
// =============================================================================

export type ActionStatus =
  | 'queued'
  | 'pending_approval'
  | 'approved'
  | 'applied'
  | 'failed'
  | 'dismissed';

export type ActionType =
  | 'budget_increase'
  | 'budget_decrease'
  | 'pause_campaign'
  | 'pause_adset'
  | 'pause_creative'
  | 'enable_campaign'
  | 'enable_adset'
  | 'enable_creative'
  | 'bid_increase'
  | 'bid_decrease';

export interface ActionApprover {
  id: number;
  name: string | null;
  department: string | null;
}

export interface AutopilotAction {
  id: string;
  date: string;
  action_type: ActionType;
  entity_type: 'campaign' | 'adset' | 'creative';
  entity_id: string;
  entity_name: string | null;
  platform: string;
  action_json: Record<string, unknown>;
  before_value: Record<string, unknown> | null;
  after_value: Record<string, unknown> | null;
  status: ActionStatus;
  created_at: string;
  approved_at: string | null;
  applied_at: string | null;
  error: string | null;
  /** True when the enforcement gate soft-blocked this action and an
   *  operator confirmation is required to execute it. */
  requires_confirmation: boolean;
  confirmation_token: string | null;
  /** Who accepted this action (accountability surface); null until approved. */
  approved_by: ActionApprover | null;
}

export interface AutopilotStatus {
  autopilot_level: number;
  autopilot_level_name: string;
  pending_actions: number;
  caps: {
    max_daily_budget_change: number;
    max_budget_pct_change: number;
    max_actions_per_day: number;
  };
  enabled: boolean;
}

export interface ActionsSummary {
  days: number;
  start_date: string;
  status_counts: Record<ActionStatus, number>;
  type_counts: Record<ActionType, number>;
  platform_counts: Record<string, number>;
  total: number;
  pending_approval: number;
  success_rate: number;
}

export interface QueueActionRequest {
  action_type: ActionType;
  entity_type: 'campaign' | 'adset' | 'creative';
  entity_id: string;
  entity_name: string;
  platform: string;
  action_json: Record<string, unknown>;
  before_value?: Record<string, unknown>;
}

// =============================================================================
// Query Hooks
// =============================================================================

/**
 * Get current autopilot status for a tenant.
 */
export function useAutopilotStatus(tenantId: number) {
  return useQuery({
    queryKey: ['autopilot-status', tenantId],
    queryFn: async () => {
      const response = await apiClient.get<{ data: AutopilotStatus }>(`/tenant/${tenantId}/autopilot/status`);
      return response.data.data;
    },
    enabled: !!tenantId,
    staleTime: 60 * 1000, // 1 minute
    refetchInterval: 30 * 1000, // Refetch every 30 seconds
  });
}

/**
 * Get actions for a tenant.
 */
export function useAutopilotActions(
  tenantId: number,
  filters?: {
    date?: string;
    status?: ActionStatus;
    platform?: string;
    limit?: number;
  }
) {
  return useQuery({
    queryKey: ['autopilot-actions', tenantId, filters],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters?.date) params.append('date', filters.date);
      if (filters?.status) params.append('status', filters.status);
      if (filters?.platform) params.append('platform', filters.platform);
      if (filters?.limit) params.append('limit', filters.limit.toString());

      const response = await apiClient.get<{
        data: { actions: AutopilotAction[]; count: number };
      }>(`/tenant/${tenantId}/autopilot/actions?${params}`);
      return response.data.data;
    },
    enabled: !!tenantId,
    staleTime: 30 * 1000, // 30 seconds
    refetchInterval: 60 * 1000, // Refetch every minute
  });
}

/**
 * Get actions summary for a tenant.
 */
export function useActionsSummary(tenantId: number, days: number = 7) {
  return useQuery({
    queryKey: ['autopilot-summary', tenantId, days],
    queryFn: async () => {
      const response = await apiClient.get<{ data: ActionsSummary }>(
        `/tenant/${tenantId}/autopilot/actions/summary?days=${days}`
      );
      return response.data.data;
    },
    enabled: !!tenantId,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

// =============================================================================
// Outcome Summary — powers the upgrade nudges
// =============================================================================

export type OutcomePeriod = '24h' | '7d' | '30d';

export interface OutcomeSummary {
  period_start: string;
  period_end: string;
  total_value_cents: number;
  decisions_count: number;
  saved_cents: number;
  earned_cents: number;
  prevented_cents: number;
  confidence_breakdown: Record<'low' | 'medium' | 'high', number>;
}

/**
 * Aggregate outcomes for the current tenant over a period. Drives the
 * OutcomeNudge upgrade trigger — only renders when total_value_cents
 * crosses the eligibility threshold + tenant is on Starter/trial.
 *
 * Phase A returns 0/0/0 for everyone (stub estimator); Phase B swaps
 * in counterfactual numbers.
 */
export function useAutopilotOutcomeSummary(tenantId: number, period: OutcomePeriod = '7d') {
  return useQuery({
    queryKey: ['autopilot-outcomes', tenantId, period],
    queryFn: async () => {
      const response = await apiClient.get<{ data: OutcomeSummary }>(
        `/tenant/${tenantId}/autopilot/outcomes/summary?period=${period}`
      );
      return response.data.data;
    },
    enabled: !!tenantId,
    // Cheap to recompute on the backend (single aggregate query); refresh
    // every 5 min so a fresh autopilot decision can update the nudge
    // without a full page reload.
    staleTime: 5 * 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });
}

/**
 * Get a specific action by ID.
 */
export function useAutopilotAction(tenantId: number, actionId: string) {
  return useQuery({
    queryKey: ['autopilot-action', tenantId, actionId],
    queryFn: async () => {
      const response = await apiClient.get<{ data: { action: AutopilotAction } }>(
        `/tenant/${tenantId}/autopilot/actions/${actionId}`
      );
      return response.data.data.action;
    },
    enabled: !!tenantId && !!actionId,
  });
}

// =============================================================================
// Mutation Hooks
// =============================================================================

/**
 * Queue a new action.
 */
export function useQueueAction(tenantId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (request: QueueActionRequest) => {
      const response = await apiClient.post<{
        data: {
          action: AutopilotAction;
          auto_approved: boolean;
          requires_approval: boolean;
          reason: string | null;
        };
      }>(`/tenant/${tenantId}/autopilot/actions`, request);
      return response.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['autopilot-actions', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['autopilot-status', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['autopilot-summary', tenantId] });
    },
  });
}

/**
 * Approve an action.
 */
export function useApproveAction(tenantId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (actionId: string) => {
      const response = await apiClient.post<{ data: { action: AutopilotAction } }>(
        `/tenant/${tenantId}/autopilot/actions/${actionId}/approve`
      );
      return response.data.data.action;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['autopilot-actions', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['autopilot-status', tenantId] });
    },
  });
}

/**
 * Confirm a soft-blocked action (enforcement override) and execute it.
 *
 * The backend consumes the action's stored confirmation token, audit-logs
 * the override, and dispatches execution. Hard-blocked actions cannot be
 * confirmed.
 */
export function useConfirmAction(tenantId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      actionId,
      overrideReason,
    }: {
      actionId: string;
      overrideReason?: string;
    }) => {
      const response = await apiClient.post<{
        data: { action: AutopilotAction; message: string };
      }>(
        `/tenant/${tenantId}/autopilot/actions/${actionId}/confirm`,
        overrideReason ? { override_reason: overrideReason } : undefined
      );
      return response.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['autopilot-actions', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['autopilot-status', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['autopilot-summary', tenantId] });
    },
  });
}

/**
 * Approve multiple actions at once.
 */
export function useApproveAllActions(tenantId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (actionIds?: string[]) => {
      const response = await apiClient.post<{ data: { approved_count: number } }>(
        `/tenant/${tenantId}/autopilot/actions/approve-all`,
        actionIds ? { action_ids: actionIds } : undefined
      );
      return response.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['autopilot-actions', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['autopilot-status', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['autopilot-summary', tenantId] });
    },
  });
}

/**
 * Dismiss an action.
 */
export function useDismissAction(tenantId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (actionId: string) => {
      const response = await apiClient.post<{ data: { action: AutopilotAction } }>(
        `/tenant/${tenantId}/autopilot/actions/${actionId}/dismiss`
      );
      return response.data.data.action;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['autopilot-actions', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['autopilot-status', tenantId] });
    },
  });
}

// =============================================================================
// Enforcement settings + emergency stop (freeze)
// =============================================================================

export interface EnforcementSettings {
  /** Guardrails toggle. False DISABLES enforcement checks (loosens control). */
  enforcement_enabled: boolean;
  /** Emergency stop. True halts ALL autopilot execution regardless of mode. */
  autopilot_frozen: boolean;
  default_mode: 'advisory' | 'soft_block' | 'hard_block';
}

/**
 * Read the tenant's enforcement settings, including the emergency-stop
 * (`autopilot_frozen`) state that powers the kill switch UI.
 */
export function useEnforcementSettings(tenantId: number) {
  return useQuery({
    queryKey: ['enforcement-settings', tenantId],
    queryFn: async () => {
      const response = await apiClient.get<{
        data: { settings: EnforcementSettings };
      }>(`/tenant/${tenantId}/autopilot/enforcement/settings`);
      return response.data.data.settings;
    },
    enabled: !!tenantId,
    staleTime: 30 * 1000,
    refetchInterval: 30 * 1000,
  });
}

/**
 * Toggle the autopilot emergency stop. Freezing (`frozen: true`) halts all
 * execution — the apply worker skips approved actions and the
 * approve/confirm endpoints refuse — so nothing reaches a platform until
 * autopilot is resumed. Invalidates settings + action/status queries so the
 * whole autopilot surface reflects the new state immediately.
 */
export function useSetFreeze(tenantId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ frozen, reason }: { frozen: boolean; reason?: string }) => {
      const response = await apiClient.post<{
        data: { autopilot_frozen: boolean; message: string };
      }>(`/tenant/${tenantId}/autopilot/enforcement/freeze`, { frozen, reason });
      return response.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['enforcement-settings', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['autopilot-status', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['autopilot-actions', tenantId] });
    },
  });
}

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Get human-readable action type label.
 */
export function getActionTypeLabel(type: ActionType): string {
  const labels: Record<ActionType, string> = {
    budget_increase: 'Budget Increase',
    budget_decrease: 'Budget Decrease',
    pause_campaign: 'Pause Campaign',
    pause_adset: 'Pause Ad Set',
    pause_creative: 'Pause Creative',
    enable_campaign: 'Enable Campaign',
    enable_adset: 'Enable Ad Set',
    enable_creative: 'Enable Creative',
    bid_increase: 'Bid Increase',
    bid_decrease: 'Bid Decrease',
  };
  return labels[type] || type;
}

/**
 * Get status color for UI.
 */
export function getActionStatusColor(status: ActionStatus): string {
  const colors: Record<ActionStatus, string> = {
    queued: 'yellow',
    pending_approval: 'orange',
    approved: 'blue',
    applied: 'green',
    failed: 'red',
    dismissed: 'gray',
  };
  return colors[status] || 'gray';
}

/**
 * Get status label.
 */
export function getActionStatusLabel(status: ActionStatus): string {
  const labels: Record<ActionStatus, string> = {
    queued: 'Pending Approval',
    pending_approval: 'Needs Confirmation',
    approved: 'Approved',
    applied: 'Applied',
    failed: 'Failed',
    dismissed: 'Dismissed',
  };
  return labels[status] || status;
}
