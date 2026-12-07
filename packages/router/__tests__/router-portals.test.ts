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

  test('a permanent node moved to another region keeps its live portal', async () => {
    const twoRegions = (a: string, b: string, outlet: string) =>
      `<!doctype html><html><head><title>p</title></head><body><div bf-region="a:0">${a}</div><div bf-region="b:0">${b}</div>${outlet}</body></html>`
    load(twoRegions(
      '<p>A</p><div data-bf-permanent="player" bf-s="Player_live">player</div>',
      '<p>B</p>',
      '<div id="live" bf-po="Player_live">live panel</div>',
    ))
    const player = document.querySelector('[data-bf-permanent="player"]')
    await go(twoRegions(
      '<p>A2</p>',
      '<p>B2</p><div data-bf-permanent="player" bf-s="Player_new">player</div>',
      '<div id="dup" bf-po="Player_new">fresh panel</div>',
    ))

    expect(document.querySelector('[data-bf-permanent="player"]')).toBe(player)
    expect(portalIds()).toEqual(['live'])
    for (const out of disposed) expect(out.querySelector('#live')).toBeNull()
  })

  // A kept permanent rendered inside an outgoing portal: the portal leaves with
  // its owner (Host_a), but ownership does not pass through the kept player to
  // the player's own, separate outlet.
  const hostedPlayer = (a: string, b: string, outlet: string) =>
    `<!doctype html><html><head><title>p</title></head><body><div bf-region="a:0">${a}</div><div bf-region="b:0">${b}</div>${outlet}</body></html>`

  test('a kept permanent inside an outgoing portal keeps its own outlet', async () => {
    load(hostedPlayer(
      '<div bf-s="Host_a">host</div>',
      '<p>B</p>',
      '<div id="hostout" bf-po="Host_a"><div data-bf-permanent="player" bf-s="Player_a">player</div></div>' +
        '<div id="playerout" bf-po="Player_a">player panel</div>',
    ))
    const player = document.querySelector('[data-bf-permanent="player"]')
    const playerOut = document.getElementById('playerout')
    await go(hostedPlayer(
      '<p>A2</p>',
      '<p>B2</p><div data-bf-permanent="player" bf-s="Player_b">player</div>',
      '<div id="newout" bf-po="Player_b">fresh panel</div>',
    ))

    expect(document.querySelector('[data-bf-permanent="player"]')).toBe(player)
    expect(document.querySelector('[bf-region="b:0"]')?.contains(player)).toBe(true)
    expect(document.getElementById('playerout')).toBe(playerOut)
    expect(portalIds()).toEqual(['playerout'])
    for (const out of disposed) {
      expect(out.contains(playerOut)).toBe(false)
      expect(out.contains(player)).toBe(false)
    }
  })

  test('a region in the surviving outlet of such a kept permanent is still swapped on its own', async () => {
    load(hostedPlayer(
      '<div bf-s="Host_a">host</div>',
      '<p>B</p>',
      '<div id="hostout" bf-po="Host_a"><div data-bf-permanent="player" bf-s="Player_a">player</div></div>' +
        '<div id="playerout" bf-po="Player_a"><div bf-region="pout:0"><p class="pout">X</p></div></div>',
    ))
    const playerOut = document.getElementById('playerout')
    await go(hostedPlayer(
      '<p>A2</p>',
      '<p>B2</p><div data-bf-permanent="player" bf-s="Player_b">player</div>',
      '<div id="newout" bf-po="Player_b"><div bf-region="pout:0"><p class="pout">Y</p></div></div>',
    ))

    expect(document.getElementById('playerout')).toBe(playerOut)
    expect(Array.from(document.querySelectorAll('.pout'), el => el.textContent)).toEqual(['Y'])
    expect(portalIds()).toEqual(['playerout'])
  })

  test('a portaled child component is owned through its host (bf-h)', async () => {
    // A compiled portaled child stamps its own id in bf-po and its host in bf-h.
    load(page('<div bf-s="Page_a">A</div>', '<div id="pa" bf-s="Panel_a" bf-po="Panel_a" bf-h="Page_a">panel A</div>'))
    await go(page('<div bf-s="Page_b">B</div>', '<div id="pb" bf-s="Panel_b" bf-po="Panel_b" bf-h="Page_b">panel B</div>'))

    expect(portalIds()).toEqual(['pb'])
  })

  test('a portal owned by the region element itself stays', async () => {
    // Only the region's children are replaced, so the scope the region element
    // carries stays, and so does its live portal.
    const withRegionScope = (scope: string, child: string, outlet: string) =>
      `<!doctype html><html><head><title>p</title></head><body><main bf-region bf-s="${scope}">${child}</main>${outlet}</body></html>`
    load(withRegionScope('Region_live', '<div bf-s="Dialog_a">A</div>',
      '<div id="live" bf-po="Region_live">region panel</div><div id="pa" bf-po="Dialog_a">panel A</div>'))
    await go(withRegionScope('Region_new', '<div bf-s="Dialog_b">B</div>',
      '<div id="fresh" bf-po="Region_new">region panel</div><div id="pb" bf-po="Dialog_b">panel B</div>'))

    expect(portalIds()).toEqual(['live', 'pb'])
  })
})

describe('@barefootjs/router — portals in the region diff', () => {
  const named = (scope: string, panel: string) =>
    `<!doctype html><html><head><title>p</title></head><body><div bf-region="r:0"><button bf-s="${scope}">open</button></div><div id="panel" bf-pi="bf-portal-1" bf-po="${scope}">${panel}</div></body></html>`

  test('a change only in a portal swaps the region that owns it', async () => {
    load(named('Dlg_a', 'panel A'))
    await go(named('Dlg_b', 'panel B'))

    expect(document.getElementById('panel')?.textContent).toBe('panel B')
    expect(document.querySelectorAll('[bf-po]')).toHaveLength(1)
  })

  test('a portal that differs only in its ids leaves the region mounted', async () => {
    load(named('Dlg_a', 'same panel'))
    const button = document.querySelector('button')
    await go(named('Dlg_b', 'same panel').replace('bf-portal-1', 'bf-portal-7'))

    expect(document.querySelector('button')).toBe(button)
    expect(disposed).toHaveLength(0)
  })

  // The inner region, rendered inside the outer region's portal, owns a
  // portal of its own (`.sub`).
  const regionInPortal = (scope: string, trigger: string, inner: string) =>
    `<!doctype html><html><head><title>p</title></head><body><div bf-region="outer:0"><button bf-s="${scope}">${trigger}</button></div><div class="panel" bf-po="${scope}"><div bf-region="inner:0"><p class="inner" bf-s="In_${scope}">${inner}</p></div></div><div class="sub" bf-po="In_${scope}">sub ${inner}</div></body></html>`

  test('a change only inside a region rendered in a portal swaps that region alone', async () => {
    load(regionInPortal('Dlg_a', 'open', 'inner A'))
    const button = document.querySelector('button')
    await go(regionInPortal('Dlg_b', 'open', 'inner B'))

    expect(document.querySelectorAll('.panel')).toHaveLength(1)
    expect(document.querySelector('.inner')?.textContent).toBe('inner B')
    expect(Array.from(document.querySelectorAll('.sub'), el => el.textContent)).toEqual(['sub inner B'])
    expect(document.querySelector('button')).toBe(button) // the outer region stayed mounted
  })

  test('when both change, the outer swap carries the portal and its inner region once', async () => {
    load(regionInPortal('Dlg_a', 'open A', 'inner A'))
    await go(regionInPortal('Dlg_b', 'open B', 'inner B'))

    expect(document.querySelectorAll('.panel')).toHaveLength(1)
    expect(document.querySelectorAll('[bf-region="inner:0"]')).toHaveLength(1)
    expect(document.querySelector('.inner')?.textContent).toBe('inner B')
    expect(Array.from(document.querySelectorAll('.sub'), el => el.textContent)).toEqual(['sub inner B'])
    expect(document.querySelector('button')?.textContent).toBe('open B')
  })

  // The outer region's portal is owned by a permanent node that morph keeps,
  // so the outer swap leaves the live portal in place.
  const keptOwner = (scope: string, outer: string, inner: string) =>
    `<!doctype html><html><head><title>p</title></head><body><div bf-region="outer:0"><p class="outer">${outer}</p><div data-bf-permanent="player" bf-s="${scope}">player</div></div><div class="panel" bf-po="${scope}"><div bf-region="inner:0"><p class="inner">${inner}</p></div></div></body></html>`

  test('when both change and morph keeps the portal, the inner region is still swapped', async () => {
    load(keptOwner('Player_a', 'outer A', 'inner A'))
    const panel = document.querySelector('.panel')
    await go(keptOwner('Player_b', 'outer B', 'inner B'))

    expect(document.querySelector('.outer')?.textContent).toBe('outer B')
    expect(document.querySelector('.panel')).toBe(panel) // the live portal kept its identity
    expect(document.querySelectorAll('.panel')).toHaveLength(1)
    expect(document.querySelector('.inner')?.textContent).toBe('inner B')
  })

  // The inner region element itself carries a scope that owns a second portal.
  const scopedInner = (second: string) =>
    `<!doctype html><html><head><title>p</title></head><body><div bf-region="outer:0"><button bf-s="Dlg_a">open</button></div><div class="panel" bf-po="Dlg_a"><div bf-region="inner:0" bf-s="Panel_a"><p class="inner">inner</p></div></div><div class="second" bf-po="Panel_a">${second}</div></body></html>`

  test('a change only in a portal owned by a region element inside a portal swaps the enclosing region', async () => {
    load(scopedInner('second A'))
    await go(scopedInner('second B'))

    expect(Array.from(document.querySelectorAll('.second'), el => el.textContent)).toEqual(['second B'])
    expect(document.querySelectorAll('.panel')).toHaveLength(1)
  })

  test('a change only in a portal owned by a nested region element swaps the enclosing region', async () => {
    const scopedNested = (second: string) =>
      `<!doctype html><html><head><title>p</title></head><body><div bf-region="outer:0"><div bf-region="inner:0" bf-s="Nest_a"><p>inner</p></div></div><div class="second" bf-po="Nest_a">${second}</div></body></html>`
    load(scopedNested('second A'))
    await go(scopedNested('second B'))

    expect(Array.from(document.querySelectorAll('.second'), el => el.textContent)).toEqual(['second B'])
  })

  test('a region inside a kept permanent wrapper is still swapped when its enclosing region swaps', async () => {
    // The nested scoped region's outlet changes, so the enclosing region swaps;
    // morph carries the permanent wrapper forward live, so the region inside it
    // needs its own swap.
    const wrapped = (out: string, inner: string) =>
      `<!doctype html><html><head><title>p</title></head><body><div bf-region="outer:0"><div bf-region="nest:0" bf-s="Nest_a"><p>nest</p></div><div data-bf-permanent="wrap"><div bf-region="inner:0"><p class="inner">${inner}</p></div></div></div><div class="out" bf-po="Nest_a">${out}</div></body></html>`
    load(wrapped('out A', 'inner A'))
    const wrap = document.querySelector('[data-bf-permanent="wrap"]')
    await go(wrapped('out B', 'inner B'))

    expect(Array.from(document.querySelectorAll('.out'), el => el.textContent)).toEqual(['out B'])
    expect(document.querySelector('.inner')?.textContent).toBe('inner B')
    expect(document.querySelector('[data-bf-permanent="wrap"]')).toBe(wrap)
  })

  test('rehydrate visits each node once when a region inside a kept permanent wrapper swaps with its enclosing region', async () => {
    // The enclosing region and the region inside the permanent wrapper are both
    // committed; a custom rehydrate that scans each root must not see the inner
    // region's nodes twice.
    const wrapped = (out: string, inner: string) =>
      `<!doctype html><html><head><title>p</title></head><body><div bf-region="outer:0"><div bf-region="nest:0" bf-s="Nest_a"><p>nest</p></div><div data-bf-permanent="wrap"><div bf-region="inner:0"><p class="inner">${inner}</p></div></div></div><div class="out" bf-po="Nest_a">${out}</div></body></html>`
    load(wrapped('out A', 'inner A'))
    serve(wrapped('out B', 'inner B'))
    const roots: Element[] = []
    router = startRouter({ rehydrate: (root: Element) => { roots.push(root) }, dispose: () => {} })
    await navigate('/b')
    await flush()

    expect(document.querySelector('.inner')?.textContent).toBe('inner B')
    expect(roots.map(root => root.getAttribute('bf-region'))).toEqual(['outer:0'])
    const visited = roots.flatMap(root => [root, ...Array.from(root.querySelectorAll('*'))])
    expect(new Set(visited).size).toBe(visited.length)
    expect(visited.includes(document.querySelector('.inner')!)).toBe(true)
  })

  test('a region nested deeper in a portal belongs to the region around it', async () => {
    // The portal holds a middle region, which holds a scoped deep region that
    // owns an outlet. The middle swap covers both changes; the outer region
    // that owns the portal stays mounted.
    const deep = (mid: string, out: string) =>
      `<!doctype html><html><head><title>p</title></head><body><div bf-region="outer:0"><button bf-s="Dlg_a">open</button></div><div class="panel" bf-po="Dlg_a"><div bf-region="mid:0"><p class="mid">${mid}</p><div bf-region="deep:0" bf-s="Deep_a"><p>deep</p></div></div></div><div class="out" bf-po="Deep_a">${out}</div></body></html>`
    load(deep('mid A', 'out A'))
    const button = document.querySelector('button')
    const panel = document.querySelector('.panel')
    await go(deep('mid B', 'out B'))

    expect(document.querySelector('button')).toBe(button)
    expect(document.querySelector('.panel')).toBe(panel)
    expect(document.querySelector('.mid')?.textContent).toBe('mid B')
    expect(Array.from(document.querySelectorAll('.out'), el => el.textContent)).toEqual(['out B'])
  })

  test('the region diff predicts kept permanent nodes by morph\'s own rules', async () => {
    // The portal's owner is permanent, but in the incoming page its
    // placeholder sits inside another permanent wrapper. Morph keeps the live
    // wrapper and discards that placeholder, so the owner is not kept: the
    // outer swap replaces the portal, and the inner region inside it must not
    // be swapped again.
    load(`<!doctype html><html><head><title>p</title></head><body><div bf-region="outer:0"><p class="outer">outer A</p><div data-bf-permanent="wrap">wrap</div><div data-bf-permanent="owner" bf-s="Own_live">owner</div></div><div class="panel" bf-po="Own_live"><div bf-region="inner:0"><p class="inner" bf-s="In_a">inner A</p></div></div><div class="sub" bf-po="In_a">sub A</div></body></html>`)
    await go(`<!doctype html><html><head><title>p</title></head><body><div bf-region="outer:0"><p class="outer">outer B</p><div data-bf-permanent="wrap">wrap<div data-bf-permanent="owner" bf-s="Own_new">owner</div></div><span bf-s="Fresh_b">fresh</span></div><div class="panel" bf-po="Fresh_b"><div bf-region="inner:0"><p class="inner" bf-s="In_b">inner B</p></div></div><div class="sub" bf-po="In_b">sub B</div></body></html>`)

    expect(document.querySelector('.outer')?.textContent).toBe('outer B')
    expect(document.querySelectorAll('.panel')).toHaveLength(1)
    expect(document.querySelector('.inner')?.textContent).toBe('inner B')
    expect(Array.from(document.querySelectorAll('.sub'), el => el.textContent)).toEqual(['sub B'])
  })
})

