/** Revenue and transactions per channel, as recorded in the knowledge graph. */

import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useKGRevenueByChannel } from '@/api/knowledgeGraph';
import { LoadError } from '@/components/ui/LoadError';
import { usePriceMetrics } from '@/hooks/usePriceMetrics';
import { cn, formatCurrency } from '@/lib/utils';
import { tx } from '@/i18n/tx';

const PERIODS = [7, 30, 90];

export default function KGRevenueAttribution() {
  const { showPriceMetrics } = usePriceMetrics();
  const [days, setDays] = useState(30);
  const { data, isLoading, isError } = useKGRevenueByChannel(days);

  const rows = [...(data ?? [])].sort((a, b) => b.revenue - a.revenue);
  const total = rows.reduce((sum, row) => sum + row.revenue, 0);
  const share = (revenue: number) => (total > 0 ? Math.round((revenue / total) * 100) : 0);

  return (
    <>
      <Helmet>
        <title>{tx('Revenue Attribution - Knowledge Graph | Stratum AI')}</title>
      </Helmet>

      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">{tx('Revenue Attribution')}</h1>
            <p className="text-muted-foreground">{tx('Revenue by acquisition channel')}</p>
          </div>
          <div className="flex gap-1 rounded-lg border bg-card p-1" role="group" aria-label={tx('Period')}>
            {PERIODS.map((period) => (
              <button
                key={period}
                type="button"
                aria-pressed={days === period}
                onClick={() => setDays(period)}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm transition-colors',
                  days === period
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {tx('{{period}} Days', { period })}
              </button>
            ))}
          </div>
        </div>

        {isLoading && (
          <div role="status" aria-label={tx('Loading')} className="h-64 animate-pulse rounded-xl bg-muted" />
        )}
        {isError && <LoadError what={tx('Revenue by channel')} />}

        {data && rows.length === 0 && (
          <p className="py-12 text-center text-muted-foreground">
            {tx('No revenue recorded in the last {{days}} days.', { days })}
          </p>
        )}

        {rows.length > 0 && (
          <>
            {showPriceMetrics && (
              <div className="rounded-xl border bg-card p-5">
                <p className="text-xs text-muted-foreground">{tx('Total revenue')}</p>
                <p className="text-2xl font-bold tabular-nums">{formatCurrency(total)}</p>
              </div>
            )}
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full text-sm">
                <thead className="border-b text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start font-medium">{tx('Channel')}</th>
                    <th scope="col" className="px-4 py-3 text-end font-medium">{tx('Transactions')}</th>
                    {showPriceMetrics && (
                      <>
                        <th scope="col" className="px-4 py-3 text-end font-medium">{tx('Revenue')}</th>
                        <th scope="col" className="px-4 py-3 text-end font-medium">{tx('Avg order')}</th>
                      </>
                    )}
                    <th scope="col" className="px-4 py-3 text-end font-medium">{tx('Share')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y tabular-nums">
                  {rows.map((row) => (
                    <tr key={row.channel}>
                      <td className="px-4 py-3 font-medium capitalize">{row.channel}</td>
                      <td className="px-4 py-3 text-end">{row.transaction_count}</td>
                      {showPriceMetrics && (
                        <>
                          <td className="px-4 py-3 text-end">{formatCurrency(row.revenue)}</td>
                          <td className="px-4 py-3 text-end">{formatCurrency(row.avg_order_value)}</td>
                        </>
                      )}
                      <td className="px-4 py-3 text-end">{share(row.revenue)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </>
  );
}
