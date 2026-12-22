/**
 * CommandCenterPanel — the Command Center on the Overview board, with Apply
 * and Dismiss.
 *
 * Apply asks for confirmation, then queues the campaign's scored action
 * through the server (owner decisions: scale = +20% daily budget, fix =
 * -20%, pause = pause). The server sends it through the autopilot queue, so
 * the trust gate and approval rules decide whether and when it runs; the
 * panel reports what happened.
 *
 * Dismiss asks for confirmation, then hides the campaign's recommendation
 * until its nightly recommendation changes (owner decision). Nothing changes
 * on the ad platform.
 */

import { useState } from 'react';
import { CommandCenter } from '@/components/CommandCenter';
import { ConfirmDrawer } from '@/components/primitives/ConfirmDrawer';
import { meetsRoleRequirement } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/contexts/AuthContext';
import {
  useApplyCommandCenterAction,
  useCommandCenter,
  useDismissCommandCenterRecommendation,
  type CommandCenterItem,
} from '@/api/hooks/useTenantDashboard';

const BUDGET_STEP_PCT = 20;

const ACTION_COPY: Record<string, { summary: string; confirm: string }> = {
  scale: {
    summary: `Raise the daily budget by ${BUDGET_STEP_PCT}%`,
    confirm: 'Queue budget increase',
  },
  fix: {
    summary: `Lower the daily budget by ${BUDGET_STEP_PCT}%`,
    confirm: 'Queue budget decrease',
  },
  pause: { summary: 'Pause the campaign', confirm: 'Queue pause' },
};

function errorDetail(err: unknown, fallback = 'The action could not be queued.'): string {
  const e = err as { response?: { data?: { detail?: string } }; message?: string };
  return e?.response?.data?.detail ?? e?.message ?? fallback;
}

interface CommandCenterPanelProps {
  tenantId: number;
}

export function CommandCenterPanel({ tenantId }: CommandCenterPanelProps) {
  const [pending, setPending] = useState<CommandCenterItem | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorTitle, setErrorTitle] = useState('Not queued.');
  const [dismissing, setDismissing] = useState<CommandCenterItem | null>(null);
  // Day of the scores in the table the user acted on (it may be filtered).
  const [actedScoreDate, setActedScoreDate] = useState<string | null>(null);
  const { user } = useAuth();
  // The server accepts Apply and Dismiss from managers and above only.
  const canAct = !!user?.role && meetsRoleRequirement(user.role, 'manager');
  const apply = useApplyCommandCenterAction(tenantId);
  const dismiss = useDismissCommandCenterRecommendation(tenantId);
  // Same query the table uses (served from cache): the day of the shown
  // scores, sent with Apply so a changed score is refused.
  const { data } = useCommandCenter(tenantId);
  const dismissedCount = data?.summary.dismissed ?? 0;

  const copy = pending ? ACTION_COPY[pending.action] : undefined;

  const handleConfirm = async () => {
    if (!pending) return;
    const name = pending.campaign_name;
    try {
      const result = await apply.mutateAsync({
        campaignId: pending.campaign_id,
        expectedAction: pending.action,
        scoreDate: actedScoreDate ?? data?.scored_as_of ?? null,
      });
      setErrorMsg(null);
      setStatusMsg(
        result.auto_approved
          ? `${name}: applied automatically under your autopilot settings.`
          : `${name}: queued and waiting for approval${result.reason ? ` (${result.reason})` : ''}.`
      );
    } catch (err) {
      setStatusMsg(null);
      setErrorTitle('Not queued.');
      setErrorMsg(`${name}: ${errorDetail(err)}`);
    } finally {
      setPending(null);
    }
  };

  const handleDismiss = async () => {
    if (!dismissing) return;
    const name = dismissing.campaign_name;
    try {
      await dismiss.mutateAsync({
        campaignId: dismissing.campaign_id,
        expectedAction: dismissing.action,
        scoreDate: actedScoreDate ?? data?.scored_as_of ?? null,
      });
      setErrorMsg(null);
      setStatusMsg(`${name}: dismissed until its recommendation changes.`);
    } catch (err) {
      setStatusMsg(null);
      setErrorTitle('Not dismissed.');
      setErrorMsg(`${name}: ${errorDetail(err, 'The recommendation could not be dismissed.')}`);
    } finally {
      setDismissing(null);
    }
  };

  return (
    <div className="space-y-3">
      {statusMsg && (
        <div
          role="status"
          className="px-4 py-2 rounded-xl border border-border bg-muted/40 text-meta text-foreground"
        >
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-2 rounded-xl border border-danger/30 bg-danger/8 text-meta text-foreground"
        >
          <span className="font-medium text-danger">{errorTitle}</span> {errorMsg}
        </div>
      )}

      {dismissedCount > 0 && (
        <p className="text-meta text-muted-foreground">
          {dismissedCount === 1
            ? '1 recommendation dismissed until it changes.'
            : `${dismissedCount} recommendations dismissed until they change.`}
        </p>
      )}
      {!canAct && (
        <p className="text-meta text-muted-foreground">
          Apply and Dismiss are available to managers and admins.
        </p>
      )}

      <CommandCenter
        tenantId={tenantId}
        actionsDisabledReason={canAct ? undefined : 'Managers and admins only'}
        onApply={
          canAct
            ? (item, scoredAsOf) => {
                setStatusMsg(null);
                setErrorMsg(null);
                setActedScoreDate(scoredAsOf);
                setPending(item);
              }
            : undefined
        }
        onDismiss={
          canAct
            ? (item, scoredAsOf) => {
                setStatusMsg(null);
                setErrorMsg(null);
                setActedScoreDate(scoredAsOf);
                setDismissing(item);
              }
            : undefined
        }
      />

      <ConfirmDrawer
        open={dismissing !== null}
        onOpenChange={(open) => {
          if (!open && !dismiss.isPending) setDismissing(null);
        }}
        title={dismissing ? `Dismiss the recommendation for ${dismissing.campaign_name}?` : 'Dismiss'}
        description="The campaign is hidden from the Command Center until its recommendation changes. Nothing changes on the ad platform."
        confirmLabel="Dismiss recommendation"
        cancelLabel="Cancel"
        onConfirm={handleDismiss}
        loading={dismiss.isPending}
      />

      <ConfirmDrawer
        open={pending !== null && copy !== undefined}
        onOpenChange={(open) => {
          if (!open && !apply.isPending) setPending(null);
        }}
        title={pending ? `${copy?.summary} for ${pending.campaign_name}?` : 'Confirm action'}
        description={
          copy
            ? `${copy.summary}. The action goes through the trust gate and your autopilot approval rules: it is blocked if signal health is not current, and it may wait for approval before it reaches the ad platform.`
            : ''
        }
        variant={pending?.action === 'scale' ? 'warning' : 'default'}
        confirmLabel={copy?.confirm ?? 'Confirm'}
        cancelLabel="Cancel"
        onConfirm={handleConfirm}
        loading={apply.isPending}
      />
    </div>
  );
}
