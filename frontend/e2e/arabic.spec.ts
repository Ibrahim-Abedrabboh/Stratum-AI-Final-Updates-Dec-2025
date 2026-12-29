import { expect, test, type Page } from '@playwright/test'
import { authenticate } from './utils/session'

const startIn = (page: Page, language: string) =>
  page.addInitScript((lng) => {
    if (!localStorage.getItem('i18nextLng')) localStorage.setItem('i18nextLng', lng)
  }, language)

test.describe('Arabic interface', () => {
  test('opens in Arabic, right to left, for a regional browser language', async ({ page }) => {
    await startIn(page, 'ar-SA')
    await page.goto('/login')
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.getByRole('heading', { name: 'مرحبًا بعودتك.' })).toBeVisible()
  })

  test('Settings switches to Arabic and keeps the choice after a reload', async ({ page }) => {
    await page.route('**/api/v1/**', (route) => route.fulfill({ status: 404, json: { detail: '' } }))
    await authenticate(page)
    await startIn(page, 'en')
    await page.goto('/dashboard/settings/preferences')
    await page.locator('select', { hasText: 'العربية' }).selectOption('ar')

    const sidebar = page.getByRole('complementary', { name: 'التنقل الرئيسي' })
    await expect(sidebar.getByRole('link', { name: 'الحملات', exact: true })).toBeInViewport()
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(sidebar).toBeInViewport()
  })
})
