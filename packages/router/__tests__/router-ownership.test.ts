/**
 * Ownership across units, end to end (spec/scope-ids.md "Ownership across
 * units", spec/router.md): server markup from the Hono reference adapter,
 * client JS from the compiler, the real client runtime, and the router swapping
 * regions between pages.
 *
 * A child that renders in another unit than its host (a `<Region>`, a
 * `data-bf-permanent` node) is an independent root: no host link, its own
 * props, initialized by the hydration walk when the swap inserts it. So a
 * host that is replaced cannot take its child with it, and a host that stays
 * cannot be asked to initialize content it never rendered.
 */

import { describe, test, expect, beforeAll, beforeEach, afterEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { bodyOf, loadClient, renderPage, RUNTIME_PATH } from './ownership-site'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register({ url: 'https://example.test/a' })
  if (typeof window.scrollTo !== 'function') {
    ;(window as unknown as { scrollTo: () => void }).scrollTo = () => {}
  }
})

const { startRouter, navigate } = await import('../src/index.ts')
const { rehydrateAll, rehydrateScope, disposeScope, flushHydration } = await import(RUNTIME_PATH)
const { permanentRootsOf } = await import('../../client/src/runtime/permanent.ts')

const SOURCE = `'use client'
import { createSignal, createContext, provideContext, useContext, onMount, onCleanup, Region } from '@barefootjs/client'

const Theme = createContext<() => string>(() => 'light')

// The interactive layout every page wraps: it stays for the life of the document.
export function Layout(props: { children?: unknown }) {
  const [name, setName] = createSignal('light')
  provideContext(Theme, name)
  return (
    <div className="layout">
      <button className="theme" onClick={() => setName(name() === 'light' ? 'dark' : 'light')}>{name()}</button>
      <Region id="main">{props.children}</Region>
    </div>
  )
}

// Reads the layout's context in a region.
export function Reader(props: { label: string }) {
  const theme = useContext(Theme)
  return <p className="reader">{props.label}:{theme()}</p>
}

// A permanent node whose key is its prop: the router keeps its live node, with its state, by key.
export function Player(props: { track: string }) {
  const [n, setN] = createSignal(0)
  onMount(() => {
    globalThis.__log.push('init:' + props.track)
    onCleanup(() => globalThis.__log.push('cleanup:' + props.track))
  })
  return <div className="player" data-bf-permanent={props.track}><button className="np" onClick={() => setN(n() + 1)}>{n()}</button></div>
}

// A host in the region that is replaced by every page and renders a permanent node of its own.
export function Panel(props: { label: string }) {
  onMount(() => {
    onCleanup(() => globalThis.__log.push('panel-cleanup:' + props.label))
  })
  return <section className="panel"><h2>{props.label}</h2><Player track="song" /></section>
}

export function Counter() {
  const [n, setN] = createSignal(0)
  onMount(() => {
    globalThis.__log.push('init:counter')
    onCleanup(() => globalThis.__log.push('cleanup:counter'))
  })
  return <button className="count" onClick={() => setN(n() + 1)}>{n()}</button>
}

// A host in the region with a plain permanent element around an interactive child.
export function Dock(props: { label: string }) {
  onMount(() => {
    onCleanup(() => globalThis.__log.push('dock-cleanup:' + props.label))
  })
  return <section className="dock-host"><h2>{props.label}</h2><div className="dock" data-bf-permanent="dock"><Counter /></div></section>
}

// The shell's own interactive part, with a permanent node of its own.
export function Chrome() {
  const [n, setN] = createSignal(0)
  return <header className="chrome"><button className="chrome-btn" onClick={() => setN(n() + 1)}>{n()}</button><Player track="shelf" /></header>
}

// A permanent node the first hydration must adopt, not rebuild: its host renders it under a condition.
export function Gate() {
  const [visible] = createSignal(true)
  return <section className="gate">{visible() && <Player track="gate" />}</section>
}

// One component called twice under one condition, once hosted and once inside a permanent
// wrapper: the second is the independent root, and which call it belongs to is not a matter of order.
export function Pair() {
  const [visible] = createSignal(true)
  return <section className="pair">{visible() && <><Counter /><div className="held" data-bf-permanent="held"><Counter /></div></>}</section>
}
export function PairReversed() {
  const [visible] = createSignal(true)
  return <section className="pair">{visible() && <><div className="held" data-bf-permanent="held-reversed"><Counter /></div><Counter /></>}</section>
}

// Independent roots that are rows of a keyed loop under a condition: the rows share one call site
// and are told apart by their keys.
export function Playlist() {
  const [visible] = createSignal(true)
  const ids = ['one', 'two']
  return <section className="playlist">{visible() && <>{ids.map(id => <Player key={id} track={id} />)}</>}</section>
}

export function PageA() {
  return <div className="page"><Layout><Reader label="a" /></Layout></div>
}
export function PageB() {
  return <div className="page"><Layout><Reader label="b" /></Layout></div>
}
export function PageC() {
  return <div className="page"><Layout><Player track="song" /></Layout></div>
}
export function PageD() {
  return <div className="page"><Layout><Player track="song" /><Reader label="d" /></Layout></div>
}
export function PageE() {
  return <div className="page"><Layout><Panel label="e1" /></Layout></div>
}
export function PageF() {
  return <div className="page"><Layout><Panel label="e2" /></Layout></div>
}
export function PageG() {
  return <div className="page"><Layout><Dock label="g1" /></Layout></div>
}
export function PageH() {
  return <div className="page"><Layout><Dock label="g2" /></Layout></div>
}
export function PageI() {
  return <div className="page"><Gate /></div>
}
export function PageP() {
  return <div className="page"><Pair /></div>
}
export function PageQ() {
  return <div className="page"><PairReversed /></div>
}
export function PageR() {
  return <div className="page"><Playlist /></div>
}
export function PageM() {
  return <div className="page"><Chrome /><Layout><Reader label="m" /></Layout></div>
}
export function PageN() {
  return <div className="page"><Chrome /><Layout><Player track="shelf" /><Reader label="n" /></Layout></div>
}
export function PageO() {
  return <div className="page"><Chrome /><Layout><Reader label="o" /></Layout></div>
}
`

let router: { stop(): void } | null = null
let docs: Record<string, string> = {}
const flush = (ms = 20) => new Promise(r => setTimeout(r, ms))

function setURL(url: string): void {
  const happy = (globalThis as unknown as { happyDOM?: { setURL?: (u: string) => void } }).happyDOM
  if (happy?.setURL) happy.setURL(url)
  else window.history.replaceState(window.history.state, '', url)
}

function mockFetch(): void {
  ;(globalThis as unknown as { fetch: typeof fetch }).fetch = (async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'https://example.test').pathname
    const html = docs[path]
    if (html === undefined) return { ok: false, status: 404, redirected: false, url: String(input), text: async () => '' } as unknown as Response
    return { ok: true, status: 200, redirected: false, url: String(input), text: async () => html } as unknown as Response
  }) as typeof fetch
}

/** Show `path` as the server rendered it and bring its islands up. `beforeHydrate` sees the server's DOM. */
function open(path: string, beforeHydrate: () => void = () => {}): void {
  setURL(`https://example.test${path}`)
  document.body.innerHTML = bodyOf(docs[path])
  beforeHydrate()
  rehydrateAll()
  flushHydration()
  router = startRouter({
    prefetch: false,
    rehydrate: region => rehydrateScope(region),
    dispose: region => disposeScope(region),
  })
}

const click = (selector: string): void => {
  const el = document.querySelector(selector)
  if (!el) throw new Error(`no element for ${selector}`)
  el.dispatchEvent(new window.Event('click', { bubbles: true }))
}
const text = (selector: string): string | undefined => document.querySelector(selector)?.textContent ?? undefined

beforeAll(async () => {
  await loadClient(SOURCE, 'Ownership')
  docs = {
    '/a': await renderPage(SOURCE, 'PageA', 'a'),
    '/b': await renderPage(SOURCE, 'PageB', 'b'),
    '/c': await renderPage(SOURCE, 'PageC', 'c'),
    '/d': await renderPage(SOURCE, 'PageD', 'd'),
    '/e': await renderPage(SOURCE, 'PageE', 'e'),
    '/f': await renderPage(SOURCE, 'PageF', 'f'),
    '/g': await renderPage(SOURCE, 'PageG', 'g'),
    '/h': await renderPage(SOURCE, 'PageH', 'h'),
    '/i': await renderPage(SOURCE, 'PageI', 'i'),
    '/p': await renderPage(SOURCE, 'PageP', 'p'),
    '/q': await renderPage(SOURCE, 'PageQ', 'q'),
    '/r': await renderPage(SOURCE, 'PageR', 'r'),
    '/m': await renderPage(SOURCE, 'PageM', 'm'),
    '/n': await renderPage(SOURCE, 'PageN', 'n'),
    '/o': await renderPage(SOURCE, 'PageO', 'o'),
  }
  // One compile and fifteen renders of the same source: about 3 s on a developer machine, so
  // bun's 5 s hook default is a coin flip on a CI runner (the hook timed out twice on one PR).
}, 60_000)

beforeEach(() => {
  document.body.innerHTML = ''
  ;(globalThis as unknown as { __log: string[] }).__log = []
  mockFetch()
})

const log = (): string[] => (globalThis as unknown as { __log: string[] }).__log
const count = (entry: string): number => log().filter(e => e === entry).length

afterEach(() => {
  router?.stop()
  router = null
})

describe('a swapped-in region child', () => {
  test('a swapped-in region child reads context from the kept layout', async () => {
    open('/a')
    expect(text('.reader')).toBe('a:light')
    const layout = document.querySelector('.layout')!

    await navigate('/b')
    await flush()

    expect(document.querySelector('.layout')).toBe(layout)
    // The new child is an independent root: no host link, initialized by the swap.
    const reader = document.querySelector('.reader')!
    expect(reader.hasAttribute('bf-h')).toBe(false)
    expect(text('.reader')).toBe('b:light')
    // It reads the kept layout's provider, so a change there reaches it.
    click('.theme')
    expect(text('.reader')).toBe('b:dark')
  })
})

describe('permanent nodes in a swapped region', () => {
  test('a new permanent key in a swapped region initializes once and keeps state on reuse', async () => {
    open('/a')
    expect(count('init:song')).toBe(0)

    await navigate('/c')
    await flush()
    // The node arrives with the new content: no host link, initialized once by the swap.
    const player = document.querySelector('.player')!
    expect(player.hasAttribute('bf-h')).toBe(false)
    expect(count('init:song')).toBe(1)
    click('.np')
    expect(text('.np')).toBe('1')

    // The next page has the same key in the region: the live node is reused, not rebuilt.
    await navigate('/d')
    await flush()
    expect(document.querySelector('.player')).toBe(player)
    expect(text('.np')).toBe('1')
    expect(count('init:song')).toBe(1)
    expect(count('cleanup:song')).toBe(0)
    click('.np')
    expect(text('.np')).toBe('2')
  })

  test('same-region swap with a replaced host — the permanent child keeps local state and never calls the disposed host', async () => {
    open('/e')
    const player = document.querySelector('.player')!
    // The child is an independent root: no link to the host that renders it, a payload of its own.
    expect(player.hasAttribute('bf-h')).toBe(false)
    expect(player.getAttribute('bf-p')).toBe('{"track":"song"}')
    // It was initialized by the walk, not by a host: the detached-root machinery
    // (`permanent.ts`), which exists for a child some host initializes, never held it.
    expect(permanentRootsOf(player)).toEqual([])
    click('.np')
    expect(text('.np')).toBe('1')

    await navigate('/f')
    await flush()

    // The host was replaced and disposed once; the child moved into the new host and lives on.
    expect(text('h2')).toBe('e2')
    expect(document.querySelector('.player')).toBe(player)
    expect(count('panel-cleanup:e1')).toBe(1)
    expect(count('cleanup:song')).toBe(0)
    click('.np')
    expect(text('.np')).toBe('2')
    // Nothing the child does reaches the disposed host.
    expect(count('panel-cleanup:e1')).toBe(1)
    expect(count('init:song')).toBe(1)
  })

  test('a plain permanent wrapper with an interactive descendant and a replaced external host', async () => {
    open('/g')
    const dock = document.querySelector('.dock')!
    const counter = dock.querySelector('.count')!
    // The descendant is in the permanent node and its host is outside it: an independent root.
    expect(counter.hasAttribute('bf-h')).toBe(false)
    click('.count')
    expect(text('.count')).toBe('1')

    await navigate('/h')
    await flush()

    expect(text('h2')).toBe('g2')
    expect(document.querySelector('.dock')).toBe(dock)
    expect(document.querySelector('.count')).toBe(counter)
    expect(count('dock-cleanup:g1')).toBe(1)
    expect(count('cleanup:counter')).toBe(0)
    click('.count')
    expect(text('.count')).toBe('2')
    expect(count('init:counter')).toBe(1)
  })

  test('a shell permanent moved into a region then dropped — child cleanup runs, shell host stays active', async () => {
    open('/m')
    const shelf = document.querySelector('.chrome .player')!
    // Its host is the shell, outside the permanent node: an independent root.
    expect(shelf.hasAttribute('bf-h')).toBe(false)
    click('.chrome .np')
    expect(text('.chrome .np')).toBe('1')
    click('.chrome-btn')
    expect(text('.chrome-btn')).toBe('1')

    // The next page puts the same key in its region: the shell's live node moves into it.
    await navigate('/n')
    await flush()
    const moved = document.querySelector('[bf-region="main"] .player')
    expect(moved).toBe(shelf)
    expect(text('[bf-region="main"] .np')).toBe('1')
    expect(count('cleanup:shelf')).toBe(0)
    click('[bf-region="main"] .np')
    expect(text('[bf-region="main"] .np')).toBe('2')

    // The page after has none: the node is dropped with the region and its cleanup runs.
    await navigate('/o')
    await flush()
    expect(document.querySelector('.player')).toBeNull()
    expect(count('cleanup:shelf')).toBe(1)
    // The shell host was never part of the swap and keeps working.
    click('.chrome-btn')
    expect(text('.chrome-btn')).toBe('2')
    expect(count('init:shelf')).toBe(1)
  })
})

describe('the first hydration of an independent root', () => {
  test('a permanent child under a condition that holds on the server is adopted, not rebuilt', () => {
    let served: Element | null = null
    open('/i', () => {
      served = document.querySelector('.player')
      expect(served).not.toBeNull()
      expect(served!.hasAttribute('bf-h')).toBe(false)
    })

    const player = document.querySelector('.player')!
    expect(player).toBe(served)
    expect(player.hasAttribute('bf-h')).toBe(false)
    expect(permanentRootsOf(player)).toEqual([])
    expect(count('init:gate')).toBe(1)
    click('.np')
    expect(text('.np')).toBe('1')
  })

  // The same component twice under one condition: the call inside the permanent wrapper is the
  // independent root, wherever it stands among the calls. The server says which call it was
  // written at (`bf-call`), so the host's rebuild takes that node for that call and no other.
  test.each([
    ['the hosted call first', '/p'],
    ['the independent call first', '/q'],
  ])('%s: each call keeps its own node and its own ownership', (_, path) => {
    let served: Element | null = null
    open(path, () => {
      served = document.querySelector('.held .count')
      expect(served).not.toBeNull()
      expect(served!.hasAttribute('bf-h')).toBe(false)
      expect(document.querySelectorAll('.count[bf-h]').length).toBe(1)
    })

    const held = document.querySelector('.held .count')!
    expect(held).toBe(served)
    expect(held.hasAttribute('bf-h')).toBe(false)
    expect(document.querySelectorAll('.count[bf-h]').length).toBe(1)
    expect(document.querySelector('.held .count[bf-h]')).toBeNull()
    expect(count('init:counter')).toBe(2)
    click('.held .count')
    expect(text('.held .count')).toBe('1')
    expect(text('.pair > .count')).toBe('0')
  })

  test('rows of a keyed loop under a condition: each row keeps its own node, told apart by its key', () => {
    let served: Element[] = []
    open('/r', () => {
      served = Array.from(document.querySelectorAll('.player'))
      expect(served.length).toBe(2)
      for (const row of served) expect(row.hasAttribute('bf-h')).toBe(false)
    })

    const players = Array.from(document.querySelectorAll('.player'))
    expect(players.length).toBe(2)
    expect(players[0]).toBe(served[0])
    expect(players[1]).toBe(served[1])
    for (const row of players) expect(row.hasAttribute('bf-h')).toBe(false)
    expect(count('init:one')).toBe(1)
    expect(count('init:two')).toBe(1)
    click('.player[data-bf-permanent="two"] .np')
    expect(text('.player[data-bf-permanent="two"] .np')).toBe('1')
    expect(text('.player[data-bf-permanent="one"] .np')).toBe('0')
  })
})
