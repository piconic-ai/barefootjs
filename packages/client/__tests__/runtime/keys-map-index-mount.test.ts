/**
 * An unfiltered `keys().map()` over element rows, mounted from the real
 * compiled client JS: the param is the index, not the element.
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

/**
 * Point the compiled module's runtime import at the runtime source and drop
 * the `/* @bf-child:… *\/` marker imports, by walking the module's top-level
 * import declarations (the AGENTS.md rule: no regex over JS syntax).
 */
function rewriteImports(clientJs: string): string {
  const sf = ts.createSourceFile('client.mjs', clientJs, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const edits: { start: number; end: number; text: string }[] = []
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue
    const spec = stmt.moduleSpecifier
    if (spec.text === '@barefootjs/client/runtime') {
      edits.push({ start: spec.getStart(sf), end: spec.getEnd(), text: JSON.stringify(runtimePath) })
    } else if (!stmt.importClause && spec.text.startsWith('/* @bf-child:')) {
      edits.push({ start: stmt.getStart(sf), end: stmt.getEnd(), text: '' })
    }
  }
  let out = clientJs
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return out
}

async function mount(source: string, name: string, props: object = {}): Promise<HTMLElement> {
  // Absolute, so the checker resolves the signal getter's array type.
  const filename = join(__dirname, `${name}.tsx`)
  const result = compileJSX(source, filename, { adapter })
  const errors = result.errors.filter((e) => e.severity === 'error')
  if (errors.length > 0) {
    throw new Error(`Compile errors in ${filename}:\n${errors.map((e) => `${e.code}: ${e.message}`).join('\n')}`)
  }
  const clientJs = result.files.find((f) => f.type === 'clientJs')?.content
  if (!clientJs) throw new Error('No client JS emitted')
  const dir = mkdtempSync(join(tmpdir(), 'bf-keys-map-'))
  const file = join(dir, `${name}.mjs`)
  writeFileSync(file, rewriteImports(clientJs))
  await import(file)
  const { createComponent } = await import(runtimePath)
  const el = createComponent(name, props) as HTMLElement
  document.body.appendChild(el)
  return el
}

describe('keys().map(): the param is the index', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  const click = (el: Element) => el.dispatchEvent(new window.Event('click', { bubbles: true }))
  const texts = (el: Element) => [...el.querySelectorAll('li')].map(li => li.textContent)

  test('a signal array: first render, growth, shrink and a delegated click', async () => {
    const el = await mount(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function KeysSignal() {
        const [items, setItems] = createSignal<string[]>(['a', 'b'])
        const [picked, setPicked] = createSignal(-1)
        return (
          <div>
            <ul>{items().keys().map(k => <li key={k} data-n={k + 1} onClick={() => setPicked(k * 10)}>{k}:{items()[k]}</li>)}</ul>
            <pre>{picked()}</pre>
            <button onClick={() => setItems(['z', 'y', 'x'])}>grow</button>
            <i onClick={() => setItems(['q'])}>shrink</i>
          </div>
        )
      }
    `, 'KeysSignal')
    expect(texts(el)).toEqual(['0:a', '1:b'])
    click(el.querySelectorAll('li')[1]!)
    expect(el.querySelector('pre')!.textContent).toBe('10')
    click(el.querySelector('button')!)
    expect(texts(el)).toEqual(['0:z', '1:y', '2:x'])
    expect([...el.querySelectorAll('li')].map(li => li.getAttribute('data-n'))).toEqual(['1', '2', '3'])
    click(el.querySelectorAll('li')[2]!)
    expect(el.querySelector('pre')!.textContent).toBe('20')
    click(el.querySelector('i')!)
    expect(texts(el)).toEqual(['0:q'])
  })

  test('a prop array', async () => {
    const el = await mount(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function KeysProp({ items }: { items: string[] }) {
        const [picked, setPicked] = createSignal(-1)
        return (
          <div>
            <ul>{items.keys().map(k => <li key={k} onClick={() => setPicked(k)}>{k}</li>)}</ul>
            <pre>{picked()}</pre>
          </div>
        )
      }
    `, 'KeysProp', { items: ['a', 'b'] })
    expect(texts(el)).toEqual(['0', '1'])
    click(el.querySelectorAll('li')[1]!)
    expect(el.querySelector('pre')!.textContent).toBe('1')
  })

  test('a list inside a conditional branch', async () => {
    const el = await mount(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function KeysBranch() {
        const [items, setItems] = createSignal<string[]>(['a', 'b'])
        const [shown, setShown] = createSignal(false)
        return (
          <div>
            {shown() ? <ul>{items().keys().map(k => <li key={k}><b>{k}</b></li>)}</ul> : <p>none</p>}
            <button onClick={() => setShown(true)}>show</button>
            <i onClick={() => setItems(['x', 'y', 'z'])}>grow</i>
          </div>
        )
      }
    `, 'KeysBranch')
    click(el.querySelector('button')!)
    expect(texts(el)).toEqual(['0', '1'])
    click(el.querySelector('i')!)
    expect(texts(el)).toEqual(['0', '1', '2'])
  })

  test('a static module array', async () => {
    const el = await mount(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      const letters: string[] = ['a', 'b']
      export function KeysStatic() {
        const [picked, setPicked] = createSignal(-1)
        return (
          <div>
            <ul>{letters.keys().map(k => <li key={k} data-on={picked() === k} onClick={() => setPicked(k)}>{k}</li>)}</ul>
            <pre>{picked()}</pre>
          </div>
        )
      }
    `, 'KeysStatic')
    expect(texts(el)).toEqual(['0', '1'])
    click(el.querySelectorAll('li')[1]!)
    expect(el.querySelector('pre')!.textContent).toBe('1')
    expect([...el.querySelectorAll('li')].map(li => li.getAttribute('data-on'))).toEqual(['false', 'true'])
  })
})
