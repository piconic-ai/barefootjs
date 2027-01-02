/**
 * A default in a destructured `.map()` param (`({ id, size = 'md' }) => …`)
 * applies to the rows the client makes, updates and answers events for, as it
 * does in the server's render.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { compileJSX } from '../../../jsx/src/compiler'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { useRuntimeSource } from './use-runtime-source'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const g = globalThis as any
let seq = 0

interface Case {
  name: string
  jsx: string
  /** Texts of the `li`s for `first`, then for `second`. */
  shown: [string[], string[]]
  first?: unknown[]
  second?: unknown[]
  /**
   * The default reads a module constant, which a client mount's first template
   * does not resolve in a callback's parameter list (ReferenceError).
   */
  servedOnly?: true
}

// The default applies to `undefined` and a missing key, not to `null` or ''.
const first = [{ id: 'a' }, { id: 'b', size: 'lg' }, { id: 'c', size: '' }]
const second = [{ id: 'a', size: 'sm' }, { id: 'b' }, { id: 'd' }]
const shown: Case['shown'] = [['a-md', 'b-lg', 'c-'], ['a-sm', 'b-md', 'd-md']]
const wrap = (list: string) => `<ul>{${list}}</ul>`

const cases: Case[] = [
  { name: 'text', jsx: wrap("list().map(({ id, size = 'md' }) => <li key={id}>{id}-{size}</li>)"), shown },
  { name: 'a renamed prop', jsx: wrap("list().map(({ id, size: s = 'md' }) => <li key={id}>{id}-{s}</li>)"), shown },
  { name: 'an attribute', jsx: wrap("list().map(({ id, size = 'md' }) => <li key={id} title={`${id}-${size}`}></li>)"), shown },
  { name: 'a component prop', jsx: wrap("list().map(({ id, size = 'md' }) => <li key={id}><Part label={`${id}-${size}`}/></li>)"), shown },
  { name: 'a component row', jsx: wrap("list().map(({ id, size = 'md' }) => <Row key={id} label={`${id}-${size}`}/>)"), shown },
  { name: 'a list in a condition', jsx: wrap("open() && list().map(({ id, size = 'md' }) => <li key={id}>{id}-{size}</li>)"), shown },
  { name: 'a condition in the row', jsx: wrap("list().map(({ id, size = 'md' }) => <li key={id}>{size === 'md' ? <b>{id}-md</b> : <i>{id}-{size}</i>}</li>)"), shown },
  { name: 'a local of the callback', jsx: wrap("list().map(({ id, size = 'md' }) => { const t = `${id}-${size}`; return <li key={id}>{t}</li> })"), shown },
  { name: 'a module constant', jsx: wrap('list().map(({ id, size = SIZE }) => <li key={id}>{id}-{size}</li>)'), shown, servedOnly: true },
  { name: 'another name of the pattern', jsx: wrap('list().map(({ id, size = id + SIZE }) => <li key={id}>{size}</li>)'), shown: [['amd', 'lg', ''], ['sm', 'bmd', 'dmd']], servedOnly: true },
  { name: 'the key', jsx: wrap("list().map(({ id, size = 'md' }) => <li key={id + size}>{id}-{size}</li>)"), shown },
  {
    name: 'an array pattern', jsx: wrap("list().map(([id, size = 'md']) => <li key={id}>{id}-{size}</li>)"), shown,
    first: [['a'], ['b', 'lg'], ['c', '']], second: [['a', 'sm'], ['b'], ['d']],
  },
  {
    name: 'a nested pattern', jsx: wrap("list().map(({ id, style: { size = 'md', ...rest } = {} }) => <li key={id} data-n={Object.keys(rest).length}>{id}-{size}</li>)"), shown,
    first: [{ id: 'a' }, { id: 'b', style: { size: 'lg' } }, { id: 'c', style: { size: '', x: 1 } }],
    second: [{ id: 'a', style: { size: 'sm' } }, { id: 'b', style: {} }, { id: 'd' }],
  },
  {
    name: 'nested lists with the same names', jsx: wrap("list().map(({ id, kids = NONE }) => <li key={id}>{kids.map(({ id, size = SIZE }) => <b key={id}>{id}-{size}</b>)}</li>)"),
    shown: [['', 'x-mdy-lg'], ['z-md', '']], servedOnly: true,
    first: [{ id: 'a' }, { id: 'b', kids: [{ id: 'x' }, { id: 'y', size: 'lg' }] }], second: [{ id: 'a', kids: [{ id: 'z' }] }, { id: 'b' }],
  },
]

async function load(jsx: string, items: unknown[]) {
  const n = ++seq
  const name = `RowDefault${n}`
  const source = `'use client'
import { createSignal } from '@barefootjs/client'
const SIZE = 'md'
const NONE: any[] = []
function Part${n}(props: { label: string }) { const [x] = createSignal(''); return <b>{props.label}{x()}</b> }
function Row${n}(props: { label: string }) { const [x] = createSignal(''); return <li>{props.label}{x()}</li> }
export function ${name}() {
  const [open] = createSignal(true)
  const [list, setList] = createSignal<any[]>(${JSON.stringify(items)})
  ;(globalThis as any).__set = setList
  return ${jsx.replace(/<(Part|Row)\b/g, `<$1${n}`)}
}`
  const result = compileJSX(source, 'component.tsx', { adapter: new HonoAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const file = join(mkdtempSync(join(tmpdir(), 'bf-row-default-')), `${name}.mjs`)
  writeFileSync(file, useRuntimeSource(result.files.find(f => f.type === 'clientJs')!.content))
  await import(file)
  return { source, name }
}

const texts = () => [...document.querySelectorAll('li')].map(li => li.title || li.textContent)

describe('a default in a destructured row param', () => {
  beforeEach(() => { document.body.innerHTML = '' })
  const runtime = import('../../src/runtime/index')

  for (const c of cases) for (const mount of c.servedOnly ? ['hydrated'] : ['hydrated', 'mounted on the client']) test(`${c.name}, ${mount}`, async () => {
    const { render, rehydrateAll, flushHydration } = await runtime
    const { source, name } = await load(c.jsx, c.first ?? first)
    if (mount === 'hydrated') {
      document.body.innerHTML = await renderHonoComponent({ source, adapter: new HonoAdapter(), componentName: name, props: { __instanceId: `${name}_x` } })
      rehydrateAll()
      flushHydration()
    } else {
      render(document.body, name, {})
    }
    expect(texts()).toEqual(c.shown[0])
    g.__set(c.second ?? second)
    expect(texts()).toEqual(c.shown[1])
  })

  test('an event handler', async () => {
    const { render } = await runtime
    const { name } = await load(`<ul>{list().map(({ id, size = 'md' }) => <li key={id}><button onClick={() => (globalThis as any).__log.push(id + size)}>x</button></li>)}</ul>`, first)
    render(document.body, name, {})
    g.__log = []
    for (const button of document.querySelectorAll('button')) button.click()
    expect(g.__log).toEqual(['amd', 'blg', 'c'])
  })

  // Not supported: the row shows no default, rather than the accessor's source.
  test('a nested default that reads the outer index', async () => {
    const { render } = await runtime
    const { name } = await load(`<div>{list().map(({ id, kids }, i) => <ul key={id}>{kids.map(({ id: k, size = i }) => <li key={k}>{k}{size}</li>)}</ul>)}</div>`, [{ id: 'a', kids: [{ id: 'x', size: 7 }] }])
    render(document.body, name, {})
    expect(texts()).toEqual(['x7'])
    g.__set([{ id: 'a', kids: [{ id: 'x' }] }])
    expect(texts().join()).not.toContain('=>')
  })
})
