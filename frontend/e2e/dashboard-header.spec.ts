import { test, expect, Page } from '@playwright/test';
import { authenticate, DEFAULT_USER } from './utils/session';

const WORKSPACES = ['Northwind Trading Company', 'Contoso Retail Group'].map((name, i) => ({
  tenant_id: i + 1,
  tenant_name: name,
  tenant_slug: `workspace-${i + 1}`,
  tenant_plan: 'starter',
  role: 'manager',
  is_default: i === 0,
  is_active: true,
}));
const CLIENTS = [{ id: 1, name: 'Fabrikam International', domain: 'fabrikam.example' }];

/** Opens the dashboard as a manager, who sees both the workspace and client switchers. */
async function openDashboard(page: Page, language: string) {
  await authenticate(page, { ...DEFAULT_USER, role: 'manager' });
  await page.addInitScript((lang) => localStorage.setItem('i18nextLng', lang), language);
  const json = (data: unknown) => ({ json: { success: true, data } });
  await page.route('**/auth/tenants', (route) => route.fulfill(json(WORKSPACES)));
  // The client switcher reads GET /clients?page_size=100 and its paginated
  // { items } (it used /users/me/assigned-clients before #833).
  await page.route(
    (url) => url.pathname.endsWith('/clients'),
    (route) => route.fulfill(json({ items: CLIENTS, total: CLIENTS.length }))
  );
  await page.goto('/dashboard/plans');
  await expect(clientSwitcher(page)).toBeVisible({ timeout: 15000 });
  await expect(workspaceSwitcher(page)).toBeVisible();
}

const header = (page: Page) => page.locator('header').first();
const clientSwitcher = (page: Page) =>
  header(page).getByRole('button', { name: /Select Client|Fabrikam/ });
const workspaceSwitcher = (page: Page) =>
  header(page).getByRole('button', { name: /Select Workspace|Northwind/ });

/** Labels of visible controls in the header that cross its left, right or bottom edge. */
const controlsOutside = (page: Page) =>
  header(page).evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll('button, a')]
      .map((control) => ({ control, rect: control.getBoundingClientRect() }))
      .filter(
        ({ rect }) =>
          rect.width > 0 &&
          (rect.left < box.left - 1 || rect.right > box.right + 1 || rect.bottom > box.bottom + 1)
      )
      .map(({ control }) => control.getAttribute('aria-label') ?? control.textContent);
  });

for (const language of ['en', 'ar']) {
  for (const width of [320, 400, 768, 1024, 1280, 1440]) {
    test(`every header control fits at ${width}px in ${language}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openDashboard(page, language);
      expect(await controlsOutside(page)).toEqual([]);
    });
  }

  test(`header menus open on screen on a phone in ${language}`, async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 800 });
    await openDashboard(page, language);

    const profile = header(page).locator('[data-tour="settings"]');
    await profile.click();
    // The theme control moves into the profile menu when the header is narrow.
    const dark = header(page).getByRole('radio', { name: 'Dark theme' });
    await expect(dark).toBeInViewport({ ratio: 1 });
    await dark.click();
    await expect(dark).toBeChecked();
    await page.mouse.click(200, 700);

    await workspaceSwitcher(page).click();
    await expect(header(page).getByText('Contoso Retail Group')).toBeInViewport({ ratio: 1 });
    await page.mouse.click(200, 700);
    await clientSwitcher(page).click();
    await expect(header(page).getByText('fabrikam.example')).toBeInViewport({ ratio: 1 });
  });
}
