/**
 * A portal island inside a router region (`/portal-nav/:page`). Its portaled
 * elements are SSR-placed at the `<BfPortals />` outlet, outside the region,
 * so a swap has to carry portals with the scopes that own them: the outgoing
 * page's portals leave, and the incoming page's arrive.
 */

import { test, expect, type Page } from '@playwright/test'
import { E2E_BASE } from './server'

const BASE = E2E_BASE

async function next(page: Page, title: string): Promise<void> {
  await page.locator('.pn-next').click()
  await expect(page.locator('.pn-title')).toHaveText(title)
  await expect(page.locator('html')).not.toHaveAttribute('data-bf-navigating')
}

async function markPortals(page: Page, from: string): Promise<void> {
  await page.evaluate(f => {
    for (const el of document.querySelectorAll('[data-testid="portal-content"]')) el.setAttribute('data-from', f)
  }, from)
}

test('a swap replaces the outgoing page portal with the incoming one', async ({ page }) => {
  await page.goto(`${BASE}/portal-nav/a`)
  await expect(page.getByTestId('portal-content')).toHaveCount(1)
  await markPortals(page, 'a')

  await next(page, 'With portal B')

  const content = page.getByTestId('portal-content')
  await expect(content).toHaveCount(1)
  await expect(content).not.toHaveAttribute('data-from', 'a')
  await page.getByTestId('open-portal').click()
  await expect(content).toBeVisible()
  await page.getByTestId('close-portal').click()
  await expect(content).toBeHidden()
})

test('a swap to a page without the portal removes it', async ({ page }) => {
  await page.goto(`${BASE}/portal-nav/b`)
  await expect(page.getByTestId('portal-content')).toHaveCount(1)

  await next(page, 'Without portal')

  await expect(page.getByTestId('portal-content')).toHaveCount(0)
  await expect(page.getByTestId('portal-overlay')).toHaveCount(0)
})

test('a swap to a page with the portal brings it in', async ({ page }) => {
  await page.goto(`${BASE}/portal-nav/c`)
  await expect(page.getByTestId('portal-content')).toHaveCount(0)

  await next(page, 'With portal A')

  const content = page.getByTestId('portal-content')
  await expect(content).toHaveCount(1)
  await page.getByTestId('open-portal').click()
  await expect(content).toBeVisible()
  await page.getByTestId('close-portal').click()
  await expect(content).toBeHidden()
})
