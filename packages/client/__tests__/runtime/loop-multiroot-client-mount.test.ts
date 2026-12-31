/**
 * A list whose rows are multi-root fragments, mounted on the client.
 *
 * `mapArray` pairs each key with its sibling roots by the per-item
 * `<!--bf-loop-i-->` marker. SSR writes it; the client template did not, so a
 * `render()` adopted every element as a row of its own and removed the rows
 * past the item count (`a, -` instead of `a, -, b, -`).
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import ts from 'typescript'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const runtimePath = join(__dirname, '../../src/runtime/index.ts')

/** Buttons that add, reorder and remove the items of the list under test. */
const controls = `
      <button className="add" onClick={() => setItems([...items(), 'c'])}>add</button>
      <button className="reverse" onClick={() => setItems([...items()].reverse())}>reverse</button>
      <button className="remove" onClick={() => setItems(items().filter(i => i !== 'b'))}>remove</button>
      <button className="toggle" onClick={() => setShow(!show())}>toggle</button>
      <button className="group" onClick={() => setGroups([...groups(), 'h'])}>group</button>`

function component(name: string, list: string, extra = ''): string {
  return `'use client'
import { createSignal } from '@barefootjs/client'
${extra}
export function ${name}() {
  const [items, setItems] = createSignal(['a', 'b'])
  const [show, setShow] = createSignal(true)
  const [groups, setGroups] = createSignal(['g'])
  return (
    <div>${controls}
      ${list}
    </div>
  )
}`
}

const CASES: Record<string, string> = {
  Unkeyed: component('Unkeyed', `<ul>{items().map(x => <><li>{x}</li><li>-</li></>)}</ul>`),
  Keyed: component('Keyed', `<ul>{items().map(x => <><li key={x}>{x}</li><li>-</li></>)}</ul>`),
  Indexed: component('Indexed', `<ul>{items().map((x, i) => <><li key={x}>{x}</li><li data-i={i}>-</li></>)}</ul>`),
  Preamble: component('Preamble', `<ul>{items().map(x => { const label = x; return <><li key={x}>{label}</li><li>-</li></> })}</ul>`),
  Nested: component('Nested', `<section>{groups().map(g => <ul key={g}>{items().map(x => <><li key={x}>{x}</li><li>-</li></>)}</ul>)}</section>`),
  NestedMultiRoot: component('NestedMultiRoot', `<ul>{groups().map(g => <><li key={g}>{g}</li>{items().map(x => <><li key={x}>{x}</li><li>-</li></>)}</>)}</ul>`),
  Branch: component('Branch', `<section>{show() ? <ul>{items().map(x => <><li key={x}>{x}</li><li>-</li></>)}</ul> : null}</section>`),
  Composite: component(
    'Composite',
    `<ul>{items().map(x => <><Cell key={x} text={x} /><li>-</li></>)}</ul>`,
    `function Cell(props: { text: string }) { return <li>{props.text}</li> }`,
  ),
  Static: component('Static', `<ul>{FIXED.map(x => <><li key={x}>{x}</li><li>-</li></>)}</ul>`, `const FIXED = ['a', 'b']`),
}

/** Point the compiled module's runtime import at the runtime source. */
function relinkRuntime(clientJs: string): string {
  const sf = ts.createSourceFile('client.mjs', clientJs, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const edits = sf.statements.filter(ts.isImportDeclaration).flatMap(stmt => {
    const spec = stmt.moduleSpecifier as ts.StringLiteral
    if (!stmt.importClause) return [{ node: stmt as ts.Node, text: '' }]
    if (spec.text !== '@barefootjs/client/runtime') return []
    return [{ node: spec as ts.Node, text: JSON.stringify(runtimePath) }]
  })
  return edits.reverse().reduce(
    (out, { node, text }) => out.slice(0, node.getStart(sf)) + text + out.slice(node.getEnd()),
    clientJs,
  )
}

const SOURCES: Record<string, string> = { ...CASES }
const loaded = new Set<string>()
async function load(name: string): Promise<void> {
  if (loaded.has(name)) return
  const result = compileJSX(SOURCES[name], `${name}.tsx`, { adapter: new TestAdapter() })
  const errors = result.errors.filter(e => e.severity === 'error')
  if (errors.length > 0) throw new Error(errors.map(e => `${e.code}: ${e.message}`).join('\n'))
  const file = join(mkdtempSync(join(tmpdir(), 'bf-multiroot-')), `${name}.mjs`)
  writeFileSync(file, relinkRuntime(result.files.find(f => f.type === 'clientJs')!.content))
  await import(file)
  loaded.add(name)
}

const rows = (name: string) =>
  Array.from(document.querySelectorAll('li'), li => li.textContent).slice(name === 'NestedMultiRoot' ? 1 : 0).join(',')
const click = (target: string | Element) =>
  (typeof target === 'string' ? document.querySelector(target)! : target).dispatchEvent(new window.Event('click', { bubbles: true }))

function exercise(name: string) {
  expect(rows(name)).toBe('a,-,b,-')
  // A static array never changes: the mount is all there is to check.
  if (name === 'Static') return
  click('.add')
  expect(rows(name)).toBe('a,-,b,-,c,-')
  click('.reverse')
  expect(rows(name)).toBe('c,-,b,-,a,-')
  click('.remove')
  expect(rows(name)).toBe('c,-,a,-')
}

describe('multi-root loop rows', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  for (const name of Object.keys(CASES)) {
    test(`${name}: CSR render()`, async () => {
      await load(name)
      const container = document.createElement('div')
      document.body.appendChild(container)
      const { render } = await import(runtimePath)
      render(container, name)
      exercise(name)
    })

    test(`${name}: SSR + hydration`, { timeout: 30_000 }, async () => {
      await load(name)
      document.body.innerHTML = await renderHonoComponent({
        adapter: new HonoAdapter(),
        source: CASES[name],
        props: { __instanceId: `${name}_test` },
      })
      const { rehydrateAll, flushHydration } = await import(runtimePath)
      rehydrateAll()
      flushHydration()
      exercise(name)
    })
  }
  async function mount(name: string) {
    await load(name)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const { render } = await import(runtimePath)
    render(container, name)
  }

  test('a row created after the mount keeps its own inner multi-root rows', async () => {
    await mount('Nested')
    click('.group')
    click('.add')
    expect(rows('Nested')).toBe('a,-,b,-,c,-,a,-,b,-,c,-')
  })

  test('a branch loop mounted again by its conditional', async () => {
    await mount('Branch')
    click('.toggle')
    expect(rows('Branch')).toBe('')
    click('.toggle')
    click('.reverse')
    expect(rows('Branch')).toBe('b,-,a,-')
  })
})

/**
 * A row's reactive slots in its second or later root. They are siblings of the
 * row's first element, so a lookup confined to that element never bound them:
 * the text kept the value it was rendered with.
 */
function updating(name: string, list: string, extra = ''): string {
  return `'use client'
import { createSignal } from '@barefootjs/client'
${extra}
export function ${name}() {
  const [rows, setRows] = createSignal([{ id: 'a', v: 'A', on: true }, { id: 'b', v: 'B', on: true }])
  const [mark, setMark] = createSignal('')
  return (
    <div>
      <button className="edit" onClick={() => { setRows(rows().map(r => ({ ...r, v: r.v + '!' }))); setMark('!') }}>edit</button>
      <button className="add" onClick={() => setRows([...rows(), { id: 'c', v: 'C', on: true }])}>add</button>
      <button className="reverse" onClick={() => setRows([...rows()].reverse())}>reverse</button>
      <button className="off" onClick={() => setRows(rows().map(r => ({ ...r, on: false })))}>off</button>
      ${list}
    </div>
  )
}`
}

const UPDATES: Record<string, string> = {
  LaterText: updating('LaterText', `<dl>{rows().map(r => <><dt key={r.id}>{r.id}</dt><dd>{r.v}</dd></>)}</dl>`),
  LaterDeep: updating('LaterDeep', `<dl>{rows().map(r => <><dt key={r.id}>{r.id}</dt><dd><b><i>{r.v}</i></b></dd></>)}</dl>`),
  LaterBranch: updating('LaterBranch', `<dl>{rows().map(r => <><dt key={r.id}>{r.id}</dt><dd>{r.on ? <b>{r.v}</b> : <i>-</i>}</dd></>)}</dl>`),
  LaterInnerLoop: updating('LaterInnerLoop', `<dl>{rows().map(r => <><dt key={r.id}>{r.id}</dt><dd>{[r.v].map(v => <i key={v}>{v}</i>)}</dd></>)}</dl>`),
  LaterPreamble: updating('LaterPreamble', `<dl>{rows().map(r => { const label = r.v; return <><dt key={r.id}>{r.id}</dt><dd>{label}</dd></> })}</dl>`),
}

const STATIC_ROWS = updating(
  'StaticRows',
  `<dl>{FIXED.map(r => <><dt key={r.id}>{r.id}</dt><dd>{r.v}{mark()}</dd></>)}</dl>`,
  `const FIXED = [{ id: 'a', v: 'A' }, { id: 'b', v: 'B' }]`,
)
/** Sources `load` can compile beyond `CASES`, which the tests above iterate. */
Object.assign(SOURCES, UPDATES, { StaticRows: STATIC_ROWS })

const STATIC_CHILD = `'use client'
import { createSignal } from '@barefootjs/client'
function Pick(props: { text: string; onPick: (t: string) => void }) {
  return <button onClick={() => props.onPick(props.text)}>{props.text}</button>
}
const FIXED = ['A', 'B', 'C']
export function StaticChild() {
  const [log, setLog] = createSignal('')
  return <div><p>{log()}</p><dl>{FIXED.map(v => <><dt key={v}>{v}</dt><dd><Pick text={v} onPick={t => setLog(log() + t)} /></dd></>)}</dl></div>
}`
SOURCES.StaticChild = STATIC_CHILD

// A component root can render any number of elements, so where a row starts
// cannot be computed from the index. Such a list is left as it was: no lookup
// may continue from the element the index lands on into another item's row.
const componentRoot = (name: string, values: string) => `'use client'
import { createSignal } from '@barefootjs/client'
function Two() { return <><dd>1</dd><dd>2</dd></> }
const FIXED = ${values}
export function ${name}() {
  const [mark, setMark] = createSignal('')
  return <div><button className="edit" onClick={() => setMark('!')}>edit</button>
    <dl>{FIXED.map(v => <><dt key={v}>{v}</dt><Two /><dd title={v + mark()}>{v}{mark()}</dd></>)}</dl></div>
}`
SOURCES.ShortComponentRoot = componentRoot('ShortComponentRoot', `['a', 'b']`)
SOURCES.LongComponentRoot = componentRoot('LongComponentRoot', `['a', 'b', 'c', 'd', 'e']`)

// A child's elements among a row's roots carry nothing that tells them apart
// from the row's own once the row is cloned on the client, and slot ids are
// counted per component. The child here has as many slots as the row has ids.
const withChild = (name: string, row: string) => `'use client'
import { createSignal } from '@barefootjs/client'
function Pair(props: { label: string }) {
  return <><dd><i>{props.label}</i><i>{props.label}</i><i>{props.label}</i></dd><dd><i>{props.label}</i><i>{props.label}</i><i>{props.label}</i></dd></>
}
export function ${name}() {
  const [rows, setRows] = createSignal(['k'])
  const [mark, setMark] = createSignal('')
  return <div><button className="edit" onClick={() => setMark('!')}>edit</button><button className="add" onClick={() => setRows([...rows(), 'n'])}>add</button>
    <dl>{rows().map(r => <>${row}</>)}</dl></div>
}`
SOURCES.ChildRootText = withChild('ChildRootText', `<dt key={r}>{r}</dt><Pair label="x" /><dd>{mark()}</dd>`)
SOURCES.ChildRootBranch = withChild('ChildRootBranch', `<dt key={r}>{r}</dt><Pair label="x" /><dd>{mark() ? <em>{mark()}</em> : null}</dd>`)
SOURCES.ChildRootList = withChild('ChildRootList', `<dt key={r}>{r}</dt><Pair label="x" /><dd>{[mark()].map(m => <s key={m}>{m}</s>)}</dd>`)

const cells = () => Array.from(document.querySelectorAll('dt, dd'), e => e.textContent).join(',')

describe('multi-root loop rows: slots outside the first root', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  async function mountAs(name: string, mode: 'csr' | 'hydrate') {
    await load(name)
    const { render, rehydrateAll, flushHydration } = await import(runtimePath)
    if (mode === 'csr') {
      const container = document.createElement('div')
      document.body.appendChild(container)
      render(container, name)
      return
    }
    document.body.innerHTML = await renderHonoComponent({
      adapter: new HonoAdapter(),
      source: SOURCES[name],
      props: { __instanceId: `${name}_updates` },
    })
    rehydrateAll()
    flushHydration()
  }

  for (const mode of ['csr', 'hydrate'] as const) {
    for (const name of Object.keys(UPDATES)) {
      test(`${name}: ${mode}`, { timeout: 30_000 }, async () => {
        await mountAs(name, mode)
        expect(cells()).toBe('a,A,b,B')
        click('.edit')
        expect(cells()).toBe('a,A!,b,B!')
        click('.add')
        click('.edit')
        expect(cells()).toBe('a,A!!,b,B!!,c,C!')
        click('.reverse')
        expect(cells()).toBe('c,C!,b,B!!,a,A!!')
      })
    }

    test(`a branch in a later root swaps: ${mode}`, { timeout: 30_000 }, async () => {
      await mountAs('LaterBranch', mode)
      click('.off')
      expect(cells()).toBe('a,-,b,-')
    })

    // Each row of a static list is found by position among the container's
    // elements, two per row here.
    test(`a static list writes each row its own text: ${mode}`, { timeout: 30_000 }, async () => {
      await mountAs('StaticRows', mode)
      expect(cells()).toBe('a,A,b,B')
      click('.edit')
      expect(cells()).toBe('a,A!,b,B!')
    })

    test(`a static list's child inside a later root gets its own row's props: ${mode}`, { timeout: 30_000 }, async () => {
      await mountAs('StaticChild', mode)
      for (const button of document.querySelectorAll('button')) click(button)
      expect(document.querySelector('p')!.textContent).toBe('ABC')
    })

    test(`a static list with a component root shows each row's own values: ${mode}`, { timeout: 30_000 }, async () => {
      await mountAs('ShortComponentRoot', mode)
      expect(cells()).toBe('a,1,2,a,b,1,2,b')
      expect(Array.from(document.querySelectorAll('[title]'), e => e.getAttribute('title'))).toEqual(['a', 'b'])
    })

    // The fifth item's index lands on the second row's first element.
    test(`a static list with a component root leaves another row's later root: ${mode}`, { timeout: 30_000 }, async () => {
      await mountAs('LongComponentRoot', mode)
      expect(document.querySelectorAll('[title]')[1].textContent).toBe('b')
      expect(document.querySelectorAll('[title]')[1].getAttribute('title')).toBe('b')
    })

    // Such a row's later roots are left as they were: what matters is that the
    // child's text is never written to.
    for (const name of ['ChildRootText', 'ChildRootBranch', 'ChildRootList']) {
      test(`${name}: the row never writes into its child: ${mode}`, { timeout: 30_000 }, async () => {
        await mountAs(name, mode)
        const childText = () => Array.from(document.querySelectorAll('i'), e => e.textContent).join('')
        click('.edit')
        expect(childText()).toBe('xxxxxx')
        // A row added on the client renders no fragment child at all, which is
        // a separate matter; no child text may be overwritten either way.
        click('.add')
        click('.edit')
        expect(childText()).toMatch(/^x+$/)
      })
    }
  }
})
