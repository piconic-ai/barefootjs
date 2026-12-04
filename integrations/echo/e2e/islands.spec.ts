/**
 * Islands-in-a-host-template E2E tests for the Echo example
 *
 * Uses shared test suite from integrations/shared/e2e, plus the Go-specific
 * case: one Toggle props value rendered as two islands (slots c and d).
 */

import { test, expect } from '@playwright/test'
import { islandsTests } from '../../shared/e2e/islands.spec'

const baseUrl = 'http://localhost:8080/integrations/echo'

islandsTests(baseUrl)

test.describe('One Go props value rendered as two islands', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${baseUrl}/islands`)
    await page.waitForSelector('[data-slot="d"] .toggle-item[bf-s]', { timeout: 10000 })
  })

  test('gives every root and loop row its own scope id', async ({ page }) => {
    const scopes = await page
      .locator('[data-slot="c"] [bf-s], [data-slot="d"] [bf-s]')
      .evaluateAll(els => els.map(el => el.getAttribute('bf-s')!))
    expect(scopes.length).toBeGreaterThanOrEqual(6)
    expect(new Set(scopes).size).toBe(scopes.length)
  })

  test("links each loop row to its own island's root", async ({ page }) => {
    for (const slot of ['c', 'd']) {
      const { root, hosts } = await page.locator(`[data-slot="${slot}"]`).evaluate(el => ({
        root: el.querySelector('.settings-panel')?.getAttribute('bf-s'),
        hosts: [...el.querySelectorAll('.toggle-item')].map(row => row.getAttribute('bf-h')),
      }))
      expect(root).toMatch(/^Toggle_[A-Za-z0-9]+$/)
      expect(hosts).toEqual([root, root])
    }
  })

  test('a click in one island leaves the other unchanged', async ({ page }) => {
    const c = page.locator('[data-slot="c"] .toggle-item')
    const d = page.locator('[data-slot="d"] .toggle-item')
    await expect(c.nth(1).locator('button')).toHaveText('OFF')
    await expect(d.nth(1).locator('button')).toHaveText('OFF')
    await d.nth(1).locator('button').click()
    await expect(d.nth(1).locator('button')).toHaveText('ON')
    await expect(c.nth(1).locator('button')).toHaveText('OFF')
    await c.nth(0).locator('button').click()
    await expect(c.nth(0).locator('button')).toHaveText('OFF')
    await expect(d.nth(0).locator('button')).toHaveText('ON')
  })
})
