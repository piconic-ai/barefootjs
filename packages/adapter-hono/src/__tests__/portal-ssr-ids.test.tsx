/** @jsxImportSource hono/jsx */
/**
 * `<Portal>` ids (`bf-pi` / `bf-pp`) are counted per request: every request
 * starts at `bf-portal-1`, so the same page renders the same HTML. A
 * module-level counter used to grow for the life of the process.
 */

import { describe, test, expect } from 'bun:test'
import { Hono } from 'hono'
import { jsxRenderer } from 'hono/jsx-renderer'
import { Portal } from '../portal-ssr'
import { BfPortals } from '../portals'

function app(): Hono {
  const a = new Hono()
  a.use('*', jsxRenderer(({ children }) => (
    <html><body>{children}<BfPortals /></body></html>
  )))
  a.get('/', c => c.render(
    <main>
      <Portal scopeId="Dialog_1"><p>first</p></Portal>
      <Portal scopeId="Dialog_2"><p>second</p></Portal>
    </main>,
  ))
  return a
}

function ids(html: string): string[] {
  return [...html.matchAll(/bf-p[ip]="([^"]+)"/g)].map(m => m[1])
}

describe('<Portal> ids', () => {
  test('restart at 1 for every request, so repeated renders are identical', async () => {
    const a = app()
    const first = await (await a.request('/')).text()
    const second = await (await a.request('/')).text()
    expect(ids(first)).toEqual(['bf-portal-1', 'bf-portal-2', 'bf-portal-1', 'bf-portal-2'])
    expect(second).toBe(first)
  })

  test('concurrent requests each count from 1', async () => {
    const a = app()
    const pages = await Promise.all([1, 2, 3, 4].map(async () => (await a.request('/')).text()))
    for (const html of pages) expect(html).toBe(pages[0])
  })
})
