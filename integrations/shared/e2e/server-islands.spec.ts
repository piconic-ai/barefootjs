/**
 * Shared E2E tests for client components rendered by a server component
 * (#4100).
 *
 * `ServerIslands` has no "use client" directive, so it never runs in the
 * browser: each client component it renders is its own hydration root. The
 * three shapes covered: a single child, children inside a server-side
 * `.map()`, and a provider + consumer pair the server component composed.
 */

import { test, expect } from '@playwright/test'

/** The values the route passes to `ServerIslands` that it never passes on. */
export const SERVER_ONLY_VALUES = ['tok_4100_SECRET', 'ada@example.test']

/**
 * @param baseUrl - The base URL of the server (e.g., 'http://localhost:3001')
 */
export function serverIslandsTests(baseUrl: string) {
  test.describe('Client components under a server component', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`${baseUrl}/server-islands`)
    })

    test('the page carries no server-only value, and the server component is not a root', async ({ page, request }) => {
      const html = await (await request.get(`${baseUrl}/server-islands`)).text()
      for (const value of SERVER_ONLY_VALUES) expect(html).not.toContain(value)

      const section = page.locator('.server-islands')
      await expect(section).toHaveAttribute('data-sig', String(SERVER_ONLY_VALUES[0].length))
      await expect(section).not.toHaveAttribute('bf-r', /.*/)
      await expect(section).not.toHaveAttribute('bf-p', /.*/)
    })

    test('a single child is its own root with its own props', async ({ page }) => {
      const counter = page.locator('.server-islands-single .island-counter')
      await expect(counter).toHaveAttribute('bf-r', /.*/)
      expect(JSON.parse((await counter.getAttribute('bf-p'))!)).toEqual({ label: 'Ada', initial: 1 })
      await expect(counter.locator('.island-counter-value')).toHaveText('1')

      await counter.locator('.island-counter-increment').click()
      await counter.locator('.island-counter-increment').click()
      await expect(counter.locator('.island-counter-value')).toHaveText('3')
    })

    test('children in a server-side .map() hydrate independently', async ({ page }) => {
      const counters = page.locator('.server-islands-list .island-counter')
      await expect(counters).toHaveCount(3)
      await expect(counters.locator('.island-counter-label')).toHaveText(['first', 'second', 'third'])
      await expect(counters.locator('.island-counter-value')).toHaveText(['10', '20', '30'])

      await counters.nth(1).locator('.island-counter-increment').click()
      await expect(counters.locator('.island-counter-value')).toHaveText(['10', '21', '30'])

      await counters.nth(2).locator('.island-counter-increment').click()
      await counters.nth(2).locator('.island-counter-increment').click()
      await expect(counters.locator('.island-counter-value')).toHaveText(['10', '21', '32'])
      // The single child above is a different root and did not move.
      await expect(page.locator('.server-islands-single .island-counter-value')).toHaveText('1')
    })

    test('a consumer placed inside a provider by the server component reads and follows its context', async ({ page }) => {
      const provider = page.locator('.island-theme')
      const label = page.locator('.island-theme-label')
      await expect(provider).toHaveAttribute('data-theme', 'dark')
      await expect(label).toHaveText('theme: dark')

      await page.locator('.island-theme-toggle').click()
      await expect(provider).toHaveAttribute('data-theme', 'light')
      await expect(label).toHaveText('theme: light')

      await page.locator('.island-theme-toggle').click()
      await expect(label).toHaveText('theme: dark')
    })
  })
}
