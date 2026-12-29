/**
 * System Health (Super Admin View)
 *
 * Shows what the backend measures: database and Redis health and the job
 * queue depth. Everything else it reports as null, and this page says "Not
 * measured" rather than showing a healthy-looking number.
 */

import { ArrowPathIcon } from '@heroicons/react/24/outline'
import { Card } from '@/components/primitives/Card'
import { PageHeader } from '@/components/primitives/PageHeader'
import { StatusPill } from '@/components/primitives/StatusPill'
import { useSystemHealth } from '@/api/hooks'
import { cn } from '@/lib/utils'

const NOT_MEASURED = 'Not measured'
const show = (value: number | null | undefined, unit = '') =>
  typeof value === 'number' ? `${value.toLocaleString()}${unit}` : NOT_MEASURED

function Figures({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <Card className="p-6">
      <h2 className="mb-4 font-semibold text-foreground">{title}</h2>
      <dl className="space-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="capitalize text-muted-foreground">{label}</dt>
            <dd className={value === NOT_MEASURED ? 'text-muted-foreground' : 'text-foreground'}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

export default function System() {
  const { data, isLoading, isError, isFetching, refetch, dataUpdatedAt } = useSystemHealth()

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Health"
        context={
          dataUpdatedAt ? `Last updated ${new Date(dataUpdatedAt).toLocaleTimeString()}` : undefined
        }
        actions={
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            <ArrowPathIcon className={cn('h-4 w-4', isFetching && 'animate-spin')} />
            Refresh
          </button>
        }
      />

      {!data ? (
        <Card className="p-8 text-center text-muted-foreground" role={isError ? 'alert' : 'status'}>
          {isLoading ? 'Loading system health…' : 'System health could not be loaded.'}
        </Card>
      ) : (
        <>
          <Card className="p-6">
            <h2 className="mb-4 font-semibold text-foreground">Core services</h2>
            <ul className="space-y-3">
              {Object.entries(data.services).map(([name, status]) => (
                <li key={name} className="flex items-center justify-between">
                  <span className="capitalize text-foreground">{name}</span>
                  <StatusPill variant={status === 'healthy' ? 'healthy' : 'unhealthy'} size="sm">
                    {status}
                  </StatusPill>
                </li>
              ))}
              <li className="flex items-center justify-between">
                <span className="text-foreground">Jobs waiting in the queue</span>
                <span className="font-mono tabular-nums text-foreground">
                  {/* The depth comes from Redis, and reads 0 when Redis is down. */}
                  {data.services.redis === 'healthy' ? show(data.queue.depth) : 'Unknown'}
                </span>
              </li>
            </ul>
          </Card>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Figures
              title="API (24h)"
              rows={[
                ['Requests', show(data.api.requests_24h)],
                ['Error rate', show(data.api.error_rate, '%')],
                ['Latency (p50)', show(data.api.latency_p50_ms, ' ms')],
              ]}
            />
            <Figures
              title="Data pipeline (24h)"
              rows={[
                ['Success rate', show(data.pipeline.success_rate_24h, '%')],
                ['Failed jobs', show(data.pipeline.jobs_failed_24h)],
              ]}
            />
            <Figures
              title="Server resources"
              rows={[
                ['CPU', show(data.resources.cpu_percent, '%')],
                ['Memory', show(data.resources.memory_percent, '%')],
                ['Disk', show(data.resources.disk_percent, '%')],
              ]}
            />
            <Figures
              title="Platform sync success"
              rows={Object.entries(data.platforms).map(([platform, p]): [string, string] => [
                platform,
                show(p.success_rate, '%'),
              ])}
            />
          </div>
        </>
      )}
    </div>
  )
}
