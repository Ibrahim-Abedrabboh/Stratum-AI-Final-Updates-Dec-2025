import { test, expect } from '@playwright/test'
import { authenticate } from './utils/session'

// Use explicit viewports (not full device descriptors) so we stay on the
// --project browser instead of forcing webkit via defaultBrowserType.
test.describe('Mobile Responsiveness', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('should show mobile menu toggle', async ({ page }) => {
    await authenticate(page)
    await page.goto('/dashboard/overview')
    // The sidebar is collapsed on mobile; an "Open navigation" toggle appears.
    await expect(page.locator('button[aria-label="Open navigation"]')).toBeVisible({
      timeout: 15000,
    })
  })

  test('should open mobile sidebar on toggle', async ({ page }) => {
    await authenticate(page)
    await page.goto('/dashboard/overview')
    const toggle = page.locator('button[aria-label="Open navigation"]')
    await toggle.click()
    await expect(page.locator('aside[aria-label="Primary navigation"]')).toBeVisible()
  })

  test('settings content fits the screen without sideways scrolling', async ({ page }) => {
    await page.route('**/api/v1/**', (route) => route.fulfill({ status: 404, json: { detail: '' } }))
    await authenticate(page)
    await page.goto('/dashboard/settings/integrations')
    await expect(page.getByRole('heading', { name: 'Integrations', level: 1 }).last()).toBeInViewport({
      ratio: 1,
      timeout: 15000,
    })
    const overflow = await page
      .locator('main')
      .last()
      .evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(overflow).toBe(0)
  })

  test('landing page should be responsive', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('text=Stratum AI').first()).toBeVisible()
    await expect(page.getByRole('button', { name: /Start Free/i }).first()).toBeVisible()
  })
})

test.describe('Tablet Responsiveness', () => {
  test.use({ viewport: { width: 768, height: 1024 } })

  test('should display dashboard on tablet', async ({ page }) => {
    await authenticate(page)
    await page.goto('/dashboard/overview')
    // The sidebar, with its own Overview link, is a closed drawer at this width.
    await expect(page.locator('header h1')).toContainText('overview', { timeout: 15000 })
  })
})
