/**
 * `entries()` pair patterns, mounted from the real compiled client JS: a
 * delegated click on a row keyed by the index, and defaults beside a hole.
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

async function mount(source: string, filename: string, name: string): Promise<HTMLElement> {
  const result = compileJSX(source, filename, { adapter })
  const errors = result.errors.filter((e) => e.severity === 'error')
  if (errors.length > 0) {
    throw new Error(`Compile errors in ${filename}:\n${errors.map((e) => `${e.code}: ${e.message}`).join('\n')}`)
  }
  const clientJs = result.files.find((f) => f.type === 'clientJs')?.content
  if (!clientJs) throw new Error('No client JS emitted')
  const dir = mkdtempSync(join(tmpdir(), 'bf-entries-pair-'))
  const file = join(dir, `${filename.replace(/\W/g, '_')}.mjs`)
  writeFileSync(file, rewriteImports(clientJs))
  await import(file)
  const { createComponent } = await import(runtimePath)
  const el = createComponent(name, {}) as HTMLElement
  document.body.appendChild(el)
  return el
}

describe('entries() pair patterns: mount and click', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  const click = (el: Element) => el.dispatchEvent(new window.Event('click', { bubbles: true }))

  for (const [name, pattern, key] of [
    ['EntriesIndexOnly', '([i])', 'i'],
    ['EntriesIndexAndValue', '([i, v])', 'i'],
    ['EntriesIndexDerivedKey', '([i])', '`row-${i}`'],
  ]) {
    test(`a delegated handler on a row keyed by the index: ${pattern} key={${key}}`, async () => {
      const el = await mount(`
        'use client'
        import { createSignal } from '@barefootjs/client'
        export function ${name}() {
          const [items] = createSignal<string[]>(['x', 'y'])
          const [picked, setPicked] = createSignal(-1)
          return (
            <div>
              <ul>{items().entries().map(${pattern} => <li key={${key}} onClick={() => setPicked(i)}>{i}</li>)}</ul>
              <pre>{picked()}</pre>
            </div>
          )
        }
      `, `${name}.tsx`, name!)
      click(el.querySelectorAll('li')[1]!)
      expect(el.querySelector('pre')!.textContent).toBe('1')
    })
  }

  test('a default beside a hole or a missing slot still applies', async () => {
    const el = await mount(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function EntriesDefaults() {
        const [counts] = createSignal<Record<string, string | undefined>>({ a: undefined })
        const [items] = createSignal<(string | undefined)[]>([undefined])
        return (
          <div>
            <ul>{Object.entries(counts()).map(([, v = 'none']) => <li key={v}>{v}</li>)}</ul>
            <ol>{items().entries().map(([, v = 'empty']) => <li key={v}>{v}</li>)}</ol>
            <p>{Object.entries(counts()).map(([k = 'd']) => <b key={k}>{k}</b>)}</p>
          </div>
        )
      }
    `, 'EntriesDefaults.tsx', 'EntriesDefaults')
    expect(el.querySelector('ul')!.textContent).toBe('none')
    expect(el.querySelector('ol')!.textContent).toBe('empty')
    expect(el.querySelector('p')!.textContent).toBe('a')
  })

  // The delegated lookup uses these names itself.
  for (const [name, local] of [['LoneItem', 'item'], ['LoneKey', 'key'], ['LoneOuterKey', 'outerKey']]) {
    test(`a lone index named ${local} keeps its click handler`, async () => {
      const el = await mount(`
        'use client'
        import { createSignal } from '@barefootjs/client'
        export function ${name}() {
          const [items] = createSignal<string[]>(['x', 'y'])
          const [picked, setPicked] = createSignal(-1)
          return (
            <div>
              <ul>{items().entries().map(([${local}]) => <li key={${local}} onClick={() => setPicked(${local})}>{${local}}</li>)}</ul>
              <pre>{picked()}</pre>
            </div>
          )
        }
      `, `${name}.tsx`, name!)
      click(el.querySelectorAll('li')[1]!)
      expect(el.querySelector('pre')!.textContent).toBe('1')
    })
  }
})
