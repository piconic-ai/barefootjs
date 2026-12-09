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
import { BfScripts, registerComponentScripts, wrapWithInlineScripts } from '../scripts'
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

// A client component, as the Hono adapter compiles one: it registers its
// script, or renders it inline once BfScripts has run.
function Island({ name }: { name: string }) {
  return wrapWithInlineScripts(<b>{name}</b>, registerComponentScripts([`/c/${name}.js`]))
}

async function AsyncIsland() {
  await new Promise(resolve => setTimeout(resolve, 1))
  return <Island name="async" />
}

function IslandPage({ async = false }: { async?: boolean }) {
  return (
    <main>
      <Island name="page" />
      <Portal scopeId="Popover_1"><Island name="portal" /></Portal>
      {async && <Portal scopeId="Popover_2"><AsyncIsland /></Portal>}
    </main>
  )
}

async function render(layout: (children: Child) => Child, page: () => Child = () => <Page />): Promise<string> {
  const app = new Hono()
  app.use('*', jsxRenderer(({ children }) => <>{layout(children)}</>, { docType: false }))
  app.get('/', c => c.render(page()))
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

  test('components in the portal content register their scripts in the list', async () => {
    const without = await render(children => <body>{children}<BfScripts /></body>, () => <IslandPage />)
    const withOutlet = await render(children => <body>{children}<BfPortals /><BfScripts /></body>, () => <IslandPage />)
    expect(without).toBe(withOutlet)
    expect(without).toContain('<b>portal</b></div><script type="module" src="/c/portal.js"></script><script type="module" src="/c/page.js"></script></body>')
  })

  test('async portal content is awaited before the script list is built', async () => {
    const html = await render(children => <body>{children}<BfScripts /></body>, () => <IslandPage async />)
    expect(html).toContain('<div bf-pi="bf-portal-2" bf-po="Popover_2"><b>async</b></div>')
    expect(html.match(/<script/g)).toHaveLength(3)
    expect(html.indexOf('<b>async</b>')).toBeLessThan(html.indexOf('<script'))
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
