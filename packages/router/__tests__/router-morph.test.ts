/**
 * @barefootjs/router v1 — `data-bf-permanent` persistence across a region swap.
 *
 * A marked element's LIVE node (and its state) survives a navigation instead of
 * being disposed and recreated; everything else swaps as usual.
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
let fetchCalls = 0

const flush = (ms = 10) => new Promise((r) => setTimeout(r, ms))

function page(body: string, title = 'p'): string {
  return `<!doctype html><html><head><title>${title}</title></head><body><header>shell</header><main bf-region>${body}</main></body></html>`
}

function setURL(url: string): void {
  const happy = (globalThis as unknown as { happyDOM?: { setURL?: (u: string) => void } }).happyDOM
  if (happy?.setURL) happy.setURL(url)
  else window.history.replaceState(window.history.state, '', url)
}

function mockFetch(htmlFor: (url: string) => string | null): void {
  fetchCalls = 0
  ;(globalThis as unknown as { fetch: typeof fetch }).fetch = (async (input: RequestInfo | URL) => {
    fetchCalls++
    const html = htmlFor(String(input))
    if (html === null) return { ok: false, status: 404, redirected: false, url: String(input), text: async () => '' } as unknown as Response
    return { ok: true, status: 200, redirected: false, url: String(input), text: async () => html } as unknown as Response
  }) as typeof fetch
}

function region(): Element {
  return document.querySelector('[bf-region]') as Element
}

beforeEach(() => {
  setURL('https://example.test/a')
  document.body.innerHTML = `<header>shell</header>
    <main bf-region>
      <p id="content">page A</p>
      <div data-bf-permanent="player" id="player">player</div>
    </main>`
  ;(window as unknown as { __bf_dispose_within?: (r: Element) => void }).__bf_dispose_within = () => {}
})

afterEach(() => {
  router?.stop()
  router = null
  delete (window as unknown as Record<string, unknown>).__bf_dispose_within
})

describe('@barefootjs/router v1 — data-bf-permanent', () => {
  test('a permanent element keeps its live node (and state) across a swap', async () => {
    // Tag the live node + give it some live state.
    const live = document.getElementById('player') as HTMLElement & { __state?: string }
    live.__state = 'playing'
    mockFetch(() =>
      page('<p id="content">page B</p><div data-bf-permanent="player" id="player">player</div>', 'B'),
    )
    router = startRouter({ rehydrate: () => {}, dispose: () => {} })

    await navigate('/b')
    await flush()

    // Non-permanent content swapped.
    expect(document.getElementById('content')?.textContent).toBe('page B')
    // The permanent node is the SAME live instance, state intact.
    const after = document.getElementById('player') as HTMLElement & { __state?: string }
    expect(after).toBe(live)
    expect(after.__state).toBe('playing')
  })

  test('a non-permanent element is replaced (fresh node)', async () => {
    const oldContent = document.getElementById('content') as HTMLElement & { __old?: boolean }
    oldContent.__old = true
    mockFetch(() =>
      page('<p id="content">page B</p><div data-bf-permanent="player" id="player">player</div>'),
    )
    router = startRouter({ rehydrate: () => {}, dispose: () => {} })
    await navigate('/b')
    await flush()
    const newContent = document.getElementById('content') as HTMLElement & { __old?: boolean }
    expect(newContent.__old).toBeUndefined() // it's a fresh node
  })

  test('matches by data-bf-permanent key, falling back to id', async () => {
    // Incoming marks the node with a value-less `data-bf-permanent` + an `id`,
    // so `permanentKey()` falls back to the `id` to match the live node (whose
    // key comes from its `data-bf-permanent="player"` value — both resolve to
    // "player").
    const live = document.getElementById('player') as HTMLElement & { __keep?: number }
    live.__keep = 7
    mockFetch(() =>
      page('<p id="content">B</p><div data-bf-permanent id="player">player</div>'),
    )
    router = startRouter({ rehydrate: () => {}, dispose: () => {} })
    await navigate('/b')
    await flush()
    expect((document.getElementById('player') as { __keep?: number }).__keep).toBe(7)
  })

  test('nested permanents: inner stays inside its preserved outer (not yanked out)', async () => {
    document.body.innerHTML = `<header>shell</header>
      <main bf-region>
        <div data-bf-permanent="outer" id="outer"><span data-bf-permanent="inner" id="inner">inner</span></div>
      </main>`
    const outer = document.getElementById('outer') as HTMLElement & { __k?: string }
    const inner = document.getElementById('inner') as HTMLElement & { __k?: string }
    outer.__k = 'O'
    inner.__k = 'I'
    mockFetch(() =>
      page('<div data-bf-permanent="outer" id="outer"><span data-bf-permanent="inner" id="inner">inner</span></div>'),
    )
    router = startRouter({ rehydrate: () => {}, dispose: () => {} })
    await navigate('/b')
    await flush()

    const outerAfter = document.getElementById('outer') as HTMLElement & { __k?: string }
    const innerAfter = document.getElementById('inner') as HTMLElement & { __k?: string }
    // Both live nodes preserved (same instances, state intact)…
    expect(outerAfter).toBe(outer)
    expect(outerAfter.__k).toBe('O')
    expect(innerAfter).toBe(inner)
    expect(innerAfter.__k).toBe('I')
    // …and the inner is STILL inside the outer (not detached), with no duplicate.
    expect(outerAfter.contains(innerAfter)).toBe(true)
    expect(document.querySelectorAll('#inner').length).toBe(1)
  })

  test('a navigation superseded during dispose does not orphan the permanent node', async () => {
    // Exercises the last-wins window: the swap is synchronous and dispose runs
    // after it, so a permanent node is never detached across the dispose await.
    const live = document.getElementById('player') as HTMLElement & { __keep?: number }
    live.__keep = 9
    let releaseDispose: () => void = () => {}
    const gate = new Promise<void>((r) => {
      releaseDispose = r
    })
    let disposeCalls = 0
    mockFetch(() =>
      page('<p id="content">swapped</p><div data-bf-permanent="player" id="player">player</div>'),
    )
    router = startRouter({
      rehydrate: () => {},
      dispose: async () => {
        // The first navigation's dispose hangs, parking it across an await.
        if (++disposeCalls === 1) await gate
      },
    })

    const navA = navigate('/a')
    await flush(5) // let A reach (and park in) dispose, after it has swapped
    const navB = navigate('/b') // supersedes A while A is parked in dispose
    releaseDispose() // let A resume — it should bail on the abort check
    await Promise.all([navA, navB])
    await flush()

    const after = document.getElementById('player') as HTMLElement & { __keep?: number }
    // Same live node, state intact, still under the region — never orphaned.
    expect(after).toBe(live)
    expect(after.__keep).toBe(9)
    expect(region().contains(after)).toBe(true)
  })

  test('a permanent node absent from the new page is not preserved (removed)', async () => {
    const live = document.getElementById('player') as HTMLElement & { __state?: string }
    live.__state = 'x'
    mockFetch(() => page('<p id="content">page B, no player</p>')) // no permanent node
    router = startRouter({ rehydrate: () => {}, dispose: () => {} })
    await navigate('/b')
    await flush()
    expect(document.getElementById('player')).toBeNull()
  })

  test('morph: false falls back to a plain swap (permanent node replaced)', async () => {
    const live = document.getElementById('player') as HTMLElement & { __state?: string }
    live.__state = 'playing'
    mockFetch(() =>
      page('<p id="content">B</p><div data-bf-permanent="player" id="player">player</div>'),
    )
    router = startRouter({ rehydrate: () => {}, dispose: () => {}, morph: false })
    await navigate('/b')
    await flush()
    // Replaced: fresh node, no preserved state.
    expect((document.getElementById('player') as { __state?: string }).__state).toBeUndefined()
  })

  test('dispose is not called on a preserved permanent node', async () => {
    const disposed: Element[] = []
    // Custom dispose records what it would tear down; the region root is passed,
    // but the permanent node must already have been moved out of it.
    mockFetch(() =>
      page('<p id="content">B</p><div data-bf-permanent="player" id="player">player</div>'),
    )
    router = startRouter({
      rehydrate: () => {},
      dispose: (regionEl) => {
        // At dispose time the permanent node should no longer be inside the region.
        if (regionEl.querySelector('[data-bf-permanent]')) disposed.push(regionEl)
      },
    })
    await navigate('/b')
    await flush()
    expect(disposed.length).toBe(0)
  })
})

describe('@barefootjs/router — data-bf-permanent matched document-wide across regions', () => {
  function twoRegions(a: string, b: string): string {
    return `<div bf-region="r:0" id="ra">${a}</div><div bf-region="r:1" id="rb">${b}</div>`
  }

  test('a nested permanent moves out of its kept outer into another region, without a duplicate', async () => {
    document.body.innerHTML = twoRegions(
      '<div data-bf-permanent="panel" id="panel"><span data-bf-permanent="counter">1</span></div><p>a</p>',
      '<p>b</p>',
    )
    const panel = document.getElementById('panel') as Element
    const counter = document.querySelector('[data-bf-permanent="counter"]') as HTMLElement & { __k?: string }
    counter.__k = 'live'
    mockFetch(() =>
      `<!doctype html><html><head><title>p</title></head><body>${twoRegions(
        '<div data-bf-permanent="panel" id="panel"></div><p>a2</p>',
        '<span data-bf-permanent="counter">0</span><p>b2</p>',
      )}</body></html>`,
    )
    const disposed: Element[] = []
    router = startRouter({ rehydrate: () => {}, dispose: (el) => void disposed.push(el) })
    await navigate('/b')
    await flush()

    // Both regions swapped…
    expect(document.getElementById('ra')?.textContent).toContain('a2')
    expect(document.getElementById('rb')?.textContent).toContain('b2')
    // …P is still the same live node, in region A…
    expect(document.getElementById('panel')).toBe(panel)
    expect(document.getElementById('ra')?.contains(panel)).toBe(true)
    // …and the one live counter left P for region B, state intact.
    const counters = document.querySelectorAll('[data-bf-permanent="counter"]')
    expect(counters.length).toBe(1)
    expect(counters[0]).toBe(counter)
    expect(counter.__k).toBe('live')
    expect(counter.textContent).toBe('1')
    expect(document.getElementById('rb')?.contains(counter)).toBe(true)
    expect(panel.contains(counter)).toBe(false)
    // Neither kept node is in what was disposed.
    for (const out of disposed) {
      expect(out.contains(panel)).toBe(false)
      expect(out.contains(counter)).toBe(false)
    }
  })

  test('a permanent moved from region A to region B keeps its live node', async () => {
    document.body.innerHTML = twoRegions('<div data-bf-permanent="player" id="player">live</div><p>a</p>', '<p>b</p>')
    const player = document.getElementById('player') as HTMLElement & { __k?: string }
    player.__k = 'live'
    mockFetch(() =>
      `<!doctype html><html><head><title>p</title></head><body>${twoRegions(
        '<p>a2</p>',
        '<p>b2</p><div data-bf-permanent="player" id="player">fresh</div>',
      )}</body></html>`,
    )
    const disposed: Element[] = []
    router = startRouter({ rehydrate: () => {}, dispose: (el) => void disposed.push(el) })
    await navigate('/b')
    await flush()

    expect(document.getElementById('player')).toBe(player)
    expect(player.__k).toBe('live')
    expect(player.textContent).toBe('live')
    expect(document.getElementById('rb')?.contains(player)).toBe(true)
    expect(document.getElementById('ra')?.contains(player)).toBe(false)
    expect(document.querySelectorAll('#player').length).toBe(1)
    for (const out of disposed) expect(out.contains(player)).toBe(false)
  })

  test('two permanents that wrap each other\'s destination region: the cycle is broken, both regions swap', async () => {
    // Live P wraps region A and Q wraps region B; the incoming page puts Q in A
    // and P in B. Each move alone is legal, but both together would put P
    // inside itself. The pair matched last (P → B) is dropped: its placeholder
    // renders fresh, Q moves into A, and no swap throws midway.
    document.body.innerHTML =
      '<div data-bf-permanent="p" id="P"><div bf-region="r:0" id="ra"><p>a</p></div></div>' +
      '<div data-bf-permanent="q" id="Q"><div bf-region="r:1" id="rb"><p>b</p></div></div>'
    const p = document.getElementById('P') as Element
    const q = document.getElementById('Q') as Element
    mockFetch(() =>
      `<!doctype html><html><head><title>p</title></head><body>${twoRegions(
        '<p>a2</p><div data-bf-permanent="q">fresh q</div>',
        '<p>b2</p><div data-bf-permanent="p">fresh p</div>',
      )}</body></html>`,
    )
    router = startRouter({ rehydrate: () => {}, dispose: () => {} })
    await navigate('/b')
    await flush()

    const ra = document.getElementById('ra') as Element
    const rb = document.getElementById('rb') as Element
    expect(ra.textContent).toContain('a2')
    expect(rb.textContent).toContain('b2')
    // Q moved into A (inside P), keeping its live node; P stays where it was.
    expect(ra.contains(q)).toBe(true)
    expect(p.contains(ra)).toBe(true)
    expect(document.contains(p)).toBe(true)
    // P's placeholder in B rendered fresh. The live P still wraps A, so this is
    // the one case where a key ends up with two nodes: the live P and the
    // fresh copy in B (both Q nodes are one: the live Q, moved into A).
    expect(rb.querySelector('[data-bf-permanent="p"]')?.textContent).toBe('fresh p')
    const ps = Array.from(document.querySelectorAll('[data-bf-permanent="p"]'))
    expect(ps.length).toBe(2)
    expect(ps[0]).toBe(p)
    expect(ps[1]).not.toBe(p)
    expect(document.querySelectorAll('[data-bf-permanent="q"]').length).toBe(1)
  })

  test('an acyclic plan commits whatever the swap order (a region carried by a later move)', async () => {
    // P ⊃ Q ⊃ region A, X ⊃ region B, region C outside both. The incoming page
    // matches A ← X, B ← P, C ← Q. Swapping A then B region by region would put
    // B inside P (through X in A, inside Q, inside P) and then try to move P
    // into B. Built in two phases, every live node leaves first, so the result
    // is C ⊃ Q ⊃ A ⊃ X ⊃ B ⊃ P.
    document.body.innerHTML =
      '<div data-bf-permanent="p" id="P"><div data-bf-permanent="q" id="Q">' +
      '<div bf-region="r:0" id="ra"><p>a</p></div></div></div>' +
      '<div data-bf-permanent="x" id="X"><div bf-region="r:1" id="rb"><p>b</p></div></div>' +
      '<div bf-region="r:2" id="rc"><p>c</p></div>'
    const [p, q, x] = ['P', 'Q', 'X'].map((id) => document.getElementById(id) as Element)
    const [ra, rb, rc] = ['ra', 'rb', 'rc'].map((id) => document.getElementById(id) as Element)
    mockFetch(() =>
      '<!doctype html><html><head><title>p</title></head><body>' +
      '<div bf-region="r:0" id="ra"><p>a2</p><div data-bf-permanent="x">fresh x</div></div>' +
      '<div bf-region="r:1" id="rb"><p>b2</p><div data-bf-permanent="p">fresh p</div></div>' +
      '<div bf-region="r:2" id="rc"><p>c2</p><div data-bf-permanent="q">fresh q</div></div>' +
      '</body></html>',
    )
    router = startRouter({ rehydrate: () => {}, dispose: () => {} })
    await navigate('/b')
    await flush()

    // Every region swapped (same region elements, new content)…
    expect(ra.firstElementChild?.textContent).toBe('a2')
    expect(rb.firstElementChild?.textContent).toBe('b2')
    expect(rc.firstElementChild?.textContent).toBe('c2')
    // …every live node kept, one per key, nested as the incoming page says.
    for (const key of ['p', 'q', 'x']) {
      expect(document.querySelectorAll(`[data-bf-permanent="${key}"]`).length).toBe(1)
    }
    expect(document.body.contains(rc)).toBe(true)
    expect(q.parentElement).toBe(rc)
    expect(ra.parentElement).toBe(q)
    expect(x.parentElement).toBe(ra)
    expect(rb.parentElement).toBe(x)
    expect(p.parentElement).toBe(rb)
    expect(p.textContent).not.toContain('fresh')
  })
})
