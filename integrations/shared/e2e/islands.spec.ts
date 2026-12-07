/**
 * Shared E2E tests for partial adoption: compiled components rendered as
 * islands (`bf.island(name, props)`) inside a template the app owns.
 *
 * The page renders two Counter islands with different `initial` props and
 * one Toggle island (whose ToggleItem children come from the same source
 * file) inside host markup BarefootJS did not compile.
 */

import { test, expect } from '@playwright/test'

export function islandsTests(baseUrl: string) {
  test.describe('Islands in a host template', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(`${baseUrl}/islands`)
      await page.waitForSelector('.toggle-item[bf-s]', { timeout: 10000 })
    })

    test('keeps the host markup', async ({ page }) => {
      await expect(page.locator('.islands-host .host-note')).toHaveText(
        "This markup belongs to the app's own template.",
      )
      await expect(page.locator('.islands-host .island-slot')).toHaveCount(3)
    })

    test('gives every island its own scope id and props', async ({ page }) => {
      const a = page.locator('[data-slot="a"] .counter-container')
      const b = page.locator('[data-slot="b"] .counter-container')
      const scopeA = await a.getAttribute('bf-s')
      const scopeB = await b.getAttribute('bf-s')
      expect(scopeA).toMatch(/^Counter_[a-z0-9]+!?$/)
      expect(scopeB).toMatch(/^Counter_[a-z0-9]+!?$/)
      expect(scopeA).not.toBe(scopeB)
      expect(JSON.parse((await a.getAttribute('bf-p'))!)).toEqual({ initial: 3 })
      expect(JSON.parse((await b.getAttribute('bf-p'))!)).toEqual({ initial: 10 })
      await expect(a.locator('.counter-value')).toHaveText('3')
      await expect(b.locator('.counter-value')).toHaveText('10')
    })

    test('hydrates each island independently', async ({ page }) => {
      const a = page.locator('[data-slot="a"]')
      const b = page.locator('[data-slot="b"]')
      await a.locator('.btn-increment').click()
      await expect(a.locator('.counter-value')).toHaveText('4')
      await expect(a.locator('.counter-doubled')).toContainText('8')
      await expect(b.locator('.counter-value')).toHaveText('10')
      await b.locator('.btn-decrement').click()
      await expect(b.locator('.counter-value')).toHaveText('9')
      await expect(a.locator('.counter-value')).toHaveText('4')
    })

    test('renders the island children from the same source file', async ({ page }) => {
      const items = page.locator('[data-slot="c"] .toggle-item')
      await expect(items).toHaveCount(2)
      await expect(items.nth(0).locator('button')).toHaveText('ON')
      await expect(items.nth(1).locator('button')).toHaveText('OFF')
      await items.nth(1).locator('button').click()
      await expect(items.nth(1).locator('button')).toHaveText('ON')
    })

    test('emits each component script once', async ({ page }) => {
      const srcs = await page.locator('script[type="module"][src]').evaluateAll(els =>
        els.map(el => (el as HTMLScriptElement).getAttribute('src')!),
      )
      const counter = srcs.filter(s => /Counter[^/]*\.js$/.test(s))
      const toggle = srcs.filter(s => /Toggle[^/]*\.js$/.test(s))
      expect(counter).toHaveLength(1)
      expect(toggle).toHaveLength(1)
    })
  })
}
