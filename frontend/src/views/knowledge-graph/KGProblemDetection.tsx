/**
 * KG Problem Detection
 *
 * Problems the knowledge graph found in the last week. Some checks cannot run
 * (`unavailable`), so a short list means "checked what we could", not "all clear".
 */

import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useKGProblems, type KGSeverity } from '@/api/knowledgeGraph';
import { StatusPill, type StatusPillVariant } from '@/components/primitives/StatusPill';
import { LoadError } from '@/components/ui/LoadError';
import { cn } from '@/lib/utils';

const SEVERITIES: KGSeverity[] = ['critical', 'high', 'medium', 'low'];

const VARIANT: Record<KGSeverity, StatusPillVariant> = {
  critical: 'unhealthy',
  high: 'unhealthy',
  medium: 'degraded',
  low: 'neutral',
};

export default function KGProblemDetection() {
  const [filter, setFilter] = useState<KGSeverity | 'all'>('all');
  const { data, isLoading, isError } = useKGProblems();

  const problems = (data?.problems ?? []).filter((p) => filter === 'all' || p.severity === filter);
  const unavailable = data?.unavailable ?? [];

  return (
    <>
      <Helmet>
        <title>Problem Detection - Knowledge Graph | Stratum AI</title>
      </Helmet>

      <div className="mx-auto max-w-7xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Problem Detection</h1>
          <p className="text-muted-foreground">Issues found in the last 7 days</p>
        </div>

        {isLoading && (
          <div role="status" aria-label="Loading" className="h-64 animate-pulse rounded-xl bg-muted" />
        )}
        {isError && <LoadError what="Problems" />}

        {data && (
          <>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {SEVERITIES.map((severity) => (
                <div key={severity} className="rounded-xl border bg-card p-4">
                  <p className="text-xs capitalize text-muted-foreground">{severity}</p>
                  <p className="text-xl font-bold tabular-nums">{data.by_severity[severity] ?? 0}</p>
                </div>
              ))}
            </div>

            {unavailable.length > 0 && (
              <div className="rounded-xl border border-warning/40 bg-warning/5 p-4 text-sm">
                <p className="font-medium text-foreground">Not checked</p>
                <p className="mt-1 text-muted-foreground">
                  There is no data for:{' '}
                  {unavailable.map((u) => u.key.replace(/_/g, ' ')).join(', ')}.
                </p>
              </div>
            )}

            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by severity">
              {(['all', ...SEVERITIES] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-sm capitalize transition-colors',
                    filter === value
                      ? 'bg-primary/10 font-medium text-primary'
                      : 'text-muted-foreground hover:bg-muted'
                  )}
                >
                  {value}
                </button>
              ))}
            </div>

            {problems.length === 0 ? (
              <p className="py-12 text-center text-muted-foreground">
                No problems found in what was checked.
              </p>
            ) : (
              <ul className="space-y-4">
                {problems.map((problem) => (
                  <li key={problem.id} className="rounded-xl border bg-card p-5">
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="font-semibold">{problem.title}</h2>
                      <StatusPill variant={VARIANT[problem.severity] ?? 'neutral'} size="sm">
                        {problem.severity}
                      </StatusPill>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{problem.description}</p>
                    {problem.solutions.length > 0 && (
                      <ul className="mt-3 list-disc space-y-1 ps-5 text-sm">
                        {problem.solutions.map((solution) => (
                          <li key={solution.title}>
                            <span className="font-medium">{solution.title}:</span>{' '}
                            {solution.description}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </>
  );
}
