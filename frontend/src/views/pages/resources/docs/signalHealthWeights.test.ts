/**
 * The docs, the public pages and the simulated score all describe the signal
 * health score the backend really calculates.
 *
 * They used to list five components, with weights, that no code computes.
 */

import { describe, expect, it } from 'vitest'
import calculator from '../../../../../../backend/app/stratum/core/signal_health.py?raw'
import landingPage from '../../../../../public/landing-bombon.html?raw'
import publicDocs from '../../../../../public/stratum-ai-documentation-v2.html?raw'
import { getSignalHealth } from '@/lib/liveSimulation'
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

const OLD_COMPONENTS = /platform stability|event loss|API health|EMQ 35%|at 35% weight/i
/** Visible text of a static page, without tags, styles or repeated spaces. */
const visible = (html: string) =>
  (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').replace(/\s+/g, ' ')

describe('signal health weights outside the docs articles', () => {
  it('match the calculator on the landing page', () => {
    const page = visible(landingPage)
    expect(page).toContain(
      `EMQ ${weight('emq')} Freshness ${weight('freshness')} ` +
        `Variance ${weight('variance')} Anomalies ${weight('anomaly')}`
    )
    const cards = [...page.matchAll(/(Event Match Quality|Freshness|Variance|Anomalies) \D+? (\d+%)/g)]
    expect(Object.fromEntries(cards.map(([, name, value]) => [name, value]))).toEqual({
      'Event Match Quality': weight('emq'),
      Freshness: weight('freshness'),
      Variance: weight('variance'),
      Anomalies: weight('anomaly'),
    })
    expect(page).not.toMatch(OLD_COMPONENTS)
  })

  it('match the calculator on the public documentation page', () => {
    const page = visible(publicDocs)
    expect(page).toContain(`EMQ (Event Match Quality)${weight('emq')}`)
    expect(page).toContain(`Freshness${weight('freshness')}`)
    expect(page).toContain(`Variance${weight('variance')}`)
    expect(page).toContain(`Anomalies${weight('anomaly')}`)
    expect(page).toContain(`Feeds into Signal Health at ${weight('emq')} weight`)
  })

  it('match the calculator in the simulated score', () => {
    const health = getSignalHealth()
    const share = (component: string) => parseInt(weight(component), 10) / 100
    expect(health.overall).toBe(
      Math.round(
        health.emq * share('emq') +
          health.freshness * share('freshness') +
          health.variance * share('variance') +
          health.anomaly * share('anomaly')
      )
    )
  })
})
