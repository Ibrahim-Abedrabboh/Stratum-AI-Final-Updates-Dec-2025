/**
 * EMQ Benchmarks (Super Admin View)
 *
 * Quartiles of today's measured EMQ scores across tenants, per platform. The
 * backend has no driver, industry or trend benchmarks, so none is shown.
 */

import { Card } from '@/components/primitives/Card'
import { DataTable, type DataTableColumn } from '@/components/primitives/DataTable'
import { PageHeader } from '@/components/primitives/PageHeader'
import { useEmqBenchmarks } from '@/api/hooks'
import type { EmqBenchmark } from '@/api/emqV2'
import { tx } from '@/i18n/tx'

/** The middle half of tenants, with the median marked. */
export function QuartileBar({ p25, p50, p75 }: Pick<EmqBenchmark, 'p25' | 'p50' | 'p75'>) {
  return (
    <div
      role="img"
      aria-label={tx('Middle half {{p25}} to {{p75}}, median {{p50}}, out of 100', { p25, p75, p50 })}
      dir="ltr"
      className="relative h-3 w-full min-w-32 overflow-hidden rounded-full bg-muted"
    >
      <div
        className="absolute h-full bg-primary/30"
        style={{ left: `${p25}%`, width: `${p75 - p25}%` }}
      />
      <div className="absolute h-full w-1 bg-primary" style={{ left: `${p50}%` }} />
    </div>
  )
}

const quartile = (id: 'p25' | 'p50' | 'p75', header: string): DataTableColumn<EmqBenchmark> => ({
  id,
  header,
  cell: (b) => <span className="font-mono tabular-nums">{b[id]}</span>,
  sortable: true,
  sortAccessor: (b) => b[id],
})

const columns: DataTableColumn<EmqBenchmark>[] = [
  {
    id: 'platform',
    header: 'Platform',
    cell: (b) => <span className="font-medium text-foreground">{b.platform}</span>,
  },
  quartile('p25', 'P25'),
  quartile('p50', 'Median'),
  quartile('p75', 'P75'),
  { id: 'range', header: 'Range', cell: (b) => <QuartileBar {...b} />, hideOnMobile: true },
]

export default function Benchmarks() {
  const { data, isLoading, isError } = useEmqBenchmarks()

  return (
    <div className="space-y-6">
      <PageHeader title={tx('EMQ Benchmarks')} context="Today's measured EMQ across all tenants" />
      <Card className="p-6">
        <DataTable
          data={data ?? []}
          columns={columns}
          rowKey={(b) => b.platform}
          loading={isLoading}
          error={isError ? tx('Benchmarks could not be loaded.') : undefined}
          emptyMessage={tx('No EMQ scores measured today.')}
          ariaLabel={tx('EMQ benchmarks by platform')}
        />
      </Card>
    </div>
  )
}
