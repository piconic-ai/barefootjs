import { describe, test, expect } from 'bun:test'
import { Hono } from 'hono'
import { etag } from 'hono/etag'
import { workersCacheControl } from '../cache-control'

function buildApp() {
  const app = new Hono()
  app.use('*', workersCacheControl)
  app.get('/docs/quick-start', (c) => c.body('<html></html>', 200, { 'Content-Type': 'text/html' }))
  app.get('/og', (c) => c.body('png', 200, { 'Cache-Control': 'public, max-age=86400, immutable' }))
  app.get('/missing', (c) => c.body('not found', 404))
  app.post('/api/echo', (c) => c.body('ok'))
  app.get('/login', (c) => c.body('<html></html>', 200, { 'Set-Cookie': 'session=abc; HttpOnly' }))
  app.get('/account', (c) => c.body('<html></html>'))
  return app
}

describe('workersCacheControl middleware', () => {
  test('sets a default Cache-Control on a GET route with none', async () => {
    const res = await buildApp().request('/docs/quick-start')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300, stale-while-revalidate=3600')
  })

  test('explicitly opts error responses out of caching', async () => {
    const res = await buildApp().request('/missing')
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
  })

  test('does not cache non-GET/HEAD responses', async () => {
    const res = await buildApp().request('/api/echo', { method: 'POST' })
    expect(res.headers.has('Cache-Control')).toBe(false)
  })

  test('explicitly opts out a response that sets a session cookie', async () => {
    const res = await buildApp().request('/login')
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
  })

  test('explicitly opts out a request that already carries a session cookie (regression pin for barefootjs#2784/#2790)', async () => {
    // Same shape that leaked in production for the integrations' copy of
    // this helper: a repeat visit sends Cookie but the response has no
    // fresh Set-Cookie and no Cache-Control, so Cloudflare's
    // heuristic-freshness default would cache it. Must come back explicitly
    // no-store, never merely headerless.
    const res = await buildApp().request('/account', { headers: { Cookie: 'session=abc' } })
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
  })

  test('gives the edge (Workers Cache) a longer TTL than browsers on a cacheable response', async () => {
    const res = await buildApp().request('/docs/quick-start')
    expect(res.headers.get('Cloudflare-CDN-Cache-Control')).toBe('public, max-age=86400, stale-while-revalidate=604800')
  })

  test('never gives the edge a TTL on a response that is not cacheable', async () => {
    for (const [path, init] of [
      ['/missing', undefined],
      ['/login', undefined],
      ['/account', { headers: { Cookie: 'session=abc' } }],
    ] as const) {
      const res = await buildApp().request(path, init)
      expect(res.headers.get('Cache-Control')).toBe('private, no-store')
      expect(res.headers.has('Cloudflare-CDN-Cache-Control')).toBe(false)
    }
  })

  test('gives a 304 the Cache-Control its 200 would carry', async () => {
    // RFC 9110 §15.4.5: a 304 carries the headers of the 200 it stands for,
    // and a browser updates its stored copy from them. `private, no-store`
    // here would make the browser drop the page it just revalidated.
    const app = new Hono()
    app.use('*', workersCacheControl)
    app.get('/page', (c) => c.body(null, 304))
    const res = await app.request('/page')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300, stale-while-revalidate=3600')
    expect(res.headers.get('Cloudflare-CDN-Cache-Control')).toBe('public, max-age=86400, stale-while-revalidate=604800')
  })

  test('with etag(), a page revalidates to a 304 that keeps it cacheable', async () => {
    const app = new Hono()
    app.use('*', workersCacheControl)
    app.use('*', etag())
    app.get('/page', (c) => c.html('<html><body>same bytes every render</body></html>'))

    const first = await app.request('/page')
    const tag = first.headers.get('ETag')
    expect(first.status).toBe(200)
    expect(tag).toMatch(/^"[0-9a-f]+"$/)

    // Cloudflare weakens a strong ETag when it recompresses the body; the
    // browser then sends the weak form back.
    for (const ifNoneMatch of [tag!, `W/${tag}`]) {
      const again = await app.request('/page', { headers: { 'If-None-Match': ifNoneMatch } })
      expect(again.status).toBe(304)
      expect(await again.text()).toBe('')
      expect(again.headers.get('ETag')).toBe(tag)
      expect(again.headers.get('Cache-Control')).toBe('public, max-age=300, stale-while-revalidate=3600')
    }
  })

  test('a 304 for a request with a session cookie stays uncacheable', async () => {
    const app = new Hono()
    app.use('*', workersCacheControl)
    app.get('/account', (c) => c.body(null, 304))
    const res = await app.request('/account', { headers: { Cookie: 'session=abc' } })
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
  })

  test('leaves a route that set its own Cache-Control alone, and adds no edge TTL to it', async () => {
    const res = await buildApp().request('/og')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=86400, immutable')
    expect(res.headers.has('Cloudflare-CDN-Cache-Control')).toBe(false)
  })
})
