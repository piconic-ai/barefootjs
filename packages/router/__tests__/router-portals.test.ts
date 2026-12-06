/**
 * @barefootjs/router — portals follow their owning scopes across a region swap.
 *
 * A portaled element sits outside its owner's subtree (the `<BfPortals />`
 * outlet, or `document.body`), tagged with the owner's scope id in `bf-po`.
 * The swap must drop the outgoing page's portals and bring in the incoming
 * page's, while leaving portals owned by anything that survives the swap.
 */

import { describe, test, expect, beforeAll, beforeEach, afterEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'

beforeAll(() => {
  if (typeof window === 'undefined') {
    GlobalRegistrator.register({ url: 'https://example.test/a' })
  }
  if (typeof window.scrollTo !== 'function') {
    ;(window as unknown as { scrollTo: () => void }).scrollTo = () => {}
  }
})

const { startRouter, navigate } = await import('../src/index.ts')

let router: { stop(): void } | null = null
const disposed: Element[] = []

const flush = (ms = 10) => new Promise((r) => setTimeout(r, ms))

function page(region: string, outlet: string): string {
  return `<!doctype html><html><head><title>p</title></head><body><header bf-s="Shell_1">shell</header><main bf-region>${region}</main>${outlet}</body></html>`
}

function setURL(url: string): void {
  const happy = (globalThis as unknown as { happyDOM?: { setURL?: (u: string) => void } }).happyDOM
  if (happy?.setURL) happy.setURL(url)
  else window.history.replaceState(window.history.state, '', url)
}

function serve(html: string): void {
  ;(globalThis as unknown as { fetch: typeof fetch }).fetch = (async (input: RequestInfo | URL) =>
    ({ ok: true, status: 200, redirected: false, url: String(input), text: async () => html }) as unknown as Response) as typeof fetch
}

function load(html: string): void {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  document.body.innerHTML = doc.body.innerHTML
}

function portalIds(): string[] {
  return Array.from(document.querySelectorAll('[bf-po]')).map(el => el.id)
}

async function go(html: string): Promise<void> {
  serve(html)
  router = startRouter({ rehydrate: () => {}, dispose: (el: Element) => { disposed.push(el) } })
  await navigate('/b')
  await flush()
}

beforeEach(() => {
  setURL('https://example.test/a')
  disposed.length = 0
})

afterEach(() => {
  router?.stop()
  router = null
})

describe('@barefootjs/router — portals across a swap', () => {
  test('the outgoing page portal leaves and the incoming page portal arrives', async () => {
    load(page('<div bf-s="Dialog_a">A</div>', '<div id="pa" bf-po="Dialog_a">panel A</div>'))
    await go(page('<div bf-s="Dialog_b">B</div>', '<div id="pb" bf-po="Dialog_b">panel B</div>'))

    expect(portalIds()).toEqual(['pb'])
    // The outgoing portal is handed to dispose with the rest of the old region.
    expect(disposed[0].querySelector('#pa')).not.toBeNull()
  })

  test('a page without the portal removes it, a page with it brings it in', async () => {
    load(page('<div bf-s="Dialog_a">A</div>', '<div id="pa" bf-po="Dialog_a">panel A</div>'))
    await go(page('<p>no dialog</p>', ''))
    expect(portalIds()).toEqual([])

    router?.stop()
    await go(page('<div bf-s="Dialog_c">C</div>', '<div id="pc" bf-po="Dialog_c">panel C</div>'))
    expect(portalIds()).toEqual(['pc'])
  })

  test('a portal owned by the shell stays', async () => {
    load(page('<div bf-s="Dialog_a">A</div>', '<div id="menu" bf-po="Shell_1">menu</div><div id="pa" bf-po="Dialog_a">panel A</div>'))
    await go(page('<div bf-s="Dialog_b">B</div>', '<div id="menu" bf-po="Shell_1">menu</div><div id="pb" bf-po="Dialog_b">panel B</div>'))

    expect(portalIds()).toEqual(['menu', 'pb'])
  })

  test('ownership is transitive through a portal', async () => {
    load(page(
      '<div bf-s="Dialog_a">A</div>',
      '<div id="pa" bf-po="Dialog_a"><div bf-s="Menu_a">menu</div></div><div id="sub" bf-po="Menu_a">submenu</div>',
    ))
    await go(page('<p>B</p>', ''))

    expect(portalIds()).toEqual([])
  })

  test('a fragment-scoped owner (comment marker) carries its portal', async () => {
    load(page('<!--bf-scope:Frag_a|m=s0--><p>A</p>', '<div id="pa" bf-po="Frag_a">panel A</div>'))
    await go(page('<!--bf-scope:Frag_b|m=s0--><p>B</p>', '<div id="pb" bf-po="Frag_b">panel B</div>'))

    expect(portalIds()).toEqual(['pb'])
  })

  test('a morph-preserved permanent node keeps its live portal', async () => {
    load(page(
      '<p>A</p><div data-bf-permanent="player" bf-s="Player_live">player</div>',
      '<div id="live" bf-po="Player_live">live panel</div>',
    ))
    await go(page(
      '<p>B</p><div data-bf-permanent="player" bf-s="Player_new">player</div>',
      '<div id="dup" bf-po="Player_new">fresh panel</div>',
    ))

    expect(portalIds()).toEqual(['live'])
  })
})
