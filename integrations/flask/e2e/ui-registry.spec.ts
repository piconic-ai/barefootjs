/**
 * UI-registry children E2E for the Flask example: `ChipShelf` renders the
 * registry component `ui/like-chip/index` as loop rows, wired only by
 * `register_components_from_manifest`. Each row reaches the child renderer
 * under the key the compiled template calls (`like_chip`), is scoped by its
 * export name, and hydrates on its own.
 */

import { test, expect } from '@playwright/test'

const URL = 'http://localhost:3008/integrations/flask/ui-registry'

test.describe('UI registry children', () => {
  test('each row is scoped by the export name', async ({ page }) => {
    await page.goto(URL)
    const scopes = await page.locator('.like-chip').evaluateAll((els) => els.map((el) => el.getAttribute('bf-s')))
    expect(scopes).toHaveLength(3)
    for (const scope of scopes) expect(scope).toMatch(/^LikeChip_[A-Za-z0-9]+$/)
    expect(new Set(scopes).size).toBe(3)
  })

  test('a click toggles only its own row', async ({ page }) => {
    await page.goto(URL)
    const buttons = page.locator('.like-chip-button')
    await expect(buttons).toHaveText(['alpha: not liked', 'beta: not liked', 'gamma: not liked'])
    await buttons.nth(1).click()
    await expect(buttons).toHaveText(['alpha: not liked', 'beta: liked', 'gamma: not liked'])
    await buttons.nth(1).click()
    await expect(buttons.nth(1)).toHaveText('beta: not liked')
  })
})
