/** @jsxImportSource @barefootjs/hono/jsx */
/**
 * Scope ids minted by the Hono runtime (spec/scope-ids.md): what a render
 * emits is a function of the tree the page is written as, never of time,
 * settle order or the process the render ran in.
 *
 * The components here do what compiled output does: name themselves with
 * `bfScope`. The compiled-output side (loops, row paths, units) is covered
 * through the adapter at the end of the file.
 */

import { describe, expect, test } from 'bun:test'
import { Region } from '@barefootjs/client'
import { mintScopeId, unitTag } from '@barefootjs/shared'
import { Hono } from 'hono'
import { jsxRenderer } from 'hono/jsx-renderer'
import type { Child } from 'hono/jsx'
import { HonoAdapter } from '../adapter/index.ts'
import { BfAsync } from '../async'
import { Portal } from '../portal-ssr'
import { BfPortals } from '../portals'
import { renderToHtml, renderToStream } from '../render'
import { jsxs } from '@barefootjs/hono/jsx/jsx-runtime'
import { BfDomain, bfPermanentUnit, bfRegionUnit, bfRow, bfScope, BfUnit } from '../scope-ids'
import { renderHonoComponent } from '../test-render'

/** An interactive component: names itself from where it is rendered. */
const Counter = (): Child => {
  const scope = bfScope('Counter', {})
  return <button bf-s={scope.id}>0</button>
}

function named(name: string): () => Child {
  return () => <i bf-s={bfScope(name, {}).id} />
}

const bfIds = (html: string): string[] => [...html.matchAll(/bf-s="([^"]+)"/g)].map(m => m[1])

const delay = <T,>(ms: number, value: T): Promise<T> => new Promise(resolve => setTimeout(() => resolve(value), ms))

async function stream(node: unknown): Promise<string> {
  const reader = renderToStream(node).getReader()
  const decoder = new TextDecoder()
  let out = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out += decoder.decode(value)
  }
}

describe('a buffered render is a function of the tree', () => {
  const Row = named('Row')
  const Page = () => (
    <main>
      <Counter />
      <Counter />
      <ul>{['a', 'b', 'c'].map(k => <li key={k}><Row /></li>)}</ul>
      <Region id="nav:0"><Counter /><Row /></Region>
    </main>
  )

  test('the same input renders to identical HTML, twice and concurrently', async () => {
    const first = String(await renderToHtml(<Page />))
    expect(String(await renderToHtml(<Page />))).toBe(first)
    const [x, y] = await Promise.all([renderToHtml(<Page />), renderToHtml(<Page />)])
    expect(String(x)).toBe(first)
    expect(String(y)).toBe(first)
  })

  test('two renders share no used-set: each starts at k = 0', async () => {
    const one = bfIds(await renderToHtml(<Counter />))
    const two = bfIds(await renderToHtml(<Counter />))
    expect(one).toEqual(two)
    expect(one[0]).toMatch(/^Counter_[a-z0-9]{6}$/)
  })

  test('two roots of one name in one render get distinct ids', async () => {
    const ids = bfIds(await renderToHtml(<div><Counter /><Counter /></div>))
    expect(new Set(ids).size).toBe(2)
  })

  test('the same through a Hono request', async () => {
    const app = new Hono()
    app.use('*', jsxRenderer(({ children }) => <html><body>{children}</body></html>))
    app.get('/', c => c.render(<Page />))
    const a = await (await app.request('/')).text()
    const b = await (await app.request('/')).text()
    expect(b).toBe(a)
  })

  test('a component stringified outside every render entry has no used-set to keep ids unique, so its suffix is random', () => {
    const a = (<Counter />).toString()
    const b = (<Counter />).toString()
    expect(String(a)).toMatch(/bf-s="Counter_[a-z0-9]{6}"/)
    expect(String(a)).not.toBe(String(b))
  })
})

describe('call paths', () => {
  test('a root under hono/jsx directly has an empty path and still gets distinct, stable ids', async () => {
    const { jsx } = await import('hono/jsx')
    const tree = () => jsx('div', {}, jsx(Counter as never, {}), jsx(Counter as never, {}))
    const ids = bfIds(await renderToHtml(tree()))
    expect(new Set(ids).size).toBe(2)
    expect(bfIds(await renderToHtml(tree()))).toEqual(ids)
  })

  test('the same call written at two places in the tree gets two ids', async () => {
    const ids = bfIds(await renderToHtml(<div><section><Counter /></section><aside><Counter /></aside></div>))
    expect(new Set(ids).size).toBe(2)
  })

  test('what a component returns continues its call path: the second of two wrappers keeps its id when the first goes away', async () => {
    const Wrapper = () => <span><Counter /></span>
    const both = bfIds(await renderToHtml(<div><Wrapper /><Wrapper /></div>))
    expect(new Set(both).size).toBe(2)
    const second = bfIds(await renderToHtml(<div>{null}<Wrapper /></div>))
    expect(second).toEqual([both[1]])
  })

  test('the same through an async wrapper', async () => {
    const Slow = () => delay(1, <span><Counter /></span>)
    const both = bfIds(await renderToHtml(<div><Slow /><Slow /></div>))
    expect(new Set(both).size).toBe(2)
  })

  test('a second bundled copy of the runtime sees the call the first one tracks', async () => {
    // The package bundles its entry points separately: the JSX runtime and `bfScope`
    // can come from different copies of scope-ids.ts and still have to agree.
    const other = await import('../scope-ids.ts?second-copy') as typeof import('../scope-ids')
    expect(other.bfScope).not.toBe(bfScope)
    const Split = () => <b bf-s={other.bfScope('Counter', {}).id} />
    const withLeft = bfIds(await renderToHtml(<div><Counter /><Split /></div>))
    const noLeft = bfIds(await renderToHtml(<div>{null}<Split /></div>))
    const whole = bfIds(await renderToHtml(<div><Counter /><Counter /></div>))
    expect(noLeft).toEqual([withLeft[1]])
    expect(withLeft).toEqual(whole)
  })

  test('a layout places its children in a region: the page inside keeps its own position, and the shell is equal across pages', async () => {
    const Post = named('Post')
    const List = named('List')
    const Shell = named('Shell')
    const Layout = ({ children }: { children?: Child }) => (
      <html><body><Shell /><Region id="main" asChild><main>{children}</main></Region></body></html>
    )
    const post = await renderToHtml(<Layout><Post /></Layout>)
    const home = await renderToHtml(<Layout><List /></Layout>)
    expect(bfIds(post)).toContainEqual(expect.stringMatching(/^Post_[a-z0-9]{6}\.main$/))
    expect(bfIds(home)).toContainEqual(expect.stringMatching(/^List_[a-z0-9]{6}\.main$/))
    expect(bfIds(post).find(id => id.startsWith('Shell_'))).toBe(bfIds(home).find(id => id.startsWith('Shell_')))
    expect(post).not.toMatch(/Post_[a-z0-9]{6}_s0/)
  })
})

describe('units', () => {
  test('a hand-written <Region id="nav:0"> tags the roots inside it with the region', async () => {
    const html = await renderToHtml(<div><Counter /><Region id="nav:0"><Counter /></Region></div>)
    const [outside, inside] = bfIds(html)
    expect(outside).toMatch(/^Counter_[a-z0-9]{6}$/)
    expect(inside).toMatch(/^Counter_[a-z0-9]{6}\.nav-3a0$/)
  })

  test('a component under an element with data-bf-permanent gets the permanent tag', async () => {
    const html = await renderToHtml(<div><div data-bf-permanent="player"><Counter /></div><Counter /></div>)
    const [inside, outside] = bfIds(html)
    expect(inside).toMatch(/^Counter_[a-z0-9]{6}~player$/)
    expect(outside).toMatch(/^Counter_[a-z0-9]{6}$/)
  })

  test('a boolean marker is the text Hono emits, as the router reads it', () => {
    expect(bfPermanentUnit(false, 'player')).toEqual({ kind: 'permanent', key: 'false' })
    expect(bfPermanentUnit(true, 'player')).toEqual({ kind: 'permanent', key: 'true' })
  })

  test('a permanent key falls back to the id, and an empty key opens no unit', () => {
    expect(bfPermanentUnit('', 'audio')).toEqual({ kind: 'permanent', key: 'audio' })
    expect(bfPermanentUnit('', '')).toBeNull()
    expect(bfPermanentUnit(undefined, undefined)).toBeNull()
    expect(bfRegionUnit('a:0')).toEqual({ kind: 'region', id: 'a:0' })
  })

  test('an id received for another unit is not adopted: the instance mints its own in its unit', async () => {
    const Child = () => {
      const scope = bfScope('Child', { instance: 'Parent_aaaaaa_s0', unit: '', own: bfRegionUnit('r') })
      return <i bf-s={scope.id} />
    }
    const [id] = bfIds(await renderToHtml(<Child />))
    expect(id).toMatch(/^Child_[a-z0-9]{6}\.r$/)
    const Same = () => <i bf-s={bfScope('Same', { instance: 'Parent_aaaaaa_s0', unit: '' }).id} />
    expect(bfIds(await renderToHtml(<Same />))).toEqual(['Parent_aaaaaa_s0'])
  })

  test('BfUnit puts what it wraps in the unit', async () => {
    const html = await renderToHtml(<BfUnit unit={bfRegionUnit('x')}><Counter /></BfUnit>)
    expect(bfIds(html)[0]).toMatch(/\.x$/)
  })

  test('BfUnit and BfDomain never return a bare array when they pass children through (Hono < 4.13 cannot render one)', async () => {
    const children = [<i>a</i>, <b>b</b>]
    expect(Array.isArray(BfUnit({ unit: null, children }))).toBe(false)
    expect(Array.isArray(BfDomain({ children }))).toBe(false)
    expect(await renderToHtml(<BfUnit unit={null}>{children}</BfUnit>)).toBe('<i>a</i><b>b</b>')
    expect((await (<div><BfDomain>{children}</BfDomain></div>).toString())).toBe('<div><i>a</i><b>b</b></div>')
  })
})

describe('row paths', () => {
  test('a row path grows by one key per loop, so equal inner keys in two outer rows do not collide', () => {
    const used = new Set<string>()
    const a = mintScopeId(used, 'Cell', { kind: 'child', unit: { kind: 'document' }, parent: 'Grid_aaaaaa', row: bfRow(bfRow('', 'r1'), 'x'), async: [] })
    const b = mintScopeId(used, 'Cell', { kind: 'child', unit: { kind: 'document' }, parent: 'Grid_aaaaaa', row: bfRow(bfRow('', 'r2'), 'x'), async: [] })
    expect(a).not.toBe(b)
    expect(a).toMatch(/^Cell_[a-z0-9]{6}$/)
    expect(b).toMatch(/^Cell_[a-z0-9]{6}$/)
  })

  test('a key that is not a string or a number is stringified', () => {
    expect(bfRow('', true)).toBe(bfRow('', 'true'))
    expect(() => bfRow('', Number.NaN)).toThrow()
  })
})

describe('async domains', () => {
  const AsyncPart = (props: { ms: number; children?: Child }) =>
    delay(props.ms, <section>{props.children ?? <Counter />}</section>)

  test('two async siblings give identical HTML whichever settles first', async () => {
    const page = (a: number, b: number) => (
      <div><AsyncPart ms={a} /><AsyncPart ms={b} /><Counter /></div>
    )
    const aFirst = String(await renderToHtml(page(5, 40)))
    const bFirst = String(await renderToHtml(page(40, 5)))
    expect(bFirst).toBe(aFirst)
    expect(bfIds(aFirst)).toHaveLength(3)
  })

  test('the same nested: an async boundary inside an async boundary', async () => {
    const page = (outer: number, inner: number) => (
      <div>
        <AsyncPart ms={outer}><AsyncPart ms={inner}><Counter /></AsyncPart></AsyncPart>
        <AsyncPart ms={inner} />
      </div>
    )
    const one = await renderToHtml(page(5, 40))
    const two = await renderToHtml(page(40, 5))
    const three = await renderToHtml(page(5, 40))
    expect(bfIds(two)).toEqual(bfIds(one))
    expect(String(three)).toBe(String(one))
    expect(bfIds(one)[0]).toMatch(/:0:0$/)
  })

  test('each boundary is a domain of its own and its ids carry the tag', async () => {
    const ids = bfIds(await renderToHtml(<div><AsyncPart ms={1} /><AsyncPart ms={1} /></div>))
    expect(ids[0]).toMatch(/:0$/)
    expect(ids[1]).toMatch(/:1$/)
  })

  // Two instances minted at one position collide (the same hash); the occurrence rule
  // separates them within a domain, and a domain of its own starts again at k = 0.
  // (`Counter` at call paths [85888] and [352093] is that pair in scope-ids.json; a call
  // path now includes the wrapper calls around it, so the runtime test builds the
  // collision from one child position instead.)
  const SamePosition = () => <b bf-s={bfScope('Counter', { scope: 'Shell_aaaaaa', unit: '' }).id} />
  const Twice = () => <div><SamePosition /><SamePosition /></div>

  test('the colliding pair in one domain: the second advances k', async () => {
    const [first, second] = bfIds(await renderToHtml(<Twice />))
    expect(first).toMatch(/^Counter_[a-z0-9]{6}$/)
    expect(second).toMatch(/^Counter_[a-z0-9]{6}$/)
    expect(second).not.toBe(first)
  })

  test('the colliding pair in two async domains keeps k = 0 in both', async () => {
    const A = () => delay(1, <SamePosition />)
    const B = () => delay(1, <SamePosition />)
    const [inFirst, inSecond] = bfIds(await renderToHtml(<div><A /><B /></div>))
    const [plain] = bfIds(await renderToHtml(<SamePosition />))
    expect(inFirst).toBe(`${plain}:0`)
    expect(inSecond).toBe(`${plain}:1`)
  })

  test('BfAsync is a domain, and its retry mints in that domain again with k = 1, the same on every run', async () => {
    const attempts = { n: 0 }
    // Counter renders (and is minted) before this throws, so the retry mints it a second time.
    const Throws = () => {
      if (attempts.n++ === 0) throw delay(1, null)
      return <i />
    }
    const run = async () => {
      attempts.n = 0
      return bfIds(await stream(<BfAsync fallback={<p>wait</p>}><div><Counter /><Throws /></div></BfAsync>))
    }
    const first = await run()
    expect(await run()).toEqual(first)
    expect(first).toHaveLength(1)
    expect(first[0]).toMatch(/^Counter_[a-z0-9]{6}:0$/)
    // k = 1 is another hash base than the same tree rendered without a retry.
    const plain = bfIds(await stream(<BfAsync fallback={<p>wait</p>}><div><Counter /><i /></div></BfAsync>))
    expect(plain[0]).toMatch(/:0$/)
    expect(first[0]).not.toBe(plain[0])
  })
})

describe('portals', () => {
  test('ids inside captured portal content and bf-po are identical across renders and unique in the document', async () => {
    const page = () => (
      <main>
        <Counter />
        <Region id="dlg">
          <Portal scopeId="Dialog_aaaaaa"><Counter /></Portal>
        </Region>
        <Portal scopeId="Dialog_bbbbbb"><Counter /></Portal>
      </main>
    )
    const render = async () => {
      const app = new Hono()
      app.use('*', jsxRenderer(({ children }) => <html><body>{children}<BfPortals /></body></html>))
      app.get('/', c => c.render(page()))
      return (await app.request('/')).text()
    }
    const first = await render()
    expect(await render()).toBe(first)
    const ids = bfIds(first)
    expect(ids.length).toBeGreaterThanOrEqual(3)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.some(id => /\.dlg$/.test(id))).toBe(true)
  })
})

describe('render entries', () => {
  test('renderToHtml and renderToStream mint deterministically and share no state between calls', async () => {
    const page = () => <div><Counter /><Counter /></div>
    const buffered = bfIds(await renderToHtml(page()))
    expect(bfIds(await renderToHtml(page()))).toEqual(buffered)
    expect(bfIds(await stream(page()))).toEqual(buffered)
    expect(bfIds(await stream(page()))).toEqual(buffered)
  })
})

describe('compiled output', () => {
  const rowsSource = `'use client'
import { createSignal } from '@barefootjs/client'
function Item(props: { label: string }) {
  const [n, setN] = createSignal(0)
  return <li onClick={() => setN(n() + 1)}>{props.label}{n()}</li>
}
export function List(props: { rows: { id: string; label: string }[] }) {
  return <ul>{props.rows.map((r) => <Item key={r.id} label={r.label} />)}</ul>
}`

  const rowIds = async (rows: Array<{ id: string; label: string }>) =>
    bfIds(await renderHonoComponent({ source: rowsSource, adapter: new HonoAdapter(), componentName: 'List', props: { rows } }))
      .filter(id => id.startsWith('Item_'))

  test('loop rows mint from their key: same input, same ids; a reordered list moves ids with the keys', async () => {
    const rows = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }]
    const ids = await rowIds(rows)
    expect(await rowIds(rows)).toEqual(ids)
    expect(new Set(ids).size).toBe(3)
    expect(await rowIds([rows[2], rows[0], rows[1]])).toEqual([ids[2], ids[0], ids[1]])
  })

  test('duplicate loop keys advance k and still give distinct ids', async () => {
    const ids = await rowIds([{ id: 'a', label: 'A' }, { id: 'a', label: 'B' }])
    expect(new Set(ids).size).toBe(2)
  })

  test('nested loops with the same inner keys in two outer rows do not collide', async () => {
    const source = `'use client'
import { createSignal } from '@barefootjs/client'
function Cell(props: { label: string }) {
  const [n, setN] = createSignal(0)
  return <td onClick={() => setN(n() + 1)}>{props.label}{n()}</td>
}
export function Grid(props: { rows: { id: string; cells: string[] }[] }) {
  return <table>{props.rows.map((r) => <tr key={r.id}>{r.cells.map((c) => <Cell key={c} label={c} />)}</tr>)}</table>
}`
    const html = await renderHonoComponent({
      source, adapter: new HonoAdapter(), componentName: 'Grid',
      props: { rows: [{ id: 'r1', cells: ['x', 'y'] }, { id: 'r2', cells: ['x', 'y'] }] },
    })
    const cells = bfIds(html).filter(id => id.startsWith('Cell_'))
    expect(cells.length).toBe(4)
    expect(new Set(cells).size).toBe(4)
  })

  test('a non-interactive component in a loop takes the row\'s id, and its interactive child derives from it', async () => {
    const source = `'use client'
import { createSignal } from '@barefootjs/client'
function Leaf(props: { label: string }) {
  const [n, setN] = createSignal(0)
  return <b onClick={() => setN(n() + 1)}>{props.label}{n()}</b>
}
function Wrap(props: { label: string }) {
  return <span><Leaf label={props.label} /></span>
}
export function Page(props: { rows: { id: string }[] }) {
  return <div>{props.rows.map((r) => <Wrap key={r.id} label={r.id} />)}</div>
}`
    const run = async (ids: string[]) => bfIds(await renderHonoComponent({
      source, adapter: new HonoAdapter(), componentName: 'Page', props: { rows: ids.map(id => ({ id })) },
    }))
    const all = await run(['a', 'b'])
    const wraps = all.filter(id => /^Wrap_[a-z0-9]{6}$/.test(id))
    expect(wraps).toHaveLength(2)
    expect(new Set(wraps).size).toBe(2)
    expect(all).toContain(`${wraps[0]}_s0`)
    expect(all).toContain(`${wraps[1]}_s0`)
    const reordered = (await run(['b', 'a'])).filter(id => /^Wrap_[a-z0-9]{6}$/.test(id))
    expect(reordered).toEqual([wraps[1], wraps[0]])
  })

  test('an instance under a data-bf-permanent element mints in that unit; one outside keeps the document unit', async () => {
    const source = `'use client'
import { createSignal } from '@barefootjs/client'
function Audio() {
  const [n, setN] = createSignal(0)
  return <b onClick={() => setN(n() + 1)}>{n()}</b>
}
export function Page(props: { tracks: { id: string }[] }) {
  return (
    <div>
      <div data-bf-permanent="player"><Audio /></div>
      <ul>{props.tracks.map((t) => <li key={t.id} data-bf-permanent={'track-' + t.id}><Audio /></li>)}</ul>
      <Audio />
    </div>
  )
}`
    const ids = bfIds(await renderHonoComponent({
      source, adapter: new HonoAdapter(), componentName: 'Page', props: { tracks: [{ id: 'a' }, { id: 'b' }] },
    }))
    const audio = ids.filter(id => id.startsWith('Audio_'))
    // The two rows' keys are evaluated per row; the tag is the key's encoding (spec/scope-ids.md).
    const tag = (key: string) => unitTag({ kind: 'permanent', key })
    expect(audio).toHaveLength(3)
    expect(audio.filter(id => id.endsWith(tag('player')))).toHaveLength(1)
    expect(audio.filter(id => id.endsWith(tag('track-a')))).toHaveLength(1)
    expect(audio.filter(id => id.endsWith(tag('track-b')))).toHaveLength(1)
    // The call outside every unit is a slot of its parent and adopts the parent's scope.
    expect(ids).toContain('test_s4')
  })

  test('a component whose root branches open different units mints in the branch that renders', async () => {
    const source = `'use client'
import { createSignal } from '@barefootjs/client'
export function Page(props: { pinned: boolean }) {
  const [n, setN] = createSignal(0)
  if (props.pinned) return <button data-bf-permanent="active" onClick={() => setN(n() + 1)}>{n()}</button>
  return <button onClick={() => setN(n() + 1)}>{n()}</button>
}`
    const render = async (pinned: boolean) => bfIds(await renderHonoComponent({
      source, adapter: new HonoAdapter(), componentName: 'Page', props: { pinned, __instanceId: undefined },
    }))
    const [pinned] = await render(true)
    const [plain] = await render(false)
    expect(pinned).toMatch(/^Page_[a-z0-9]{6}~active$/)
    expect(plain).toMatch(/^Page_[a-z0-9]{6}$/)
  })

  test('a root branch whose permanent key comes out empty opens no unit and keeps the plain branch\'s id', async () => {
    const source = `'use client'
import { createSignal } from '@barefootjs/client'
export function Page(props: { pinned: boolean; key2: string }) {
  const [n, setN] = createSignal(0)
  if (props.pinned) return <button data-bf-permanent={props.key2} onClick={() => setN(n() + 1)}>{n()}</button>
  return <button onClick={() => setN(n() + 1)}>{n()}</button>
}`
    const render = async (pinned: boolean) => bfIds(await renderHonoComponent({
      source, adapter: new HonoAdapter(), componentName: 'Page', props: { pinned, key2: '', __instanceId: undefined },
    }))
    expect(await render(true)).toEqual(await render(false))
  })

  test('emitted component code carries no Math.random', async () => {
    const { compileJSX } = await import('@barefootjs/jsx')
    const result = await compileJSX(rowsSource, 'list.tsx', { adapter: new HonoAdapter() })
    const template = result.files.find(f => f.type === 'markedTemplate')!.content
    expect(template).not.toContain('Math.random')
    expect(template).toContain("bfScope('Item'")
  })
})
