/**
 * The client restates a `?.`-loop's source as `(items ?? [])`. That text must
 * not fuse with the statement above it, and a prop read only through such a
 * loop keeps its omitted-value default for every other read.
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
  ['Js', new TestAdapter()],
  ['Dsl', Object.assign(new TestAdapter(), { acceptsCallbackBody: undefined })],
]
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

function clientJsOf(source: string, adapter: TemplateAdapter): string {
  const result = compileJSX(source, 'C.tsx', { adapter })
  const errors = result.errors.filter((e) => e.severity === 'error')
  if (errors.length > 0) throw new Error(errors.map((e) => `${e.code}: ${e.message}`).join('\n'))
  const clientJs = result.files.find((f) => f.type === 'clientJs')?.content
  if (!clientJs) throw new Error('No client JS emitted')
  return clientJs
}

/** Compile and import a component, which registers it with the runtime. */
async function load(source: string, adapter: TemplateAdapter) {
  const file = join(mkdtempSync(join(tmpdir(), 'bf-optional-context-')), 'c.mjs')
  writeFileSync(file, rewriteImports(clientJsOf(source, adapter)))
  await import(file)
  return import(runtimePath) as Promise<typeof import('../../src/runtime')>
}

function mount(render: typeof import('../../src/runtime').render, name: string, props: object): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  render(host, name, props as Record<string, unknown>)
  return host
}

describe.each(adapters)('the restated source of a `?.`-loop (%s adapter)', (kind, adapter) => {
  beforeEach(() => { document.body.innerHTML = '' })

  test('does not call the line above it: a signal loop nested in a static loop', async () => {
    const name = `${kind}NestedSignal`
    const { render } = await load(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function ${name}() {
        const [d] = createSignal<string[] | null>(['b', 'a'])
        return <div>{['q', 'r'].map((q) => <ul key={q}>{d()?.map((i) => <li key={i}>{i}</li>)}</ul>)}</div>
      }
    `, adapter)
    expect(mount(render, name, {}).textContent).toBe('baba')
  })

  test('does not call the line above it: component rows under a component row', async () => {
    const name = `${kind}NestedComp`
    const { render } = await load(`
      'use client'
      const CFG: string[] | null = ['q', 'r']
      const L = ['a', 'b']
      function ${kind}Row({ v }: { v: string }) { return <li>{v}</li> }
      function ${kind}Box({ children }: { children?: any }) { return <ul>{children}</ul> }
      export function ${name}() {
        return <div>{CFG?.map((q) => <${kind}Box key={q}>{L.map((i) => <${kind}Row key={i} v={q + i} />)}</${kind}Box>)}</div>
      }
    `, adapter)
    expect(mount(render, name, {}).textContent).toBe('qaqbrarb')
  })

  for (const [shape, loop] of [
    ['Map', 'items?.map((i) => <li key={i}>{i}</li>)'],
    ['Filtered', 'items?.filter((i) => i).map((i) => <li key={i}>{i}</li>)'],
    ['Entries', 'items?.entries().map(([k, i]) => <li key={k}>{i}</li>)'],
  ]) {
    test(`keeps the prop's default for its other reads: ${shape}`, async () => {
      const name = `${kind}Other${shape}`
      const { render } = await load(`
        'use client'
        import { createEffect, createSignal } from '@barefootjs/client'
        export function ${name}({ items }: { items?: string[] | null }) {
          const [seen, setSeen] = createSignal('')
          createEffect(() => { setSeen([...items!].join('') + items!.length) })
          return (
            <div>
              <ul>{${loop}}</ul>
              <p>{seen()}</p>
              <button onClick={() => setSeen(String(items!.includes('a')))}>check</button>
            </div>
          )
        }
      `, adapter)
      for (const props of [{}, { items: null }]) {
        const host = mount(render, name, props)
        expect(host.querySelector('ul')!.textContent).toBe('')
        expect(host.querySelector('p')!.textContent).toBe('0')
        host.querySelector('button')!.click()
        expect(host.querySelector('p')!.textContent).toBe('false')
      }
      const full = mount(render, name, { items: ['a'] })
      expect(full.querySelector('ul')!.textContent).toBe('a')
      expect(full.querySelector('p')!.textContent).toBe('a1')
    })
  }

  test("a destructured prop's loop inside a static loop starts its own statement", async () => {
    const name = `${kind}NestedProp`
    const { render } = await load(`
      'use client'
      export function ${name}({ items }: { items?: string[] | null }) {
        return <div>{['q', 'r'].map((q) => <ul key={q}>{items?.map((i) => <li key={i}>{i}</li>)}</ul>)}</div>
      }
    `, adapter)
    expect(mount(render, name, { items: ['a'] }).textContent).toBe('aa')
    expect(mount(render, name, {}).textContent).toBe('')
  })
})

/**
 * Component rows of a `?.`-loop nested in another loop are still initialised:
 * each button gets its handler. The two `<p>` keep the row container's slot id
 * apart from the ids inside the child, which its lookup would otherwise match.
 */
describe.each(adapters)('component rows of a nested `?.`-loop (%s adapter)', (kind, adapter) => {
  beforeEach(() => { document.body.innerHTML = '' })

  const sources = {
    Const: "const L: string[] | null = ['a', 'b']",
    Signal: "const [sig] = createSignal<string[] | null>(['a', 'b'])",
  }
  const outers = {
    Static: ['const GROUPS = [\'q\', \'r\']', '', 'GROUPS'],
    Signal: ['', "const [groups] = createSignal(['q', 'r'])", 'groups()'],
  }
  for (const [source, inner] of Object.entries(sources)) {
    for (const [outer, [moduleDecl, initDecl, list]] of Object.entries(outers)) {
      for (const [chain, call] of [['', ''], ['Filtered', '.filter((i) => i)']]) {
        test(`${outer} outer loop, ${source} inner ${chain}source`, async () => {
          const name = `${kind}Rows${outer}${source}${chain}`
          const row = `${name}Row`
          const items = source === 'Signal' ? 'sig()' : 'L'
          const { render } = await load(`
            'use client'
            import { createSignal } from '@barefootjs/client'
            ${moduleDecl}
            ${source === 'Const' ? inner : ''}
            function ${row}({ v, onPick }: { v: string; onPick: (v: string) => void }) {
              return <button onClick={() => onPick(v)}>{v}</button>
            }
            export function ${name}() {
              ${initDecl}
              ${source === 'Signal' ? inner : ''}
              const [picked, setPicked] = createSignal('')
              return (
                <div>
                  <p>{picked()}</p>
                  <p>{picked()}</p>
                  {${list}.map((q) => <ul key={q}>{${items}?${call}.map((i) => <${row} key={i} v={q + i} onPick={setPicked} />)}</ul>)}
                </div>
              )
            }
          `, adapter)
          const host = mount(render, name, {})
          const buttons = Array.from(host.querySelectorAll('button'))
          expect(buttons.map((b) => b.textContent)).toEqual(['qa', 'qb', 'ra', 'rb'])
          for (const button of buttons) {
            button.click()
            expect(host.querySelector('p')!.textContent).toBe(button.textContent!)
          }
        })
      }
    }
  }
})
