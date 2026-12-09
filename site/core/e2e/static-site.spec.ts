/**
 * barefootjs.dev is served as static files by Workers Assets (see
 * wrangler.toml and scripts/generate-static.tsx). These pin the parts of
 * the URL contract that used to be Worker code and are now asset config.
 */

import { test, expect } from '@playwright/test'

test.describe('static site', () => {
  test('a merged docs page answers with a 301 to its new page', async ({ request }) => {
    const res = await request.get('/docs/core-concepts/mpa-style', { maxRedirects: 0 })
    expect(res.status()).toBe(301)
    expect(new URL(res.headers()['location'], 'http://x').pathname).toBe('/docs/introduction')

    const md = await request.get('/docs/core-concepts/mpa-style.md', { maxRedirects: 0 })
    expect(md.status()).toBe(301)
    expect(new URL(md.headers()['location'], 'http://x').pathname).toBe('/docs/introduction.md')
  })

  test('a docs page is served at its bare path, and a trailing slash redirects to it', async ({ request }) => {
    const res = await request.get('/docs/quick-start')
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toContain('text/html')

    const slash = await request.get('/docs/quick-start/', { maxRedirects: 0 })
    expect([301, 307, 308]).toContain(slash.status())
    expect(new URL(slash.headers()['location'], 'http://x').pathname).toBe('/docs/quick-start')
  })

  test('the Markdown version of a page is served as Markdown', async ({ request }) => {
    const res = await request.get('/docs/quick-start.md')
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toContain('text/markdown')
    expect(await res.text()).toContain('title: Quick Start')
  })

  test('text files declare UTF-8, so a browser shows them as written', async ({ page, request }) => {
    for (const path of ['/docs/quick-start.md', '/llms.txt']) {
      const res = await request.get(path)
      expect(res.headers()['content-type'], path).toMatch(/;\s*charset=utf-8/i)
    }
    // Without a charset the browser falls back to a legacy encoding and the
    // Markdown's box-drawing characters and dashes come out garbled.
    await page.goto('/docs/quick-start.md')
    await expect(page.locator('body')).toContainText('├── server.tsx')
  })

  test("a missing page answers 404 with the site's not-found page", async ({ page, request }) => {
    const res = await request.get('/docs/no-such-page')
    expect(res.status()).toBe(404)
    expect(res.headers()['content-type']).toContain('text/html')

    await page.goto('/docs/no-such-page')
    await expect(page).toHaveTitle('Page Not Found — BarefootJS')
    await expect(page.locator('h1')).toHaveText('Page Not Found')
    // The docs layout, so the reader can navigate on from here
    await expect(page.locator('aside[bf-region="sidebar"] a[href="/docs/introduction"]')).toBeVisible()
    await expect(page.locator('article a[href="/docs/introduction"]')).toBeVisible()
  })

  test("a page's OG image exists at the URL its <meta> names", async ({ page, request }) => {
    await page.goto('/docs/quick-start')
    const ogImage = await page.locator('meta[property="og:image"]').getAttribute('content')
    expect(ogImage).toMatch(/^https:\/\/barefootjs\.dev\/og\/[A-Za-z0-9_-]+\.png$/)

    const res = await request.get(new URL(ogImage!).pathname)
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toContain('image/png')
    expect(res.headers()['cache-control']).toBe('public, max-age=86400, immutable')
  })

  test('build intermediates and dev-only copies are not served', async ({ request }) => {
    expect((await request.get('/bf-assets.ts')).status()).toBe(404)
    expect((await request.get('/components/theme-switcher.tsx')).status()).toBe(404)
    // The dev server's unprefixed copies of /static/* files are not served…
    for (const path of ['/globals.css', '/uno.css', '/playground/page.js']) {
      expect((await request.get(path)).status(), path).toBe(404)
    }
    // …while the /static/ files themselves are, client chunks included.
    for (const path of ['/static/globals.css', '/static/uno.css', '/static/playground/page.js']) {
      expect((await request.get(path)).status(), path).toBe(200)
    }
    // /playground/ is ignored as a directory only: the page itself is the
    // root file playground.html, which must still be served.
    expect((await request.get('/playground')).status()).toBe(200)
    const html = await (await request.get('/docs/quick-start')).text()
    const chunk = html.match(/\/static\/components\/assets\/router-entry-[\w-]+\.js/)?.[0]
    expect(chunk).toBeTruthy()
    expect((await request.get(chunk!)).status()).toBe(200)
  })

  test('content-hashed client chunks are cached for a year, unhashed files revalidate', async ({ request }) => {
    // _headers from site/shared/lib/static-asset-headers.ts: a chunk's URL
    // changes with its content, so the browser keeps it without asking.
    const html = await (await request.get('/docs/quick-start')).text()
    const chunk = html.match(/\/static\/components\/assets\/router-entry-[\w-]+\.js/)?.[0]
    expect(chunk).toBeTruthy()
    const hashed = await request.get(chunk!)
    expect(hashed.headers()['cache-control']).toBe('public, max-age=31536000, immutable')

    // These keep one URL across deploys, so any lifetime would serve a stale
    // copy after the next one: they stay on Workers Assets' max-age=0 and
    // revalidate (to a 304) on every use.
    for (const path of ['/static/components/barefoot.js', '/static/globals.css']) {
      const res = await request.get(path)
      expect(res.status(), path).toBe(200)
      const cacheControl = res.headers()['cache-control'] ?? ''
      expect(cacheControl, path).toMatch(/(^|[\s,])max-age=0($|[\s,])/)
      expect(cacheControl, path).not.toContain('immutable')
    }
  })
})
