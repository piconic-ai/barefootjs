/**
 * The `?.` of a loop method (`items?.map(...)`, `items?.filter(...).map(...)`)
 * means "no rows" while `items` is null or undefined. The client JS keeps that
 * meaning both for a JS-runtime adapter and for a template-language one, whose
 * loop source text stays unguarded in the IR.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { compileJSX } from '../../../jsx/src/compiler'
import { TestAdapter } from '../../../jsx/src/adapters/test-adapter'
import type { TemplateAdapter } from '../../../jsx/src/adapters/interface'
import { writeFileSync, mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import ts from 'typescript'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const adapters: [string, TemplateAdapter][] = [
  ['js', new TestAdapter()],
  // Like a template-language adapter: it cannot run a callback body as JS.
  ['dsl', Object.assign(new TestAdapter(), { acceptsCallbackBody: undefined })],
]
const runtimePath = join(__dirname, '../../src/runtime/index.ts')
let unique = 0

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
async function load(source: string, name: string, adapter: TemplateAdapter) {
  const result = compileJSX(source, `${name}.tsx`, { adapter })
  const errors = result.errors.filter((e) => e.severity === 'error')
  if (errors.length > 0) throw new Error(errors.map((e) => `${e.code}: ${e.message}`).join('\n'))
  const clientJs = result.files.find((f) => f.type === 'clientJs')?.content
  if (!clientJs) throw new Error('No client JS emitted')
  const file = join(mkdtempSync(join(tmpdir(), 'bf-optional-method-')), `${name}.mjs`)
  writeFileSync(file, rewriteImports(clientJs))
  await import(file)
  return import(runtimePath) as Promise<typeof import('../../src/runtime')>
}

const row = '(i) => <li key={i}>{i}</li>'
const texts = (el: Element) => Array.from(el.querySelectorAll('li'), (li) => li.textContent)

/** `[name, list expression over `items` / `x`, rows for items = ['b', 'a']]` */
const shapes: [string, string, string[]][] = [
  ['Map', `items?.map(${row})`, ['b', 'a']],
  ['Filter', `items?.filter((i) => i).map(${row})`, ['b', 'a']],
  ['Sort', `items?.toSorted((a, b) => a.localeCompare(b)).map(${row})`, ['a', 'b']],
  ['UnmodelledSort', `items?.toSorted()?.map(${row})`, ['a', 'b']],
  ['Deep', `x?.items?.map(${row})`, ['b', 'a']],
  ['DeepFilter', `x?.items?.filter((i) => i).map(${row})`, ['b', 'a']],
  ['FlatMap', `items?.flatMap((i) => [<li key={i}>{i}</li>])`, ['b', 'a']],
  ['Entries', `items?.entries().map(([k, i]) => <li key={k}>{i}</li>)`, ['b', 'a']],
  ['ChainEntries', `x?.items.entries().map(([k, i]) => <li key={k}>{i}</li>)`, ['b', 'a']],
  ['Keys', `items?.keys().map((k) => <li key={k}>{k}</li>)`, ['0', '1']],
  ['Values', `items?.values().map(${row})`, ['b', 'a']],
  ['Preamble', `items?.map((i) => { const t = i; return <li key={i}>{t}</li> })`, ['b', 'a']],
  ['Nested', `['r'].map((r) => <li key={r}><ul>{items?.map(${row})}</ul></li>)`, ['b', 'a']],
]

describe.each(adapters)('a loop method behind `?.` (%s adapter)', (kind, adapter) => {
  beforeEach(() => { document.body.innerHTML = '' })

  for (const [shape, list, rows] of shapes) {
    test(`CSR mount: ${shape}`, async () => {
      const name = `${kind}${shape}${unique++}`.replace(/^./, (c) => c.toUpperCase())
      const { render } = await load(`
        'use client'
        export function ${name}({ items, x }: { items?: string[] | null; x?: { items?: string[] } | null }) {
          return <div><ul>{${list}}</ul></div>
        }
      `, name, adapter)
      for (const empty of [{ items: null, x: null }, { items: undefined, x: undefined }]) {
        const host = document.createElement('div')
        document.body.appendChild(host)
        render(host, name, empty)
        expect(host.textContent).toBe('')
      }
      const host = document.createElement('div')
      document.body.appendChild(host)
      render(host, name, { items: ['b', 'a'], x: { items: ['b', 'a'] } })
      const target = shape === 'Nested' ? host.querySelector('ul ul')! : host.querySelector('ul')!
      expect(texts(target)).toEqual(rows)
    })
  }

  for (const [shape, list] of [
    ['Signal', `data()?.map(${row})`],
    ['SignalFilter', `data()?.filter((i) => i).map(${row})`],
  ]) {
    test(`CSR mount, then null -> value: ${shape}`, async () => {
      const name = `${kind}${shape}${unique++}`.replace(/^./, (c) => c.toUpperCase())
      const { render } = await load(`
        'use client'
        import { createSignal } from '@barefootjs/client'
        export function ${name}() {
          const [data, setData] = createSignal<string[] | null>(null)
          return <div><ul>{${list}}</ul><button onClick={() => setData(['a', 'b'])}>load</button></div>
        }
      `, name, adapter)
      const host = document.createElement('div')
      document.body.appendChild(host)
      render(host, name, {})
      const ul = host.querySelector('ul')!
      expect(ul.textContent).toBe('')
      host.querySelector('button')!.click()
      expect(texts(ul)).toEqual(['a', 'b'])
      expect(ul.textContent).toBe('ab')
    })
  }
})
