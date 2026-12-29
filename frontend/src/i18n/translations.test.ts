/** Every literal key these pages use exists in English and Arabic. */
import { describe, expect, it } from 'vitest'
import en from './locales/en/translation.json'
import ar from './locales/ar/translation.json'

const SOURCES = import.meta.glob<string>(
  [
    '../views/Benchmarks.tsx',
    '../views/Rules.tsx',
    '../views/Predictions.tsx',
    '../views/tenant/Console.tsx',
    '../views/tenant/SignalHub.tsx',
    '../components/guide/JoyrideWrapper.tsx',
    '../components/guide/LearningHub.tsx',
    '../components/widgets/WidgetState.tsx',
    '../components/widgets/SimulateSlider.tsx',
    '../components/notifications/NotificationCenter.tsx',
    '../components/ui/TrustGateIndicator.tsx',
    '../views/tenant/Overview.tsx',
    '../components/shared/TrustStatusHeader.tsx',
    '../views/dashboard/Overview.tsx',
    '../views/dashboard/overview/FocusPane.tsx',
    '../views/dashboard/overview/KpiStrip.tsx',
    '../views/dashboard/overview/SignalStrip.tsx',
  ],
  { query: '?raw', import: 'default', eager: true }
)

const lookup = (tree: unknown, key: string) =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], tree)

describe('translation keys', () => {
  it.each(Object.entries(SOURCES))('%s has English and Arabic copy', (_file, source) => {
    const keys = [...source.matchAll(/\bt\(\s*'([\w.]+)'/g)].map((m) => m[1])
    expect(keys.length).toBeGreaterThan(0)
    const missing = keys.filter(
      (k) => typeof lookup(en, k) !== 'string' || typeof lookup(ar, k) !== 'string'
    )
    expect(missing).toEqual([])
  })
})
