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
