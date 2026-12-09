import { describe, test, expect } from 'bun:test'
import { Hono } from 'hono'
import { workersCache, workersCacheControl } from '../cache-control'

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

  test('leaves a route that set its own Cache-Control alone, and adds no edge TTL to it', async () => {
    const res = await buildApp().request('/og')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=86400, immutable')
    expect(res.headers.has('Cloudflare-CDN-Cache-Control')).toBe(false)
  })
})

describe('workersCache (etag() around workersCacheControl)', () => {
  const PUBLIC = 'public, max-age=300, stale-while-revalidate=3600'

  function cachedApp() {
    const app = new Hono()
    app.use('*', ...workersCache)
    app.get('/page', (c) => c.html('<html><body>same bytes every render</body></html>'))
    app.get('/login', (c) => c.html('<html></html>', 200, { 'Set-Cookie': 'session=abc; HttpOnly' }))
    return app
  }

  async function tagOf(app: Hono, path: string, init?: RequestInit) {
    const res = await app.request(path, init)
    expect(res.status).toBe(200)
    return res.headers.get('ETag')!
  }

  test('a page carries a content hash as its ETag, and its cache policy', async () => {
    const res = await cachedApp().request('/page')
    expect(res.headers.get('ETag')).toMatch(/^"[0-9a-f]+"$/)
    expect(res.headers.get('Cache-Control')).toBe(PUBLIC)
  })

  test('a matching validator gets a bodyless 304 that keeps the page cacheable', async () => {
    const app = cachedApp()
    const tag = await tagOf(app, '/page')
    // Cloudflare weakens a strong ETag when it recompresses the body; the
    // browser then sends the weak form back.
    for (const ifNoneMatch of [tag, `W/${tag}`]) {
      const res = await app.request('/page', { headers: { 'If-None-Match': ifNoneMatch } })
      expect(res.status).toBe(304)
      expect(await res.text()).toBe('')
      expect(res.headers.get('ETag')).toBe(tag)
      expect(res.headers.get('Cache-Control')).toBe(PUBLIC)
      // Workers Cache reads its own TTL from this header; a 304 that edge
      // revalidation stores must not fall back to the browser's 5 minutes.
      expect(res.headers.get('Cloudflare-CDN-Cache-Control')).toBe('public, max-age=86400, stale-while-revalidate=604800')
    }
  })

  test('a 304 for a page that sets a cookie stays private, no-store', async () => {
    // etag() drops Set-Cookie when it turns the 200 into a 304. The policy
    // must already have been decided on the 200, or the 304 would come out
    // public.
    const app = cachedApp()
    const tag = await tagOf(app, '/login')
    const res = await app.request('/login', { headers: { 'If-None-Match': tag } })
    expect(res.status).toBe(304)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(res.headers.has('Cloudflare-CDN-Cache-Control')).toBe(false)
  })

  test('a 304 for a request with a session cookie stays private, no-store', async () => {
    const app = cachedApp()
    const headers = { Cookie: 'session=abc' }
    const tag = await tagOf(app, '/page', { headers })
    const res = await app.request('/page', { headers: { ...headers, 'If-None-Match': tag } })
    expect(res.status).toBe(304)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
  })
})
