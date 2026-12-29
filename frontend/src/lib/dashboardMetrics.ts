import type { MetricValue } from '@/api/dashboard'

/**
 * The previous period's value, or undefined when there was none. With no
 * history the API sends 0 or repeats the current value.
 */
export function previousValue(metric: MetricValue | undefined): number | undefined {
  const previous = metric?.previous_value
  return previous && previous !== metric?.value ? previous : undefined
}

/** Percent change from a real previous period, or null when there was none. */
export function changePercent(metric: MetricValue | undefined): number | null {
  const previous = previousValue(metric)
  if (metric === undefined || previous === undefined) return null
  return ((metric.value - previous) / previous) * 100
}
