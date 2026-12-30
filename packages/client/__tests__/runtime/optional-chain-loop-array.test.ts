/**
 * A `.map()` over an optional chain (`x?.items.map(...)`): while the chain
 * short-circuits, the client template renders an empty list, not the text
 * `undefined`, and rows appear once the value is non-null.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import ts from 'typescript'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const adapter = new TestAdapter()
const runtimePath = join(__dirname, '../../src/runtime/index.ts')

/** Point the compiled module's runtime import at the runtime source (AST walk, per AGENTS.md). */
function rewriteImports(clientJs: string): string {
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

/** Compile and import a component, which registers it with the runtime. */
async function load(source: string, name: string): Promise<typeof import('../../src/runtime')> {
  const result = compileJSX(source, `${name}.tsx`, { adapter })
  const errors = result.errors.filter((e) => e.severity === 'error')
  if (errors.length > 0) throw new Error(errors.map((e) => `${e.code}: ${e.message}`).join('\n'))
  const clientJs = result.files.find((f) => f.type === 'clientJs')?.content
  if (!clientJs) throw new Error('No client JS emitted')
  const file = join(mkdtempSync(join(tmpdir(), 'bf-optional-loop-')), `${name}.mjs`)
  writeFileSync(file, rewriteImports(clientJs))
  await import(file)
  return import(runtimePath)
}

const row = '(i) => <li key={i}>{i}</li>'
const texts = (el: Element) => Array.from(el.querySelectorAll('li'), (li) => li.textContent)

describe('a loop over an optional chain that short-circuits', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  for (const [name, params, list] of [
    ['OptDestructured', '{ x }: { x: { items: string[] } | null }', `x?.items.map(${row})`],
    ['OptPropsObject', 'props: { x: { items: string[] } | null }', `props.x?.items.map(${row})`],
    ['OptFilter', '{ x }: { x: { items: string[] } | null }', `x?.items.filter((i) => i).map(${row})`],
    ['OptSort', '{ x }: { x: { items: string[] } | null }', `x?.items.toSorted().map(${row})`],
    ['OptFlatMap', '{ x }: { x: { items: string[] } | null }', `x?.items.flatMap((i) => [<li key={i}>{i}</li>])`],
    ['OptPreamble', '{ x }: { x: { items: string[] } | null }', `x?.items.map((i) => { const t = i; return <li key={i}>{t}</li> })`],
    ['OptNested', '{ x }: { x: { items: string[] } | null }', `['a'].map((r) => <li key={r}><ul>{x?.items.map(${row})}</ul></li>)`],
    ['OptBranch', '{ x }: { x: { items: string[] } | null }', `x === null ? <li>none</li> : <li><ul>{x?.items.map(${row})}</ul></li>`],
  ]) {
    test(`CSR mount renders no rows and no text: ${name}`, async () => {
      const { render } = await load(`
        'use client'
        export function ${name}(${params}) {
          return <div><ul>{${list}}</ul></div>
        }
      `, name!)
      const host = document.createElement('div')
      document.body.appendChild(host)
      render(host, name!, { x: null })
      expect(host.textContent).not.toContain('undefined')
    })
  }

  const signalSource = (name: string, list: string) => `
    'use client'
    import { createSignal } from '@barefootjs/client'
    export function ${name}() {
      const [data, setData] = createSignal<{ items: string[] } | null>(null)
      return (
        <div>
          <ul>{${list}}</ul>
          <button onClick={() => setData({ items: ['a', 'b'] })}>load</button>
        </div>
      )
    }
  `

  for (const [name, list] of [
    ['OptSignal', `data()?.items.map(${row})`],
    ['OptSignalFilter', `data()?.items.filter((i) => i).map(${row})`],
  ]) {
    test(`CSR mount, then null -> value: ${name}`, async () => {
      const { render } = await load(signalSource(name!, list!), name!)
      const host = document.createElement('div')
      document.body.appendChild(host)
      render(host, name!, {})
      const ul = host.querySelector('ul')!
      expect(ul.textContent).toBe('')
      host.querySelector('button')!.click()
      expect(texts(ul)).toEqual(['a', 'b'])
      expect(ul.textContent).toBe('ab')
    })
  }

  test('hydrating an empty server list, then loading a value', async () => {
    document.body.innerHTML =
      '<div bf-s="OptHydrate_1"><ul bf="s1"><!--bf-loop:l0--><!--bf-/loop:l0--></ul>' +
      '<button bf="s2">load</button></div>'
    const { flushHydration } = await load(signalSource('OptHydrate', `data()?.items.map(${row})`), 'OptHydrate')
    flushHydration()
    const ul = document.querySelector('ul')!
    expect(ul.textContent).toBe('')
    document.querySelector('button')!.click()
    expect(texts(ul)).toEqual(['a', 'b'])
  })
})

/**
 * A list that goes back to nullish has no rows. `items?.map` restates its
 * source as `(items ?? [])`; a chain that short-circuits earlier
 * (`data()?.items.map`) hands the runtime `undefined` itself, which each of
 * the three reconcilers has to read as an empty list once it owns rows.
 */
describe('a loop whose source goes back to nullish', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  const source = (name: string, initial: string, list: string) => `
    'use client'
    import { createSignal } from '@barefootjs/client'
    export function ${name}() {
      const [data, setData] = createSignal<{ items: string[] } | null | undefined>(${initial})
      return (
        <div>
          <ul>{${list}}</ul>
          <button onClick={() => setData(undefined)}>undefined</button>
          <button onClick={() => setData(null)}>null</button>
          <button onClick={() => setData({ items: ['a', 'b'] })}>list</button>
        </div>
      )
    }
  `
  const loaded = "{ items: ['a', 'b'] }"

  /** list -> undefined -> null -> list, checking the rows after each step. */
  function cycle(root: ParentNode, rows: string[]) {
    const ul = root.querySelector('ul')!
    const [toUndefined, toNull, toList] = Array.from(root.querySelectorAll('button'))
    expect(texts(ul)).toEqual(rows)
    toUndefined!.click()
    expect(texts(ul)).toEqual([])
    toNull!.click()
    expect(texts(ul)).toEqual([])
    toList!.click()
    expect(texts(ul)).toEqual(rows)
    toNull!.click()
    expect(texts(ul)).toEqual([])
    toList!.click()
    expect(texts(ul)).toEqual(rows)
  }

  // One shape per reconciler, with the server rows of one item (`k`).
  const shapes = [
    {
      // mapArrayLazy
      name: 'Lazy',
      list: `data()?.items.map(${row})`,
      server: (k: string) => `<li data-key="${k}"><!--bf:s0-->${k}<!--/--></li>`,
      rows: ['a', 'b'],
    },
    {
      // mapArrayLazy, source chain ending in a call
      name: 'Chain',
      list: `data()?.items.filter(Boolean).map(${row})`,
      server: (k: string) => `<li data-key="${k}"><!--bf:s0-->${k}<!--/--></li>`,
      rows: ['a', 'b'],
    },
    {
      // mapArray, multi-root rows
      name: 'Fragment',
      list: 'data()?.items.map((i) => <><li key={i}>{i}</li><li>-</li></>)',
      server: (k: string) => `<!--bf-loop-i--><li data-key="${k}"><!--bf:s0-->${k}<!--/--></li><li>-</li>`,
      rows: ['a', '-', 'b', '-'],
    },
    {
      // mapArrayAnchored, rows that may render nothing
      name: 'Anchored',
      list: 'data()?.items.map((i) => i ? <li key={i}>{i}</li> : null)',
      server: (k: string) =>
        `<!--bf-loop-i:${k}--><li bf-c="s0" data-key="${k}"><!--bf:s1-->${k}<!--/--></li>`,
      rows: ['a', 'b'],
    },
  ]

  for (const { name, list, server, rows } of shapes) {
    // A fragment-root loop's CSR template writes no per-item markers, so a
    // mount that starts with items is not this file's subject.
    if (name !== 'Fragment') test(`client mount: ${name}`, async () => {
      const component = `Mount${name}`
      const { render } = await load(source(component, loaded, list), component)
      const host = document.createElement('div')
      document.body.appendChild(host)
      render(host, component, {})
      cycle(host, rows)
    })

    test(`client mount starting nullish: ${name}`, async () => {
      const component = `Late${name}`
      const { render } = await load(source(component, 'undefined', list), component)
      const host = document.createElement('div')
      document.body.appendChild(host)
      render(host, component, {})
      host.querySelectorAll('button')[2]!.click()
      cycle(host, rows)
    })

    test(`hydration: ${name}`, async () => {
      const component = `Hydrate${name}`
      // Slot ids as compiled: the `<ul>`, then the three buttons.
      const [list0, ...buttons] = name === 'Anchored' ? [2, 3, 4, 5] : [1, 2, 3, 4]
      document.body.innerHTML =
        `<div bf-s="${component}_1"><ul bf="s${list0}"><!--bf-loop:l0-->${server('a')}${server('b')}<!--bf-/loop:l0--></ul>` +
        buttons.map((id) => `<button bf="s${id}"></button>`).join('') +
        '</div>'
      const { flushHydration } = await load(source(component, loaded, list), component)
      const served = document.querySelector('li')
      flushHydration()
      expect(document.querySelector('li')).toBe(served)
      cycle(document, rows)
    })
  }
})
