/**
 * Client components under a server component, delivered by streaming and by
 * a router region swap (#4100). Hono-only routes: `BfAsync` streams the
 * server component's subtree, and `/server-islands-router/:page` puts it in a
 * `bf-region` the client router swaps.
 *
 * The portaled dialog `ServerIslands` renders is not exercised across a swap:
 * an SSR-portaled panel lives outside the region, which the router does not
 * carry over (spec/router.md, Limitations). That is unrelated to the parent
 * being a server component; a "use client" parent behaves the same.
 */

import { test, expect, type Page } from '@playwright/test'
import { SERVER_ONLY_VALUES } from '../../shared/e2e/server-islands.spec'
import { E2E_BASE } from './server'

const BASE = E2E_BASE

function collectErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => {
    if (m.type() !== 'error') return
    // The browser's own favicon probe: the integration serves none, and a
    // Chromium build that requests it logs the 404 as a console error.
    if (new URL(m.location().url || 'about:blank').pathname.endsWith('/favicon.ico')) return
    errors.push(m.text())
  })
  return errors
}

test.describe('Server component in a streamed chunk', () => {
  test('the fallback is sent first, and the islands arrive only once the boundary resolves', async () => {
    // The route holds the boundary until the test releases it, so the
    // islands cannot be in the body before the release, however the bytes
    // are split into reads and however slow the runner is. A buffered
    // response never shows the fallback without the islands, and blocks.
    const gate = `g${Date.now()}${Math.random().toString(36).slice(2)}`
    const res = await fetch(`${BASE}/server-islands-stream?gate=${gate}`)
    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let body = ''
    while (!body.includes('stream-fallback')) {
      const { done, value } = await reader.read()
      expect(done).toBe(false)
      body += decoder.decode(value, { stream: true })
    }
    expect(body).not.toContain('class="server-islands')

    const release = await fetch(`${BASE}/server-islands-stream/release/${gate}`)
    expect(release.status).toBe(200)
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      body += decoder.decode(value, { stream: true })
    }
    expect(body).toContain('class="server-islands')
    for (const value of SERVER_ONLY_VALUES) expect(body).not.toContain(value)
  })

  test('the streamed islands hydrate', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto(`${BASE}/server-islands-stream`)
    await expect(page.locator('.stream-fallback')).toHaveCount(0)

    const section = page.locator('.server-islands')
    await expect(section).not.toHaveAttribute('bf-r', /.*/)

    const single = page.locator('.server-islands-single .island-counter')
    await expect(single).toHaveAttribute('bf-r', /.*/)
    await single.locator('.island-counter-increment').click()
    await single.locator('.island-counter-increment').click()
    await expect(single.locator('.island-counter-value')).toHaveText('3')

    const row = page.locator('.server-islands-list .island-counter')
    await expect(row).toHaveCount(1)
    await row.locator('.island-counter-increment').click()
    await expect(row.locator('.island-counter-value')).toHaveText('11')

    await expect(page.locator('.island-theme-label')).toHaveText('theme: dark')
    await page.locator('.island-theme-toggle').click()
    await expect(page.locator('.island-theme-label')).toHaveText('theme: light')

    expect(errors).toEqual([])
  })
})

test.describe('Server component in a router region', () => {
  async function exercise(page: Page, name: string, rows: string[]) {
    await expect(page.locator('.ri-title')).toHaveText(`Page ${name}`)
    const single = page.locator('.server-islands-single .island-counter')
    await expect(single).toHaveAttribute('bf-r', /.*/)
    expect(JSON.parse((await single.getAttribute('bf-p'))!)).toEqual({ label: name, initial: 1 })
    await expect(single.locator('.island-counter-value')).toHaveText('1')
    await single.locator('.island-counter-increment').click()
    await expect(single.locator('.island-counter-value')).toHaveText('2')

    const counters = page.locator('.server-islands-list .island-counter')
    await expect(counters.locator('.island-counter-label')).toHaveText(rows)
    const first = counters.first().locator('.island-counter-value')
    const before = Number(await first.textContent())
    await counters.first().locator('.island-counter-increment').click()
    await expect(first).toHaveText(String(before + 1))

    await expect(page.locator('.island-theme-label')).toHaveText('theme: dark')
    await page.locator('.island-theme-toggle').click()
    await expect(page.locator('.island-theme-label')).toHaveText('theme: light')
  }

  test('each swap hydrates the new roots, and back restores fresh ones', async ({ page, request }) => {
    const html = await (await request.get(`${BASE}/server-islands-router/a`)).text()
    for (const value of SERVER_ONLY_VALUES) expect(html).not.toContain(value)

    const errors = collectErrors(page)
    await page.goto(`${BASE}/server-islands-router/a`)
    await exercise(page, 'Ada', ['alpha', 'beta'])

    // Soft navigation from here on: no document request, the page state stays.
    const documents: string[] = []
    page.on('request', r => {
      if (r.resourceType() === 'document') documents.push(r.url())
    })
    await page.evaluate(() => ((window as any).__kept = true))

    await page.locator('.ri-next').click()
    await exercise(page, 'Bob', ['gamma'])

    await page.locator('.ri-next').click()
    await exercise(page, 'Ada', ['alpha', 'beta'])

    await page.goBack()
    await exercise(page, 'Bob', ['gamma'])

    expect(await page.evaluate(() => (window as any).__kept)).toBe(true)
    expect(documents).toEqual([])
    expect(errors).toEqual([])
  })
})
