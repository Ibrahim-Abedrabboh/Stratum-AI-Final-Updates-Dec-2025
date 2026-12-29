import { describe, expect, it } from 'vitest'
import type { EmqScore } from '@/api/emqV2'
import { measuredEmq, toActions, toPlaybookItems, toTimelineEvents } from './trustData'

const score = (over: Partial<EmqScore>) =>
  ({ score: 75, previousScore: 73, drivers: [], ...over }) as EmqScore

describe('trust data mappers', () => {
  it('treats the placeholder score as no measurement', () => {
    expect(measuredEmq(score({ noData: true }))).toBeNull()
    expect(measuredEmq(undefined)).toBeNull()
    expect(measuredEmq(score({ score: 0 }))).toBe(0)
  })

  it('shows no fixes without a measured score', () => {
    const items = [{ id: 'a', title: 'Fix' }] as Parameters<typeof toPlaybookItems>[0]
    expect(toPlaybookItems(items, null)).toEqual([])
    expect(toPlaybookItems(items, 60)).toHaveLength(1)
    expect(toPlaybookItems(undefined, 60)).toEqual([])
  })

  it('returns nothing, not samples, for missing lists', () => {
    expect(toTimelineEvents(undefined)).toEqual([])
    expect(toActions(undefined)).toEqual([])
  })

  it('adds no confidence or impact to a recommendation', () => {
    const [action] = toActions([
      { type: 'fix_campaign', priority: 'high', title: 'T', description: 'D' },
    ])
    expect(action.type).toBe('fix')
    expect(action.confidence).toBeUndefined()
    expect(action.estimatedImpact).toBeUndefined()
  })

  it('leaves out the EMQ impact the API estimates', () => {
    const [event] = toTimelineEvents([
      {
        id: '1',
        type: 'degradation',
        title: 'T',
        description: null,
        timestamp: '2026-12-20T10:00:00Z',
        platform: null,
        severity: 'high',
        recoveryHours: null,
        emqImpact: -10,
      },
    ])
    expect(event.emqImpact).toBeUndefined()
  })
})
