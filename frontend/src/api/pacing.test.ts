/**
 * pacingApi against the payloads the backend pacing routes actually return
 * (backend/app/api/v1/endpoints/pacing.py). Most routes answer with
 * {status, ...} in snake_case, not the ApiResponse envelope, so reading
 * response.data.data left every pacing hook undefined.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();
const del = vi.fn();

vi.mock('./client', () => ({
  apiClient: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
    patch: (...a: unknown[]) => patch(...a),
    delete: (...a: unknown[]) => del(...a),
  },
}));

import { pacingApi } from './pacing';

const reply = (data: unknown) => Promise.resolve({ data });

const pacingSuccess = (overrides: Record<string, unknown> = {}) => ({
  status: 'success',
  target_id: 't-1',
  target_name: 'Q4 spend',
  metric_type: 'spend',
  as_of_date: '2026-12-20',
  period: {
    type: 'monthly',
    start: '2026-12-01',
    end: '2026-12-31',
    days_elapsed: 20,
    days_remaining: 11,
    days_total: 31,
    progress_pct: 64.5,
  },
  scope: { platform: 'meta', account_id: null, campaign_id: null },
  target_value: 10000,
  mtd: { actual: 6000, expected: 6451.61, gap: -451.61 },
  pacing: { pct: 93, completion_pct: 60 },
  projection: { eom: 9500, lower: 9000, upper: 10100 },
  gap_analysis: { gap_to_target: 500, gap_pct: 5 },
  daily: { average: 300, needed: 363.64 },
  status_flags: { on_track: true, at_risk: false, will_miss: false },
  thresholds: { warning_pct: 10, critical_pct: 20 },
  ...overrides,
});

beforeEach(() => {
  get.mockReset();
  post.mockReset();
  patch.mockReset();
  del.mockReset();
});

describe('targets', () => {
  it('maps the target list and sends backend query names', async () => {
    get.mockReturnValue(
      reply({
        status: 'success',
        count: 1,
        targets: [
          {
            id: 't-1',
            name: 'Q4 spend',
            metric_type: 'spend',
            target_value: 10000,
            period_type: 'monthly',
            period_start: '2026-12-01',
            period_end: '2026-12-31',
            platform: 'meta',
            account_id: null,
            campaign_id: null,
            is_active: true,
          },
        ],
      })
    );

    const targets = await pacingApi.getTargets({ includeInactive: true, metricType: 'spend' });

    expect(get).toHaveBeenCalledWith('/pacing/targets', {
      params: { active_only: false, metric_type: 'spend' },
    });
    expect(targets).toEqual([
      {
        id: 't-1',
        name: 'Q4 spend',
        metricType: 'spend',
        targetValue: 10000,
        periodType: 'monthly',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        platform: 'meta',
        accountId: null,
        campaignId: null,
        isActive: true,
      },
    ]);
  });

  it('sends a snake_case body when creating a target', async () => {
    post.mockReturnValue(
      reply({
        status: 'success',
        target: {
          id: 't-2',
          name: 'Revenue',
          metric_type: 'revenue',
          target_value: 5000,
          period_start: '2027-01-01',
          period_end: '2027-01-31',
        },
      })
    );

    const created = await pacingApi.createTarget({
      name: 'Revenue',
      metricType: 'revenue',
      targetValue: 5000,
      periodType: 'monthly',
      periodStart: '2027-01-01',
      periodEnd: '2027-01-31',
      warningThresholdPct: 15,
    });

    expect(post).toHaveBeenCalledWith('/pacing/targets', {
      name: 'Revenue',
      metric_type: 'revenue',
      target_value: 5000,
      period_type: 'monthly',
      period_start: '2027-01-01',
      period_end: '2027-01-31',
      warning_threshold_pct: 15,
    });
    expect(created).toEqual({ id: 't-2' });
  });

  it('sends only updatable fields in snake_case when updating', async () => {
    patch.mockReturnValue(reply({ status: 'success', target: { id: 't-1' } }));

    await pacingApi.updateTarget('t-1', { targetValue: 12000, isActive: false });

    expect(patch).toHaveBeenCalledWith('/pacing/targets/t-1', {
      target_value: 12000,
      is_active: false,
    });
  });
});

describe('pacing', () => {
  it('maps every target in /pacing/status and skips ones without pacing', async () => {
    get.mockReturnValue(
      reply({
        status: 'success',
        as_of_date: '2026-12-20',
        summary: { on_track: 1, at_risk: 0, will_miss: 1, total: 3 },
        targets: [
          pacingSuccess(),
          pacingSuccess({
            target_id: 't-3',
            status_flags: { on_track: false, at_risk: true, will_miss: true },
          }),
          { status: 'error', message: 'Target is inactive' },
        ],
      })
    );

    const statuses = await pacingApi.getAllPacingStatus();

    expect(get).toHaveBeenCalledWith('/pacing/status');
    expect(statuses).toHaveLength(2);
    expect(statuses[0]).toEqual({
      targetId: 't-1',
      targetName: 'Q4 spend',
      metricType: 'spend',
      targetValue: 10000,
      status: 'on_track',
      currentValue: 6000,
      expectedValue: 6451.61,
      pacingPct: 93,
      completionPct: 60,
      projectedValue: 9500,
      projectedLower: 9000,
      projectedUpper: 10100,
      daysElapsed: 20,
      daysRemaining: 11,
      dailyAverage: 300,
      dailyNeeded: 363.64,
    });
    // Will-miss wins over at-risk, the same order the backend summary counts.
    expect(statuses[1].status).toBe('will_miss');
  });

  it('maps the /pacing/summary counts', async () => {
    get.mockReturnValue(
      reply({
        status: 'success',
        as_of_date: '2026-12-20',
        summary: { on_track: 4, at_risk: 2, will_miss: 1, total: 8 },
        targets: [],
      })
    );

    expect(await pacingApi.getPacingSummary()).toEqual({
      asOfDate: '2026-12-20',
      total: 8,
      onTrack: 4,
      atRisk: 2,
      willMiss: 1,
    });
  });

  it('returns null when a single target has no pacing for today', async () => {
    get.mockReturnValue(
      reply({ status: 'not_started', target_id: 't-1', period_start: '2027-01-01' })
    );
    expect(await pacingApi.getPacingStatus('t-1')).toBeNull();
  });
});

describe('daily KPIs', () => {
  it('reads the ApiResponse envelope', async () => {
    const row = { id: 'k', date: '2026-12-19', spend: 100 };
    get.mockReturnValue(reply({ success: true, data: [row] }));

    const rows = await pacingApi.getDailyKPIs({
      startDate: '2026-12-01',
      endDate: '2026-12-19',
      platform: 'meta',
    });

    expect(get).toHaveBeenCalledWith('/pacing/kpis/daily', {
      params: { startDate: '2026-12-01', endDate: '2026-12-19', platform: 'meta' },
    });
    expect(rows).toEqual([row]);
  });
});

describe('alerts', () => {
  it('maps alerts and sends backend filter names', async () => {
    get.mockReturnValue(
      reply({
        status: 'success',
        count: 1,
        alerts: [
          {
            id: 'a-1',
            target_id: 't-1',
            alert_type: 'underpacing_spend',
            severity: 'warning',
            status: 'active',
            title: 'Spend underpacing',
            message: 'Spend is 20% behind',
            pacing_date: '2026-12-20',
            current_value: 4000,
            target_value: 5000,
            projected_value: 8000,
            deviation_pct: -20,
            days_remaining: 11,
            platform: 'meta',
            account_id: null,
            campaign_id: null,
            created_at: '2026-12-20T08:00:00+00:00',
          },
        ],
      })
    );

    const alerts = await pacingApi.getAlerts({ status: 'active', targetId: 't-1' });

    expect(get).toHaveBeenCalledWith('/pacing/alerts', {
      params: { status: 'active', target_id: 't-1' },
    });
    expect(alerts).toEqual([
      {
        id: 'a-1',
        targetId: 't-1',
        alertType: 'underpacing_spend',
        severity: 'warning',
        status: 'active',
        title: 'Spend underpacing',
        message: 'Spend is 20% behind',
        pacingDate: '2026-12-20',
        currentValue: 4000,
        targetValue: 5000,
        projectedValue: 8000,
        deviationPct: -20,
        daysRemaining: 11,
        platform: 'meta',
        campaignId: null,
        createdAt: '2026-12-20T08:00:00+00:00',
      },
    ]);
  });

  it('maps alert stats from the summary route', async () => {
    get.mockReturnValue(
      reply({
        period: { start: '2026-11-20', end: '2026-12-20' },
        total_alerts: 5,
        by_status: { active: 2, acknowledged: 1, resolved: 1, dismissed: 1 },
        by_severity: { info: 1, warning: 3, critical: 1 },
        by_type: { underpacing_spend: 5 },
        resolution: { avg_hours: 4.5, total_resolved: 1 },
      })
    );

    expect(await pacingApi.getAlertStats()).toEqual({
      total: 5,
      active: 2,
      acknowledged: 1,
      resolved: 1,
      dismissed: 1,
      bySeverity: { info: 1, warning: 3, critical: 1 },
      byType: { underpacing_spend: 5 },
    });
  });

  it('sends the field names the alert actions expect', async () => {
    post.mockReturnValue(reply({ status: 'success', alert_id: 'a-1' }));

    await pacingApi.acknowledgeAlert('a-1');
    await pacingApi.resolveAlert('a-1', 'fixed budget');
    await pacingApi.dismissAlert('a-1', 'false positive');

    expect(post).toHaveBeenNthCalledWith(1, '/pacing/alerts/a-1/acknowledge');
    expect(post).toHaveBeenNthCalledWith(2, '/pacing/alerts/a-1/resolve', {
      resolution_notes: 'fixed budget',
    });
    expect(post).toHaveBeenNthCalledWith(3, '/pacing/alerts/a-1/dismiss', {
      reason: 'false positive',
    });
  });
});

describe('shared pacing query', () => {
  it('fetches /pacing/status once for both the summary and the status list', async () => {
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
    const { renderHook, waitFor } = await import('@testing-library/react')
    const { createElement } = await import('react')
    const { useAllPacingStatus, usePacingSummary } = await import('./pacing')

    get.mockReturnValue(
      reply({
        status: 'success',
        as_of_date: '2026-12-20',
        summary: { on_track: 1, at_risk: 0, will_miss: 0, total: 1 },
        targets: [pacingSuccess()],
      })
    )
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      createElement(QueryClientProvider, { client }, children)

    const { result } = renderHook(() => ({ s: usePacingSummary(), l: useAllPacingStatus() }), {
      wrapper,
    })

    await waitFor(() => expect(result.current.l.data).toHaveLength(1))
    expect(result.current.s.data?.onTrack).toBe(1)
    expect(get).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledWith('/pacing/status')
    client.clear()
  })
})
