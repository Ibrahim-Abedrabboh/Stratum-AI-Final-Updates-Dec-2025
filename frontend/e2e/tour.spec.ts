import { test, expect, type Page } from '@playwright/test'
import en from '../src/i18n/locales/en/translation.json' with { type: 'json' }
import ar from '../src/i18n/locales/ar/translation.json' with { type: 'json' }
import { authenticate, DEFAULT_USER } from './utils/session'

const COPY = { en, ar }
const VIEWPORTS = {
  desktop: { width: 1280, height: 800, steps: ['sidebar', 'overview', 'settings'] },
  laptop: { width: 1024, height: 768, steps: ['sidebar', 'overview', 'settings'] },
  // The sidebar is a closed drawer here, so its steps are left out.
  tablet: { width: 768, height: 1024, steps: ['settings'] },
  mobile: { width: 390, height: 844, steps: ['settings'] },
} as const

/** The highlighted area must cover the step's element, on screen. */
async function expectSpotlightOn(page: Page, target: string) {
  await expect
    .poll(async () => {
      const element = await page.locator(`[data-tour="${target}"]`).boundingBox()
      const spotlight = await page.locator('.react-joyride__spotlight').boundingBox()
      const view = page.viewportSize()
      if (!element || !spotlight || !view) return false
      const x = element.x + element.width / 2
      const y = element.y + element.height / 2
      return (
        x > 0 &&
        x < view.width &&
        x > spotlight.x &&
        x < spotlight.x + spotlight.width &&
        y > spotlight.y &&
        y < spotlight.y + spotlight.height
      )
    })
    .toBe(true)
}

for (const lang of ['en', 'ar'] as const) {
  for (const [device, { steps, ...viewport }] of Object.entries(VIEWPORTS)) {
    test(`Learning Hub restarts the general tour (${lang}, ${device})`, async ({ page }) => {
      const { tour } = COPY[lang]
      await page.setViewportSize(viewport)
      // A viewer has the shortest sidebar, without a Settings item.
      await authenticate(page, { ...DEFAULT_USER, role: 'viewer' })
      await page.addInitScript((l) => localStorage.setItem('i18nextLng', l), lang)
      await page.goto('/dashboard/overview')
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr')

      await page.getByRole('button', { name: /^(Learning Hub|مركز التعلّم)$/ }).click()
      await page.getByRole('button', { name: COPY[lang].learningHub.restartTour }).click()

      const tooltip = page.getByRole('alertdialog')
      const primary = tooltip.locator('[data-action="primary"]')
      await expect(tooltip).toContainText(tour.welcome)
      for (const step of steps) {
        await expect(primary).toContainText(tour.next)
        await primary.click()
        await expect(tooltip).toContainText(tour[step])
        await expect(tooltip).toBeInViewport({ ratio: 1 })
        await expectSpotlightOn(page, step)
      }
      await expect(primary).toHaveText(tour.last)
      await primary.click()
      await expect(tooltip).toBeHidden()

      // The last step points at this menu: Settings must be reachable from it.
      await page.locator('[data-tour="settings"]').click()
      const settings = page.locator('a[href="/dashboard/settings"]')
      await expect(settings).toBeInViewport({ ratio: 1 })
    })
  }
}

for (const lang of ['en', 'ar'] as const) {
  test(`Learning Hub starts the tour of the page on screen (${lang})`, async ({ page }) => {
    const { tour, learningHub } = COPY[lang]
    await authenticate(page, DEFAULT_USER)
    await page.addInitScript((l) => localStorage.setItem('i18nextLng', l), lang)
    await page.goto('/dashboard/signal-hub')
    await expect(page.locator('[data-tour="platform-signals"]')).toBeVisible()

    await page.getByRole('button', { name: /^(Learning Hub|مركز التعلّم)$/ }).click()
    await page.getByRole('button', { name: learningHub.restartTour }).click()

    const tooltip = page.getByRole('alertdialog')
    await expect(tooltip).toContainText(tour.dataTeam.welcome)
    await tooltip.locator('[data-action="primary"]').click()
    await expect(tooltip).toContainText(tour.dataTeam.platformSignals)
    await expectSpotlightOn(page, 'platform-signals')
  })
}
