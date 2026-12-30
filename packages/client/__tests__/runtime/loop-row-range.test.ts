/**
 * A keyed loop row whose component renders zero, one or many nodes over time.
 * The row is its component's `<!--bf-scope:ID-->…<!--bf-/scope:ID-->` range,
 * not one element: it is paired with its item, moved and removed as that
 * range, and keeps one scope identity across toggles.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/hono-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import ts from 'typescript'
import { claimRowScope, commentScopeRegistry } from '../../src/runtime/scope'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const runtimePath = join(__dirname, '../../src/runtime/index.ts')

type Item = { id: string; open: boolean }
type Probe = { set: (items: Item[]) => void; picked: string[]; effects: string[] }
const probe = (): Probe => (globalThis as any).__rows

/** One row component and the app that maps it over keyed items. */
function sourceFor(name: string, body: string, extra: { module?: string; row?: string } = {}): string {
  return `
'use client'
import { createSignal, createEffect, createContext, useContext } from '@barefootjs/client'
${extra.module ?? ''}
export function Row${name}(props: { open: boolean; label: string; onPick: () => void }) {
  createEffect(() => { (globalThis as any).__rows.effects.push(props.label + ':' + props.open) })
  ${extra.row ?? ''}
  return ${body}
}

export function App${name}(props: { items: { id: string; open: boolean }[] }) {
  const [items, setItems] = createSignal(props.items)
  createEffect(() => { (globalThis as any).__rows.set = setItems })
  return (
    <ul>
      {items().map(it => (
        <Row${name} key={it.id} open={it.open} label={it.id} onPick={() => (globalThis as any).__rows.picked.push(it.id)} />
      ))}
    </ul>
  )
}
`
}

/** Point the module's runtime import at the runtime source. */
function useRuntimeSource(clientJs: string): string {
  const sf = ts.createSourceFile('client.mjs', clientJs, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  let out = clientJs
  for (const stmt of [...sf.statements].reverse()) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue
    const spec = stmt.moduleSpecifier
    if (spec.text !== '@barefootjs/client/runtime') continue
    out = out.slice(0, spec.getStart(sf)) + JSON.stringify(runtimePath) + out.slice(spec.getEnd())
  }
  return out
}

async function load(source: string, name: string): Promise<void> {
  const result = compileJSX(source, `App${name}.tsx`, { adapter: new TestAdapter() })
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  const clientJs = result.files.find(f => f.type === 'clientJs')!.content
  const file = join(mkdtempSync(join(tmpdir(), 'bf-row-range-')), `${name}.mjs`)
  writeFileSync(file, useRuntimeSource(clientJs))
  await import(file)
}

async function csr(_source: string, name: string, items: Item[]): Promise<void> {
  const { createComponent } = await import(runtimePath)
  document.body.appendChild(createComponent(`App${name}`, { items }))
}

async function ssr(source: string, name: string, items: Item[]): Promise<void> {
  document.body.innerHTML = await renderHonoComponent({
    adapter: new HonoAdapter(),
    source,
    componentName: `App${name}`,
    props: { __instanceId: `App${name}_test`, items },
  })
  const { rehydrateAll, flushHydration } = await import(runtimePath)
  rehydrateAll()
  flushHydration()
}

const item = (id: string, open: boolean): Item => ({ id, open })
/** The text of each `<li>`, in document order. */
const shown = () => Array.from(document.querySelectorAll('li'), li => li.textContent).join(',')
/** The row ranges left in the list. */
const ranges = () => Array.from(document.querySelector('ul')!.childNodes)
  .filter(n => n.nodeType === 8 && n.textContent!.startsWith('bf-scope:')).length
function click(label: string): void {
  const li = Array.from(document.querySelectorAll('li')).find(el => el.textContent === label)!
  li.dispatchEvent(new window.Event('click', { bubbles: true }))
}

const SHAPES: Array<[string, string, (id: string) => string]> = [
  ['Zero', '<>{props.open && <li onClick={() => props.onPick()}>{props.label}</li>}</>', id => id],
  [
    'Many',
    '<>{props.open ? <><li onClick={() => props.onPick()}>{props.label}</li><li>+</li></> : null}</>',
    id => `${id},+`,
  ],
  ['Either', '<>{props.open ? <li onClick={() => props.onPick()}>{props.label}</li> : <p>-</p>}</>', id => id],
  [
    'Tail',
    '<><li onClick={() => props.onPick()}>{props.label}</li>{props.open && <li>+</li>}</>',
    id => id,
  ],
]

/** Compile, mount and return the list, with fresh probes. */
async function start(mount: typeof csr, name: string, source: string, items: Item[]): Promise<HTMLElement> {
  document.body.innerHTML = ''
  ;(globalThis as any).__rows = { picked: [], effects: [] }
  await load(source, name)
  await mount(source, name, items)
  return document.querySelector('ul')!
}

describe('hydration keeps the server nodes of a row', () => {
  const SERVED: Array<[string, string]> = [
    ['Served', '<>{props.open && <li><input /></li>}</>'],
    ['ServedLead', '<>{props.open && <li><input /></li>}<li>{props.label}</li></>'],
    ['ServedTail', '<><li><input /></li>{props.open && <li>+</li>}</>'],
  ]
  for (const [name, body] of SERVED) {
    test(name, async () => {
      const source = sourceFor(name, body)
      document.body.innerHTML = ''
      ;(globalThis as any).__rows = { picked: [], effects: [] }
      await load(source, name)
      const { rehydrateAll, flushHydration } = await import(runtimePath)
      document.body.innerHTML = await renderHonoComponent({
        adapter: new HonoAdapter(),
        source,
        componentName: `App${name}`,
        props: { __instanceId: `App${name}_test`, items: [item('a', true), item('b', true)] },
      })
      const before = Array.from(document.querySelectorAll('li'))
      const input = document.querySelector('input')!
      input.value = 'typed'
      rehydrateAll()
      flushHydration()
      expect(Array.from(document.querySelectorAll('li')).every((li, i) => li === before[i])).toBe(true)
      expect(document.querySelector('input')).toBe(input)
      expect(input.value).toBe('typed')
      probe().set([item('b', true), item('a', true)])
      expect(document.querySelectorAll('input')[1]).toBe(input)
      expect(input.value).toBe('typed')
    })
  }
})

for (const [mode, mount] of [['client mount', csr], ['hydration', ssr]] as const) {
  const suffix = mode === 'hydration' ? 'H' : 'C'

  describe(`${mode}: rows next to a conditional`, () => {
    test('a list inside a row reads that row\'s context', async () => {
      const name = `Scoped${suffix}`
      const source = sourceFor(
        name,
        `<><Ctx.Provider value={props.label}><li><ul>{tags().map(t => <Leaf${name} key={t} />)}</ul></li></Ctx.Provider>{props.open && <li>+</li>}</>`,
        {
          module: `
const Ctx = createContext('none')
export function Leaf${name}() {
  const v = useContext(Ctx)
  createEffect(() => { (globalThis as any).__rows.picked.push(v) })
  return <li>leaf</li>
}
`,
          row: `const [tags, setTags] = createSignal(['x'])
  createEffect(() => { (globalThis as any).__rows['tags' + props.label] = setTags })`,
        },
      )
      await start(mount, name, source, [])
      probe().set([item('a', false), item('b', false)])
      expect(probe().picked).toEqual(['a', 'b'])
      ;(probe() as any).tagsa(['x', 'y'])
      expect(probe().picked).toEqual(['a', 'b', 'a'])
    })

    test('getter children reach their element when a conditional precedes it', async () => {
      const name = `Lead${suffix}`
      const source = `
'use client'
import { createSignal, createEffect } from '@barefootjs/client'

export function Row${name}(props: { open: boolean; children?: any }) {
  return <>{props.open && <li>+</li>}<li>{props.children}</li></>
}

export function App${name}(props: { items: { id: string; open: boolean }[] }) {
  const [items, setItems] = createSignal(props.items)
  createEffect(() => { (globalThis as any).__rows.set = setItems })
  return <ul>{items().map(it => <Row${name} key={it.id} open={it.open}>{it.id}</Row${name}>)}</ul>
}
`
      await start(mount, name, source, [item('a', true), item('b', false)])
      expect(shown()).toBe('+,a,b')
      probe().set([])
      probe().set([item('a', true), item('b', false)])
      expect(shown()).toBe('+,a,b')
    })

    test('closing and reopening a leading conditional keeps one keyed element per row', async () => {
      const name = `Reopen${suffix}`
      const source = sourceFor(name, '<>{props.open && <li>+</li>}<li>{props.label}</li></>')
      await start(mount, name, source, [item('a', true)])
      probe().set([item('a', false)])
      probe().set([item('a', true)])
      expect(document.querySelectorAll('li[data-key]').length).toBeLessThanOrEqual(1)
    })

    test('each row toggles its own forwarded child', async () => {
      const name = `Forwarded${suffix}`
      const source = sourceFor(name, `<><Inner${name} open={props.open} label={props.label} /></>`) + `
export function Inner${name}(props: { open: boolean; label: string }) {
  return <>{props.open && <li>{props.label}</li>}</>
}
`
      await start(mount, name, source, [item('a', false), item('b', true)])
      probe().set([item('a', true), item('b', false)])
      expect(shown()).toBe('a')
      probe().set([item('b', true), item('a', true)])
      expect(shown()).toBe('b,a')
    })

    test('a row forwarding to a fragment root moves all of it', async () => {
      const name = `Wrapped${suffix}`
      const source = sourceFor(name, `<Inner${name} label={props.label} />`) + `
export function Inner${name}(props: { label: string }) {
  return <><li>{props.label}</li></>
}
`
      const list = await start(mount, name, source, [item('a', true), item('b', true)])
      const nodes = list.childNodes.length
      probe().set([item('b', true), item('a', true)])
      expect(shown()).toBe('b,a')
      expect(list.childNodes.length).toBe(nodes)
      probe().set([item('a', true)])
      expect(list.childNodes.length).toBe(2 + (nodes - 2) / 2)
      expect(shown()).toBe('a')
    })
  })
}

describe('client mount: a row that only forwards to a component with such a row', () => {
  test('toggles, reorders and removes', async () => {
    document.body.innerHTML = ''
    ;(globalThis as any).__rows = { picked: [], effects: [] }
    const source = sourceFor('Forward', '<Inner open={props.open} label={props.label} />') + `
export function Inner(props: { open: boolean; label: string }) {
  return <>{props.open && <li>{props.label}</li>}</>
}
`
    await load(source, 'Forward')
    await csr(source, 'Forward', [item('a', false), item('b', true)])
    probe().set([item('a', true), item('b', false)])
    expect(shown()).toBe('a')
    probe().set([item('b', true), item('c', true), item('a', false)])
    expect(shown()).toBe('b,c')
    probe().set([item('c', true)])
    expect(shown()).toBe('c')
  })
})

describe('client mount: getter children of a row that is its range', () => {
  test('a conditional element of a new row renders them', async () => {
    const source = `
\'use client\'
import { createSignal, createEffect } from \'@barefootjs/client\'

export function RowOnly(props: { open: boolean; children?: any }) {
  return <>{props.open && <li>{props.children}</li>}</>
}

export function AppOnly(props: { items: { id: string; open: boolean }[] }) {
  const [items, setItems] = createSignal(props.items)
  createEffect(() => { (globalThis as any).__rows.set = setItems })
  return <ul>{items().map(it => <RowOnly key={it.id} open={it.open}>{it.id}</RowOnly>)}</ul>
}
`
    await start(csr, 'Only', source, [])
    probe().set([item('a', true)])
    expect(document.querySelector('li')!.textContent).toContain('a')
  })

  test('a row added later renders them in its element', async () => {
    document.body.innerHTML = ''
    const source = `
'use client'
import { createSignal, createEffect } from '@barefootjs/client'

export function RowKids(props: { open: boolean; children?: any }) {
  return <><li>{props.children}</li>{props.open && <li>+</li>}</>
}

export function AppKids(props: { items: { id: string; open: boolean }[] }) {
  const [items, setItems] = createSignal(props.items)
  createEffect(() => { (globalThis as any).__rows.set = setItems })
  return <ul>{items().map(it => <RowKids key={it.id} open={it.open}>{it.id}</RowKids>)}</ul>
}
`
    ;(globalThis as any).__rows = { picked: [], effects: [] }
    await load(source, 'Kids')
    await csr(source, 'Kids', [item('a', false)])
    probe().set([item('b', true), item('a', false)])
    expect(shown()).toBe('b,+,a')
  })
})

const KEYED: Array<[string, string]> = [
  ['KeyTail', '<><li>{props.label}</li>{props.open && <li>+</li>}</>'],
  ['KeyText', '<><li>x</li>{props.label}</>'],
  ['KeyProvider', '<><Ctx.Provider value={1}><li>{props.label}</li></Ctx.Provider>{props.open && <li>+</li>}</>'],
  ['KeyZero', '<>{props.open && <li>{props.label}</li>}</>'],
]

/** The `data-key` of the first element in each row's range. */
const keys = () => Array.from(document.querySelector('ul')!.childNodes)
  .filter(n => n.nodeType === 8 && n.textContent!.startsWith('bf-scope:'))
  .map(start => {
    let node = start.nextSibling!
    while (node.nodeType !== 1 && !node.textContent!.startsWith('bf-/scope:')) node = node.nextSibling!
    return node.nodeType === 1 ? (node as Element).getAttribute('data-key') : null
  })

for (const [mode, mount] of [['client mount', csr], ['hydration', ssr]] as const) {
  describe(`${mode}: the row element keeps its data-key`, () => {
    for (const [shape, body] of KEYED) {
      test(shape, async () => {
        const name = `${shape}${mode === 'hydration' ? 'H' : 'C'}`
        const source = sourceFor(name, body, { module: 'const Ctx = createContext(0)' })
        document.body.innerHTML = ''
        ;(globalThis as any).__rows = { picked: [], effects: [] }
        await load(source, name)
        const items = [item('a', true), item('b', true)]
        await mount(source, name, items)
        expect(keys()).toEqual(['a', 'b'])

        // Rows created on the client.
        probe().set([])
        probe().set(items)
        expect(keys()).toEqual(['a', 'b'])
      })
    }
  })
}

for (const [mode, mount] of [['client mount', csr], ['hydration', ssr]] as const) {
  for (const [shape, body, row] of SHAPES) {
    const name = `${shape}${mode === 'hydration' ? 'H' : 'C'}`
    const source = sourceFor(name, body)
    // `Tail` keeps its first element whatever `open` says.
    const tail = shape === 'Tail'
    const view = (...rows: Array<[string, boolean]>) =>
      rows.flatMap(([id, open]) => (tail ? [open ? `${id},+` : id] : open ? [row(id)] : [])).join(',')

    describe(`${mode}: row shape ${shape}`, () => {
      beforeEach(() => {
        document.body.innerHTML = ''
        ;(globalThis as any).__rows = { picked: [], effects: [] }
      })

      test('toggle, reorder, add and remove', async () => {
        await load(source, name)
        await mount(source, name, [item('a', false), item('b', true)])
        expect(shown()).toBe(view(['a', false], ['b', true]))
        click('b')

        for (const open of [true, false, true]) {
          probe().set([item('a', open), item('b', true)])
          expect(shown()).toBe(view(['a', open], ['b', true]))
          expect(probe().effects.at(-1)).toBe(`a:${open}`)
          if (open || tail) click('a')
        }

        probe().set([item('b', true), item('a', true)])
        expect(shown()).toBe(view(['b', true], ['a', true]))
        click('a')

        probe().set([item('b', false), item('a', true)])
        expect(shown()).toBe(view(['b', false], ['a', true]))
        probe().set([item('a', true), item('b', false)])
        expect(shown()).toBe(view(['a', true], ['b', false]))

        probe().set([item('c', false), item('a', true), item('d', true), item('b', false)])
        expect(shown()).toBe(view(['c', false], ['a', true], ['d', true], ['b', false]))
        click('d')
        probe().set([item('c', true), item('a', true), item('d', true), item('b', true)])
        expect(shown()).toBe(view(['c', true], ['a', true], ['d', true], ['b', true]))
        click('c')
        click('b')
        expect(ranges()).toBe(4)

        probe().set([item('d', true), item('b', true)])
        expect(shown()).toBe(view(['d', true], ['b', true]))
        expect(ranges()).toBe(2)
        probe().set([])
        expect(shown()).toBe('')
        expect(ranges()).toBe(0)
        probe().set([item('e', false)])
        probe().set([item('e', true)])
        expect(shown()).toBe(view(['e', true]))
        click('e')

        const picks = tail ? ['b', 'a', 'a', 'a', 'a', 'd', 'c', 'b', 'e'] : ['b', 'a', 'a', 'a', 'd', 'c', 'b', 'e']
        expect(probe().picked).toEqual(picks)
      })
    })
  }
}

test('a served key the runtime did not stamp still tells two branches apart', async () => {
  const { insert } = await import(runtimePath)
  document.body.innerHTML = '<div bf-s="Keyed_1"><span bf-c="s0" data-key="old">Old</span></div>'
  const branch = (html: string) => ({ template: () => html, bindEvents: () => {} })
  insert(document.querySelector('div'), 's0', () => false,
    branch('<span bf-c="s0" data-key="old">Old</span>'), branch('<span bf-c="s0">New</span>'))
  expect(document.querySelector('span')!.textContent).toBe('New')
})

test('claiming nested child pairs writes each pair once', () => {
  const depth = 18
  const ids = Array.from({ length: depth }, (_, i) => `Nest_${i}`)
  document.body.innerHTML = ids.map(id => `<!--bf-scope:${id}-->`).join('') + '<li></li>' +
    [...ids].reverse().map(id => `<!--bf-/scope:${id}-->`).join('')
  const set = commentScopeRegistry.set
  let writes = 0
  commentScopeRegistry.set = function (key, value) {
    writes++
    return set.call(commentScopeRegistry, key, value)
  }
  try {
    const li = claimRowScope(document.body.firstChild as Comment, document.body.lastChild as Comment)
    expect(li.localName).toBe('li')
    expect(commentScopeRegistry.get(li)!.scopeId).toBe('Nest_0')
  } finally {
    commentScopeRegistry.set = set
  }
  expect(writes).toBeLessThanOrEqual(depth)
})
