/**
 * Google Analytics 4 card on the Integrations page: sign in with Google,
 * choose a property, see when it was last compared, disconnect.
 */

import { useEffect, useRef, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import {
  useChooseGA4Property,
  useCompleteGA4,
  useDisconnectGA4,
  useGA4Properties,
  useGA4Status,
  useStartGA4,
  type GA4Status,
} from '@/api/ga4';
import { getApiErrorMessage } from '@/lib/apiError';
import { Card } from '@/components/primitives/Card';
import { ConfirmDrawer } from '@/components/primitives/ConfirmDrawer';
import { StatusPill, type StatusPillVariant } from '@/components/primitives/StatusPill';
import { dateLocale, tx } from '@/i18n/tx';
import { cn } from '@/lib/utils';

const PILL: Record<GA4Status['status'], { variant: StatusPillVariant; label: string } | null> = {
  disconnected: null,
  pending_property: { variant: 'degraded', label: 'Choose a property' },
  connected: { variant: 'healthy', label: 'Connected' },
  error: { variant: 'unhealthy', label: 'Needs attention' },
};

const BUTTON =
  'inline-flex items-center justify-center px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const PRIMARY = cn(BUTTON, 'bg-primary text-primary-foreground transition-opacity hover:brightness-110');
const SECONDARY = cn(BUTTON, 'border border-border text-muted-foreground transition-colors hover:text-foreground');

/** What Google sent back in the address, removed from it at once. */
function takeGoogleResult(): URLSearchParams | null {
  if (!window.location.hash.startsWith('#ga4_')) return null;
  const result = new URLSearchParams(window.location.hash.slice(1));
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + window.location.search
  );
  return result;
}

export function GA4Card() {
  const status = useGA4Status();
  const start = useStartGA4();
  const complete = useCompleteGA4();
  const choose = useChooseGA4Property();
  const disconnect = useDisconnectGA4();
  const [notGranted, setNotGranted] = useState(false);
  const [changing, setChanging] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [picked, setPicked] = useState('');

  // The code works once, so read it once, also when effects run twice.
  const handled = useRef(false);
  const finish = complete.mutate;
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const result = takeGoogleResult();
    const code = result?.get('ga4_code');
    const state = result?.get('ga4_state');
    if (code && state) finish({ code, state });
    else if (result) setNotGranted(true);
  }, [finish]);

  const current = status.data;
  const picking = current?.status === 'pending_property' || (changing && !!current?.property_id);
  const properties = useGA4Properties(picking);
  const failure = [start, complete, choose, disconnect, properties].find((call) => call.isError);
  const busy = [start, complete, choose, disconnect].some((call) => call.isPending);
  const pill = current && PILL[current.status];
  const signedIn = !!current && current.status !== 'disconnected';

  const save = () =>
    choose.mutate(picked, {
      onSuccess: () => {
        setChanging(false);
        setPicked('');
      },
    });

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
            <BarChart3 className="w-5 h-5 text-primary" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="font-medium text-foreground flex flex-wrap items-center gap-2">
              <span>Google Analytics 4</span>
              {pill && (
                <StatusPill variant={pill.variant} size="sm">
                  {tx(pill.label)}
                </StatusPill>
              )}
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">
              {tx('Checks the revenue your ad platforms report against your own analytics. Read-only.')}
            </p>
            {current?.property_id && (
              <p className="text-xs text-muted-foreground mt-2">
                <bdi>{current.property_name || current.property_id}</bdi>
                {' · '}
                {current.last_synced_date
                  ? tx('compared up to {{date}}', {
                      date: new Date(`${current.last_synced_date}T00:00:00`).toLocaleDateString(
                        dateLocale()
                      ),
                    })
                  : tx('first comparison within a day')}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {status.isError && (
            <button type="button" onClick={() => status.refetch()} className={SECONDARY}>
              {tx('Retry')}
            </button>
          )}
          {current && !signedIn && (
            <button
              type="button"
              onClick={() => start.mutate()}
              disabled={busy || !current.configured}
              className={PRIMARY}
            >
              {tx('Connect with Google')}
            </button>
          )}
          {signedIn && (
            <>
              {current.status === 'error' && (
                <button
                  type="button"
                  onClick={() => start.mutate()}
                  disabled={busy || !current.configured}
                  className={PRIMARY}
                >
                  {tx('Reconnect')}
                </button>
              )}
              {current.property_id && !picking && (
                <button
                  type="button"
                  onClick={() => setChanging(true)}
                  disabled={busy}
                  className={SECONDARY}
                >
                  {tx('Change property')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setConfirming(true)}
                disabled={busy}
                className={SECONDARY}
              >
                {tx('Disconnect')}
              </button>
            </>
          )}
        </div>
      </div>

      {(status.isLoading || complete.isPending) && (
        <p className="mt-3 text-sm text-muted-foreground" role="status">
          {tx('Loading...')}
        </p>
      )}
      {current && !current.configured && (
        <p className="mt-3 text-sm text-muted-foreground">
          {tx('Google sign-in is not set up on this server yet.')}
        </p>
      )}

      {picking && properties.isLoading && (
        <p className="mt-3 text-sm text-muted-foreground" role="status">
          {tx('Loading your properties...')}
        </p>
      )}
      {picking && properties.data?.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          {tx('This Google account has no Analytics properties. Disconnect and sign in with another account.')}
        </p>
      )}
      {picking && !!properties.data?.length && (
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <label className="flex-1 min-w-[14rem] text-sm text-foreground">
            {tx('Property to compare with')}
            <select
              value={picked}
              onChange={(event) => setPicked(event.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="" disabled>
                {tx('Choose a property')}
              </option>
              {properties.data.map((property) => (
                <option key={property.id} value={property.id}>
                  {`${property.account} / ${property.name} (${property.id})`}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={save} disabled={!picked || busy} className={PRIMARY}>
            {tx('Save')}
          </button>
          {changing && (
            <button type="button" onClick={() => setChanging(false)} className={SECONDARY}>
              {tx('Cancel')}
            </button>
          )}
        </div>
      )}

      {(failure || notGranted || status.isError || current?.status === 'error') && (
        <p className="mt-3 text-sm text-destructive" role="alert">
          {failure
            ? tx(getApiErrorMessage(failure.error))
            : status.isError
              ? tx(getApiErrorMessage(status.error))
              : notGranted
                ? tx('Google sign-in was not completed. Nothing was connected.')
                : tx('Google refuses access to this property. Reconnect, or choose another one.')}
        </p>
      )}

      <ConfirmDrawer
        open={confirming}
        onOpenChange={setConfirming}
        title={tx('Disconnect Google Analytics?')}
        description={tx('Stratum stops comparing platform revenue with your analytics. Past comparisons are kept.')}
        variant="destructive"
        confirmLabel={tx('Disconnect')}
        onConfirm={() => disconnect.mutate(undefined, { onSettled: () => setConfirming(false) })}
        loading={disconnect.isPending}
      />
    </Card>
  );
}
