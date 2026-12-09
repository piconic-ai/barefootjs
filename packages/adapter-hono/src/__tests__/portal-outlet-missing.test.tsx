/** @jsxImportSource hono/jsx */
/**
 * A layout without `<BfPortals />` must not drop the portal content collected
 * during SSR: `<BfScripts />` renders it ahead of the scripts and warns once.
 */

import { describe, test, expect, spyOn, beforeEach, afterEach } from 'bun:test'
import { Hono } from 'hono'
import { jsxRenderer } from 'hono/jsx-renderer'
import type { Child } from 'hono/jsx'
import { Portal } from '../portal-ssr'
import { BfPortals, collectSsrPortalElement } from '../portals'
import { BfScripts } from '../scripts'
import { BfScripts as BfManifestScripts } from '../app'
import { resetMissingPortalOutletWarning } from '../portal-outlet'

function SsrPortalElement() {
  return collectSsrPortalElement('Select_1', <div bf-po="Select_1">item</div>)
}

function Page() {
  return (
    <main>
      <Portal scopeId="Dialog_1"><p>dialog</p></Portal>
      <SsrPortalElement />
    </main>
  )
}

async function render(layout: (children: Child) => Child): Promise<string> {
  const app = new Hono()
  app.use('*', jsxRenderer(({ children }) => <>{layout(children)}</>, { docType: false }))
  app.get('/', c => c.render(<Page />))
  return (await app.request('/')).text()
}

let warn: ReturnType<typeof spyOn>

beforeEach(() => {
  resetMissingPortalOutletWarning()
  warn = spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
})

describe('missing <BfPortals /> outlet', () => {
  test('BfScripts renders the collected content and warns', async () => {
    const html = await render(children => <body>{children}<BfScripts /></body>)
    expect(html).toContain('<div bf-pi="bf-portal-1" bf-po="Dialog_1"><p>dialog</p></div>')
    expect(html).toContain('<div bf-po="Select_1">item</div>')
    expect(html.indexOf('item')).toBeGreaterThan(html.indexOf('</main>'))
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0][0])).toContain('<BfPortals />')
  })

  test('renders the same HTML as a layout with the outlet before BfScripts', async () => {
    const without = await render(children => <body>{children}<BfScripts /></body>)
    const withOutlet = await render(children => <body>{children}<BfPortals /><BfScripts /></body>)
    expect(without).toBe(withOutlet)
  })

  test('warns once per process', async () => {
    await render(children => <body>{children}<BfScripts /></body>)
    await render(children => <body>{children}<BfScripts /></body>)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  test('the manifest BfScripts from @barefootjs/hono/app does the same', async () => {
    const manifest = { __barefoot__: { clientJs: 'components/barefoot.js' } }
    const html = await render(children => (
      <body>{children}<BfManifestScripts manifest={manifest} base="/static/" /></body>
    ))
    expect(html).toContain('<div bf-pi="bf-portal-1" bf-po="Dialog_1"><p>dialog</p></div>')
    expect(html).toContain('<div bf-po="Select_1">item</div>')
    expect(html.indexOf('item')).toBeLessThan(html.indexOf('<script'))
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

describe('with a <BfPortals /> outlet', () => {
  test('BfScripts renders nothing extra and does not warn', async () => {
    const html = await render(children => <body>{children}<BfPortals /><BfScripts /></body>)
    expect(html.match(/<p>dialog<\/p>/g)).toHaveLength(1)
    expect(html.match(/>item</g)).toHaveLength(1)
    expect(warn).not.toHaveBeenCalled()
  })

  test('a page with no portals does not warn', async () => {
    const app = new Hono()
    app.use('*', jsxRenderer(({ children }) => <body>{children}<BfScripts /></body>, { docType: false }))
    app.get('/', c => c.render(<p>plain</p>))
    expect(await (await app.request('/')).text()).toBe('<body><p>plain</p></body>')
    expect(warn).not.toHaveBeenCalled()
  })
})
