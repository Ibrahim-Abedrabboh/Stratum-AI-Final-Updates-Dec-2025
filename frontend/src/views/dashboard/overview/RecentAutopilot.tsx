/**
 * RecentAutopilot — last 24h of autopilot decisions, always present.
 *
 * Anchors the bottom of the Overview. Even when alerts = 0 it gives the
 * user proof the system is doing something. Click a row to drill into
 * the autopilot detail (handler provided by parent).
 */

import { useMemo } from 'react';
import { Card } from '@/components/primitives/Card';
import { DataTable, type DataTableColumn } from '@/components/primitives/DataTable';
import { StatusPill } from '@/components/primitives/StatusPill';
import { ACTION_LABEL } from './actionLabels';
import { TrustScore } from './TrustScore';
import type { AutopilotDecisionRow } from './types';
import { tx } from '@/i18n/tx';

interface RecentAutopilotProps {
  rows: AutopilotDecisionRow[];
  loading?: boolean;
  error?: string;
  onRowClick?: (row: AutopilotDecisionRow) => void;
}

const RESULT_VARIANT: Record<
  AutopilotDecisionRow['result'],
  'healthy' | 'degraded' | 'unhealthy' | 'neutral'
> = {
  executed: 'healthy',
  pending: 'neutral',
  held: 'degraded',
  blocked: 'unhealthy',
};

export function RecentAutopilot({ rows, loading, error, onRowClick }: RecentAutopilotProps) {
  const columns: DataTableColumn<AutopilotDecisionRow>[] = useMemo(
    () => [
      {
        id: 'time',
        header: 'Time',
        cell: (r) => (
          <span className="text-meta text-muted-foreground font-mono tabular-nums">{r.time}</span>
        ),
        className: 'w-20',
      },
      {
        id: 'campaign',
        header: 'Campaign',
        cell: (r) => <span className="text-foreground">{r.campaign}</span>,
      },
      {
        id: 'action',
        header: 'Action',
        cell: (r) => (
          <span className="text-meta text-muted-foreground font-mono uppercase tracking-[0.06em]">
            {tx(ACTION_LABEL[r.action])}
          </span>
        ),
        hideOnMobile: true,
      },
      {
        id: 'result',
        header: 'Result',
        cell: (r) => (
          <StatusPill variant={RESULT_VARIANT[r.result]} size="sm">
            {tx(r.result)}
          </StatusPill>
        ),
        className: 'w-32',
      },
      {
        id: 'acceptedBy',
        header: 'Accepted by',
        cell: (r) =>
          r.acceptedBy ? (
            <span className="flex flex-col leading-tight">
              <span className="text-foreground">{r.acceptedBy.name ?? tx('Unknown user')}</span>
              {r.acceptedBy.department && (
                <span className="text-meta text-muted-foreground font-mono uppercase tracking-[0.06em]">
                  {r.acceptedBy.department}
                </span>
              )}
            </span>
          ) : (
            <span className="text-meta text-muted-foreground font-mono">—</span>
          ),
        hideOnMobile: true,
      },
      {
        id: 'trust',
        header: 'Trust',
        cell: (r) => <TrustScore value={r.trust} />,
        sortable: true,
        sortAccessor: (r) => r.trust ?? -1,
        className: 'w-20',
      },
    ],
    []
  );

  return (
    <Card className="p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-h3 font-medium tracking-tight text-foreground">
          {tx('Recent autopilot decisions')}
        </h3>
        <span className="text-meta uppercase tracking-[0.06em] font-mono text-muted-foreground">
          {tx('Last 24h')}
        </span>
      </div>
      <DataTable
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        loading={loading}
        loadingRows={5}
        emptyMessage={tx('No autopilot decisions in the last 24 hours.')}
        error={tx(error)}
        ariaLabel={tx('Recent autopilot decisions')}
        onRowClick={onRowClick}
      />
    </Card>
  );
}

export default RecentAutopilot;
