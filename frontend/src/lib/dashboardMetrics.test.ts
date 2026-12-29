import { describe, expect, it } from 'vitest'
import { changePercent, previousValue } from './dashboardMetrics'

const metric = (value: number, previous: number | null) =>
  ({ value, previous_value: previous }) as Parameters<typeof previousValue>[0]

describe('dashboard metric comparisons', () => {
  it('compares with a real previous value', () => {
    expect(changePercent(metric(120, 100))).toBeCloseTo(20)
    expect(changePercent(metric(0, 100))).toBe(-100)
  })
  // The API sends 0, null or the current value when there is no history.
  it.each([
    [100, 0],
    [100, null],
    [100, 100],
  ])('has no comparison for %s after %s', (value, previous) => {
    expect(previousValue(metric(value, previous))).toBeUndefined()
    expect(changePercent(metric(value, previous))).toBeNull()
  })
  it('has no comparison without a metric', () => {
    expect(changePercent(undefined)).toBeNull()
  })
})
