/**
 * Shared E2E tests for client components rendered by a server component
 * (#4100).
 *
 * `ServerIslands` has no "use client" directive, so it never runs in the
 * browser: each client component it renders is its own hydration root. The
 * shapes covered: a single child, children inside a server-side `.map()`, a
 * client child the server component put inside a portaled client dialog, and
 * a provider + consumer pair the server component composed.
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

    test('a client child inside a portaled dialog is its own root and works at the portal destination', async ({ page }) => {
      const dialog = page.locator('.server-islands .island-dialog')
      // The JSX children are rendered into the document, not sent. Hono writes
      // them as `children: [null, null]`; the template adapters leave the key
      // out (limitation `jsx-children-dropped-from-client-payload`). Only
      // `title` is data.
      const { children, ...data } = JSON.parse((await dialog.getAttribute('bf-p'))!)
      expect(data).toEqual({ title: 'Ada' })
      for (const child of children ?? []) expect(child).toBeNull()

      // The panel is at the end of <body>, out of the server component's
      // section, whether the server or the client moved it there.
      const panel = page.locator('.island-dialog-panel')
      await expect(panel).toHaveCount(1)
      expect(await panel.evaluate(el => el.parentElement === document.body)).toBe(true)
      await expect(panel).toBeHidden()
      await expect(panel.locator('.island-dialog-note')).toHaveText('3 items')

      const counter = panel.locator('.island-counter')
      await expect(counter).toHaveAttribute('bf-r', /.*/)
      expect(JSON.parse((await counter.getAttribute('bf-p'))!)).toEqual({ label: 'Ada in dialog', initial: 5 })

      await dialog.locator('.island-dialog-open').click()
      await expect(panel).toBeVisible()
      await expect(panel.locator('.island-dialog-title')).toHaveText('Ada')
      await counter.locator('.island-counter-increment').click()
      await counter.locator('.island-counter-increment').click()
      await expect(counter.locator('.island-counter-value')).toHaveText('7')

      await panel.locator('.island-dialog-close').click()
      await expect(panel).toBeHidden()
      // The counters outside the dialog are other roots and did not move.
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
