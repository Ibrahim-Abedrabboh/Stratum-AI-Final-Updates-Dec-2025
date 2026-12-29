/**
 * The docs describe the signal health score the backend really calculates.
 *
 * They used to list five components, with weights, that no code computes.
 */

import { describe, expect, it } from 'vitest'
import calculator from '../../../../../../backend/app/stratum/core/signal_health.py?raw'
import { docArticles } from './registry'

/** A component's weight in the calculator, as the docs write it, e.g. "40%". */
const weight = (component: string) => {
  const match = calculator.match(new RegExp(`${component}_weight: float = ([\\d.]+)`))
  if (!match) throw new Error(`No ${component} weight in the calculator`)
  return `${Math.round(Number(match[1]) * 100)}%`
}

const text = (slug: string) => JSON.stringify(docArticles[slug].blocks)

describe('signal health weights in the docs', () => {
  it('match the calculator in the Signal Health article', () => {
    const article = text('signal-health')
    expect(article).toContain(`Event Match Quality (EMQ) — ${weight('emq')}`)
    expect(article).toContain(`Freshness — ${weight('freshness')}`)
    expect(article).toContain(`Variance — ${weight('variance')}`)
    expect(article).toContain(`Anomalies — ${weight('anomaly')}`)
  })

  it('match the calculator wherever another article repeats them', () => {
    expect(text('trust-gates')).toContain(`EMQ carries ${weight('emq')} of the weight`)
    const practices = text('tutorials/best-practices')
    expect(practices).toContain(`Event Match Quality is ${weight('emq')} of signal health`)
    expect(practices).toContain(
      `EMQ ${weight('emq')}, Freshness ${weight('freshness')}, ` +
        `Variance ${weight('variance')}, Anomalies ${weight('anomaly')}`
    )
  })

  it('name no component the calculator does not have', () => {
    // The Meta article means the health of the API connection, not the score.
    const wrong = Object.keys(docArticles).filter(
      (slug) =>
        slug !== 'integrations/meta' &&
        /platform stability|event loss|API health/i.test(text(slug))
    )
    expect(wrong).toEqual([])
  })
})
